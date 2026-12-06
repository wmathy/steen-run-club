export type StravaWebhookBody = {
  object_type?: string;
  object_id?: number;
  aspect_type?: string;
  owner_id?: number;
  updates?: { authorized?: string };
};

export function isAthleteDeauthorization(body: StravaWebhookBody): boolean {
  return (
    body.object_type === "athlete" &&
    body.aspect_type === "update" &&
    body.updates?.authorized === "false" &&
    typeof body.owner_id === "number"
  );
}

/**
 * Delete the local run only when Strava itself no longer has the activity.
 * A forged webhook, or a Strava error, leaves the run in place.
 */
export function shouldApplyStravaDelete(
  seenOnStrava: "missing" | "present" | "unknown",
): boolean {
  return seenOnStrava === "missing";
}
