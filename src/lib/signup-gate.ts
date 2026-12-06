import { createHash, timingSafeEqual } from "crypto";

/**
 * Optional signup gate. Both checks are off unless the env var is set,
 * so friends can still create accounts by default.
 *
 * SIGNUP_INVITE_CODE — signup must send this exact code.
 * SIGNUP_EMAIL_ALLOWLIST — comma-separated emails allowed to sign up.
 */

export function signupInviteRequired(): boolean {
  return Boolean(process.env.SIGNUP_INVITE_CODE?.trim());
}

export function signupAllowlistEnabled(): boolean {
  return Boolean(process.env.SIGNUP_EMAIL_ALLOWLIST?.trim());
}

function hashesEqual(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

export function signupGateError(input: {
  email: string;
  inviteCode?: string | null;
}): string | null {
  const requiredCode = process.env.SIGNUP_INVITE_CODE?.trim() ?? "";
  if (requiredCode) {
    const given = (input.inviteCode ?? "").trim();
    if (!given || !hashesEqual(given, requiredCode)) {
      return "A valid invite code is required to sign up.";
    }
  }

  const allowlist = process.env.SIGNUP_EMAIL_ALLOWLIST?.trim() ?? "";
  if (allowlist) {
    const allowed = new Set(
      allowlist
        .split(",")
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean),
    );
    if (!allowed.has(input.email.trim().toLowerCase())) {
      return "This email is not on the signup list.";
    }
  }

  return null;
}
