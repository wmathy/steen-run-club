import { after, NextResponse } from "next/server";
import {
  disconnectStravaAthlete,
  getStravaWebhookVerifyToken,
  importStravaActivityById,
  isStravaConfigured,
} from "@/lib/strava";
import { isAthleteDeauthorization } from "@/lib/strava-webhook";

/**
 * Strava webhook subscription callback.
 * GET — subscription validation (hub.challenge)
 * POST — activity create/update/delete events
 *
 * Register once (public HTTPS URL required):
 *   curl -X POST https://www.strava.com/api/v3/push_subscriptions \
 *     -F client_id=... -F client_secret=... \
 *     -F callback_url=https://YOUR_DOMAIN/api/strava/webhook \
 *     -F verify_token=YOUR_STRAVA_WEBHOOK_VERIFY_TOKEN
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (
    mode === "subscribe" &&
    token === getStravaWebhookVerifyToken() &&
    challenge
  ) {
    return NextResponse.json({ "hub.challenge": challenge });
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

type WebhookEvent = {
  object_type?: string;
  object_id?: number;
  aspect_type?: string;
  owner_id?: number;
  subscription_id?: number;
  event_time?: number;
  updates?: { authorized?: string };
};

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isStravaConfigured()) {
    return new NextResponse(null, { status: 204 });
  }

  // Always 200 quickly so Strava does not disable the subscription.
  // Process asynchronously after reading body.
  let body: WebhookEvent;
  try {
    body = (await req.json()) as WebhookEvent;
  } catch {
    return new NextResponse(null, { status: 200 });
  }

  if (isAthleteDeauthorization(body) && typeof body.owner_id === "number") {
    const athleteId = body.owner_id;
    after(async () => {
      try {
        await disconnectStravaAthlete(athleteId);
      } catch (err) {
        console.error("Strava deauthorize failed:", err);
      }
    });
    return new NextResponse(null, { status: 200 });
  }

  if (
    body.object_type === "activity" &&
    typeof body.object_id === "number" &&
    typeof body.owner_id === "number" &&
    typeof body.aspect_type === "string"
  ) {
    const ownerId = body.owner_id;
    const activityId = body.object_id;
    const aspectType = body.aspect_type;
    after(async () => {
      try {
        await importStravaActivityById(ownerId, activityId, aspectType);
      } catch (err) {
        console.error("Strava webhook import failed:", err);
      }
    });
  }

  return new NextResponse(null, { status: 200 });
}
