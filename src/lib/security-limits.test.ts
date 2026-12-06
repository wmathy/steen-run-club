import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getClientIp } from "@/lib/http";
import {
  memoryRateLimitStore,
  rateLimit,
  resetMemoryRateLimitStore,
} from "@/lib/rate-limit";
import { sessionVersionMatches } from "@/lib/session-version";
import { signupGateError } from "@/lib/signup-gate";
import {
  isAthleteDeauthorization,
  shouldApplyStravaDelete,
} from "@/lib/strava-webhook";

describe("client IP", () => {
  it("uses x-real-ip and ignores a spoofed forwarded list", () => {
    const req = new Request("https://example.com", {
      headers: {
        "x-real-ip": "203.0.113.8",
        "x-forwarded-for": "1.2.3.4, 203.0.113.8",
      },
    });
    assert.equal(getClientIp(req), "203.0.113.8");
  });

  it("uses the last forwarded hop when x-real-ip is missing", () => {
    const req = new Request("https://example.com", {
      headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.20" },
    });
    assert.equal(getClientIp(req), "198.51.100.20");
  });
});

describe("durable rate limit math", () => {
  it("blocks the next call after the limit inside one window", async () => {
    resetMemoryRateLimitStore();
    const store = memoryRateLimitStore();
    const first = await rateLimit("login:1", 2, 60_000, store);
    const second = await rateLimit("login:1", 2, 60_000, store);
    const third = await rateLimit("login:1", 2, 60_000, store);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(third.ok, false);
    assert.ok(third.retryAfterSec > 0);
  });
});

describe("signup gate", () => {
  it("stays open when no env vars are set", () => {
    const previousCode = process.env.SIGNUP_INVITE_CODE;
    const previousList = process.env.SIGNUP_EMAIL_ALLOWLIST;
    delete process.env.SIGNUP_INVITE_CODE;
    delete process.env.SIGNUP_EMAIL_ALLOWLIST;
    assert.equal(signupGateError({ email: "a@b.com" }), null);
    if (previousCode === undefined) delete process.env.SIGNUP_INVITE_CODE;
    else process.env.SIGNUP_INVITE_CODE = previousCode;
    if (previousList === undefined) delete process.env.SIGNUP_EMAIL_ALLOWLIST;
    else process.env.SIGNUP_EMAIL_ALLOWLIST = previousList;
  });

  it("requires the invite code only when the env var is set", () => {
    const previous = process.env.SIGNUP_INVITE_CODE;
    process.env.SIGNUP_INVITE_CODE = "club-night";
    assert.match(
      signupGateError({ email: "a@b.com", inviteCode: "nope" }) ?? "",
      /invite code/i,
    );
    assert.equal(
      signupGateError({ email: "a@b.com", inviteCode: "club-night" }),
      null,
    );
    if (previous === undefined) delete process.env.SIGNUP_INVITE_CODE;
    else process.env.SIGNUP_INVITE_CODE = previous;
  });

  it("checks the email allowlist only when it is set", () => {
    const previous = process.env.SIGNUP_EMAIL_ALLOWLIST;
    process.env.SIGNUP_EMAIL_ALLOWLIST = "Will@Example.com, pal@example.com";
    assert.match(
      signupGateError({ email: "stranger@example.com" }) ?? "",
      /signup list/i,
    );
    assert.equal(signupGateError({ email: "will@example.com" }), null);
    if (previous === undefined) delete process.env.SIGNUP_EMAIL_ALLOWLIST;
    else process.env.SIGNUP_EMAIL_ALLOWLIST = previous;
  });
});

describe("session version", () => {
  it("treats a missing cookie version as 0 and rejects a stale cookie", () => {
    assert.equal(sessionVersionMatches(undefined, 0), true);
    assert.equal(sessionVersionMatches(1, 1), true);
    assert.equal(sessionVersionMatches(0, 2), false);
  });
});

describe("Strava webhook decisions", () => {
  it("recognizes an athlete deauthorization", () => {
    assert.equal(
      isAthleteDeauthorization({
        object_type: "athlete",
        aspect_type: "update",
        owner_id: 42,
        updates: { authorized: "false" },
      }),
      true,
    );
    assert.equal(
      isAthleteDeauthorization({
        object_type: "athlete",
        aspect_type: "update",
        owner_id: 42,
        updates: { authorized: "true" },
      }),
      false,
    );
  });

  it("deletes a run only when Strava confirms it is gone", () => {
    assert.equal(shouldApplyStravaDelete("missing"), true);
    assert.equal(shouldApplyStravaDelete("present"), false);
    assert.equal(shouldApplyStravaDelete("unknown"), false);
  });
});
