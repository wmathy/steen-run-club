import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatCoachTurnContext, selectCoachTools } from "@/lib/coach-context";
import { buildCoachSystemPrompt } from "@/lib/coach-prompt";

describe("coach tool selection", () => {
  it("keeps the full-plan tool off a normal check-in when a plan exists", () => {
    const selected = selectCoachTools({
      userText: "How did yesterday's run feel?",
      hasActivePlan: true,
    });
    assert.equal(selected.planRewrite, false);
    assert.equal(selected.scheduleEdit, false);
  });

  it("sends the full-plan tool when there is no plan yet", () => {
    const selected = selectCoachTools({
      userText: "I'm new and want to run three days a week",
      hasActivePlan: false,
    });
    assert.equal(selected.planRewrite, true);
    assert.equal(selected.scheduleEdit, false);
  });

  it("sends a schedule edit when they ask to move a day", () => {
    const selected = selectCoachTools({
      userText: "Move Thursday's tempo to Friday",
      hasActivePlan: true,
    });
    assert.equal(selected.planRewrite, false);
    assert.equal(selected.scheduleEdit, true);
  });

  it("sends the full-plan tool when they ask to rebuild", () => {
    const selected = selectCoachTools({
      userText: "Build me a new 10-week plan for a half marathon",
      hasActivePlan: true,
    });
    assert.equal(selected.planRewrite, true);
    assert.equal(selected.scheduleEdit, true);
  });

  it("lets an automatic debrief adjust days without rewriting the plan", () => {
    const selected = selectCoachTools({
      userText: null,
      hasActivePlan: true,
      mode: "automatic",
    });
    assert.equal(selected.planRewrite, false);
    assert.equal(selected.scheduleEdit, true);
  });
});

describe("turn context", () => {
  it("includes today's workout, recent pace, and the run id for a detail lookup", () => {
    const text = formatCoachTurnContext({
      isoDate: "2026-12-05",
      weekday: "Saturday",
      hasActivePlan: true,
      plan: {
        title: "Half build",
        goal: "Sub-2 half",
        raceDate: new Date("2026-12-20T12:00:00.000Z"),
        taperDays: 12,
        startDate: new Date("2026-11-30T12:00:00.000Z"),
        weeks: [
          {
            weekNumber: 1,
            focus: "Base",
            workouts: [
              {
                dayOfWeek: 5,
                type: "long",
                title: "Long run",
                description: "Easy.",
                distanceMiles: 10,
                durationMin: 90,
                targetPace: "9:30/mi",
                completed: false,
              },
            ],
          },
        ],
      },
      runs: [
        {
          id: "run-1",
          date: new Date("2026-12-04T12:00:00.000Z"),
          distanceMiles: 6.2,
          durationMin: 54,
          type: "easy",
          source: "strava",
          stravaActivityId: "99",
          notes: "Synced from Strava: Morning",
        },
      ],
    });
    assert.match(text, /Today is Saturday, 2026-12-05/);
    assert.match(text, /Long run/);
    assert.match(text, /id run-1/);
    assert.match(text, /8:43\/mi/);
    assert.match(text, /splits\/HR\/hills available/);
    const prompt = buildCoachSystemPrompt(null, { turnContext: text });
    assert.match(prompt, /get_run_detail/);
    assert.match(prompt, /id run-1/);
  });
});
