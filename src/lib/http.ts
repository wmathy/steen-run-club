import { NextResponse } from "next/server";
import { AuthError } from "@/lib/session";

/** Parse JSON body; returns Response on failure. */
export async function parseJsonBody<T = unknown>(
  req: Request,
): Promise<{ data: T } | { error: NextResponse }> {
  try {
    const data = (await req.json()) as T;
    return { data };
  } catch {
    return {
      error: NextResponse.json(
        { error: "Invalid JSON body" },
        { status: 400 },
      ),
    };
  }
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export function handleRouteError(err: unknown, fallback = "Internal error") {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  console.error(fallback, err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

function isIpToken(value: string): boolean {
  if (!value || value.length > 64) return false;
  return /^[0-9a-fA-F:.]+$/.test(value);
}

/**
 * Client IP for rate limits.
 * The first X-Forwarded-For value is caller-controlled. On Vercel, x-real-ip
 * is the address the platform saw. If that header is missing, use the last
 * X-Forwarded-For hop, which is the one a trusted proxy appends.
 */
export function getClientIp(req: Request): string {
  const realIp = req.headers.get("x-real-ip")?.trim() ?? "";
  if (isIpToken(realIp)) return realIp;
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const last = parts[parts.length - 1] ?? "";
    if (isIpToken(last)) return last;
  }
  return "unknown";
}
