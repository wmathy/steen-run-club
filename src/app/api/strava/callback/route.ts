import { after, NextResponse } from "next/server";
import { verifyOAuthState } from "@/lib/oauth-state";
import {
  debriefImportedRuns,
  exchangeStravaCode,
  isStravaConfigured,
  storeStravaTokens,
  syncStravaRunsForUser,
} from "@/lib/strava";

export const maxDuration = 60;

function appBase(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
}

export async function GET(req: Request) {
  const base = appBase();

  if (!isStravaConfigured()) {
    return NextResponse.redirect(`${base}/settings?strava=error`);
  }

  const { searchParams } = new URL(req.url);
  const error = searchParams.get("error");
  if (error) {
    return NextResponse.redirect(`${base}/settings?strava=error`);
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const scope = searchParams.get("scope") ?? "";

  if (!code || !state) {
    return NextResponse.redirect(`${base}/settings?strava=error`);
  }

  const verified = await verifyOAuthState(state);
  if (!verified) {
    return NextResponse.redirect(`${base}/settings?strava=error`);
  }

  // Require at least activity:read for useful sync
  if (!scope.includes("activity:read")) {
    return NextResponse.redirect(`${base}/settings?strava=scope`);
  }

  try {
    const tokens = await exchangeStravaCode(code);
    await storeStravaTokens(verified.userId, tokens, scope);

    // Initial pull of recent activities (non-fatal if it fails)
    let createdRuns: Awaited<ReturnType<typeof syncStravaRunsForUser>>["createdRuns"] = [];
    try {
      const synced = await syncStravaRunsForUser(verified.userId, {
        fullDays: 30,
        skipCoachDebrief: true,
      });
      createdRuns = synced.createdRuns;
    } catch (syncErr) {
      console.error("Initial Strava sync failed:", syncErr);
    }

    const userId = verified.userId;
    after(async () => {
      try {
        await debriefImportedRuns(userId, createdRuns);
      } catch (err) {
        console.error("Strava coach debrief failed:", err);
      }
    });

    return NextResponse.redirect(`${base}/settings?strava=connected`);
  } catch (err) {
    console.error("Strava callback failed:", err);
    return NextResponse.redirect(`${base}/settings?strava=error`);
  }
}
