import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapStravaRunType } from "@/lib/strava-sports";

describe("Strava sport mapping", () => {
  it("keeps runs and skips walks and hikes", () => {
    assert.equal(mapStravaRunType({ type: "Run", name: "Easy" }), "easy");
    assert.equal(mapStravaRunType({ sport_type: "TrailRun", name: "Hills" }), "easy");
    assert.equal(mapStravaRunType({ type: "Walk", name: "Lunch walk" }), null);
    assert.equal(mapStravaRunType({ sport_type: "Hike", name: "Long hike" }), null);
    assert.equal(mapStravaRunType({ type: "Ride", name: "Bike" }), null);
  });

  it("still names races and workouts from Strava's workout type", () => {
    assert.equal(mapStravaRunType({ type: "Run", workout_type: 1, name: "City" }), "race");
    assert.equal(mapStravaRunType({ type: "Run", workout_type: 2, name: "Sunday" }), "long");
  });
});
