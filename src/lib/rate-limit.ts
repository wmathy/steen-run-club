/**
 * Durable sliding-window rate limiter.
 * Counts live in Postgres so a new Vercel instance does not reset them.
 */

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
};

export type RateBucket = {
  count: number;
  resetAt: number;
};

export type RateLimitStore = {
  take(key: string, windowMs: number, now: number): Promise<RateBucket>;
};

type BucketRow = {
  count: number;
  resetAt: Date;
};

const memoryBuckets = new Map<string, RateBucket>();

/** In-memory store for tests. Production uses Postgres. */
export function memoryRateLimitStore(): RateLimitStore {
  return {
    async take(key, windowMs, now) {
      const existing = memoryBuckets.get(key);
      if (!existing || existing.resetAt <= now) {
        const created = { count: 1, resetAt: now + windowMs };
        memoryBuckets.set(key, created);
        return created;
      }
      existing.count += 1;
      return { count: existing.count, resetAt: existing.resetAt };
    },
  };
}

export function resetMemoryRateLimitStore(): void {
  memoryBuckets.clear();
}

let postgresStore: RateLimitStore | null = null;

function getPostgresStore(): RateLimitStore {
  if (postgresStore) return postgresStore;
  postgresStore = {
    async take(key, windowMs, now) {
      const { prisma } = await import("@/lib/prisma");
      const resetAt = new Date(now + windowMs);
      const rows = await prisma.$queryRaw<BucketRow[]>`
        INSERT INTO "rate_limit_buckets" ("key", "count", "resetAt", "updatedAt")
        VALUES (${key}, 1, ${resetAt}, NOW())
        ON CONFLICT ("key") DO UPDATE
        SET
          "count" = CASE
            WHEN "rate_limit_buckets"."resetAt" <= NOW() THEN 1
            ELSE "rate_limit_buckets"."count" + 1
          END,
          "resetAt" = CASE
            WHEN "rate_limit_buckets"."resetAt" <= NOW() THEN EXCLUDED."resetAt"
            ELSE "rate_limit_buckets"."resetAt"
          END,
          "updatedAt" = NOW()
        RETURNING "count", "resetAt"
      `;
      const row = rows[0];
      if (!row) {
        throw new Error("Rate limit write did not return a row");
      }
      return { count: row.count, resetAt: row.resetAt.getTime() };
    },
  };
  return postgresStore;
}

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  store: RateLimitStore = getPostgresStore(),
): Promise<RateLimitResult> {
  const bucket = await store.take(key, windowMs, Date.now());
  if (bucket.count > limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - Date.now()) / 1000)),
    };
  }
  return {
    ok: true,
    remaining: Math.max(0, limit - bucket.count),
    retryAfterSec: 0,
  };
}
