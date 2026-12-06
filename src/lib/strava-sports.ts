/**
 * Which Strava activities become runs.
 * Walks and hikes stay out of the log so they do not count as mileage.
 */

export type StravaSportActivity = {
  name?: string;
  type?: string;
  sport_type?: string;
  workout_type?: number | null;
};

export function mapStravaRunType(
  activity: StravaSportActivity,
): string | null {
  const sport = (activity.sport_type || activity.type || "").toLowerCase();
  if (sport === "walk" || sport === "hike") return null;
  const allowed = new Set(["run", "trailrun", "virtualrun"]);
  if (!allowed.has(sport)) return null;

  // workout_type: 0 default, 1 race, 2 long run, 3 workout
  if (activity.workout_type === 1) return "race";
  if (activity.workout_type === 2) return "long";
  if (activity.workout_type === 3) return "tempo";

  const name = (activity.name || "").toLowerCase();
  if (name.includes("tempo") || name.includes("threshold")) return "tempo";
  if (
    name.includes("interval") ||
    name.includes("track") ||
    name.includes("repeats")
  ) {
    return "interval";
  }
  if (name.includes("long")) return "long";
  if (name.includes("recovery") || name.includes("easy")) return "easy";
  if (name.includes("race")) return "race";
  return "easy";
}
