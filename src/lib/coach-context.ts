import { getCoachClock } from "@/lib/clock";
import { formatMiles, formatRunPace, workoutDateKey } from "@/lib/utils";
import type { PlanWriteMode } from "@/lib/plan-policy";

const RECENT_RUN_LIMIT = 8;
const NOTE_CLIP = 80;

const REWRITE_PATTERNS = [
  /\b(new|another|full|whole|rebuild|rewrite|replace)\b[^.]{0,48}\bplan\b/i,
  /\bbuild (me )?(a |my )?(new )?(training )?plan\b/i,
  /\btraining plan\b/i,
  /\b(5k|10k|half marathon|marathon)\b[^.]{0,48}\b(plan|block|program)\b/i,
  /\b\d+\s*-?\s*weeks?\b[^.]{0,32}\b(plan|block|build)\b/i,
  /\bplan\b[^.]{0,32}\b(for|through|until)\b/i,
];

const WEEKDAY =
  "monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun";

const SCHEDULE_PATTERNS = [
  /\b(move|shift|swap|switch|reschedule)\b/i,
  /\bpush back\b/i,
  /\bslide\b/i,
  /\b(shorten|lengthen)\b/i,
  /\binstead\b/i,
  /\b(longer|shorter)\b[^.]{0,32}\b(run|workout|miles|day|week)\b/i,
  new RegExp(
    `\\b(${WEEKDAY})\\b[^.]{0,48}\\b(easy|rest|long|tempo|interval|miles|off|workout|run)\\b`,
    "i",
  ),
  new RegExp(
    `\\b(make|move|change|swap|put)\\b[^.]{0,48}\\b(${WEEKDAY})\\b`,
    "i",
  ),
  /\b(update|change) (the|my) plan\b/i,
  /\badd (a |the )?(workout|run|day)\b/i,
];

export type CoachToolSelection = {
  /** Full-plan writer. Omitted on ordinary check-ins. */
  planRewrite: boolean;
  /** Day move / edit. Omitted unless they are changing the schedule. */
  scheduleEdit: boolean;
};

/**
 * The full-plan tool is large. Send it when there is no plan yet, or when
 * this message is asking for a new or rebuilt plan. Schedule edits stay
 * available only when the wording is about moving or changing days.
 */
export function selectCoachTools(input: {
  userText: string | null | undefined;
  hasActivePlan: boolean;
  mode?: PlanWriteMode;
}): CoachToolSelection {
  if (input.mode === "automatic") {
    return { planRewrite: false, scheduleEdit: true };
  }
  const text = input.userText ?? "";
  const planRewrite =
    !input.hasActivePlan || REWRITE_PATTERNS.some((pattern) => pattern.test(text));
  const scheduleEdit =
    input.hasActivePlan &&
    (planRewrite || SCHEDULE_PATTERNS.some((pattern) => pattern.test(text)));
  return { planRewrite, scheduleEdit };
}

type ContextRun = {
  id: string;
  date: Date;
  distanceMiles: number;
  durationMin: number | null;
  type: string;
  source: string;
  stravaActivityId: string | null;
  notes: string | null;
};

type ContextWorkout = {
  dayOfWeek: number;
  type: string;
  title: string;
  description: string | null;
  distanceMiles: number | null;
  durationMin: number | null;
  targetPace: string | null;
  completed: boolean;
};

type ContextPlan = {
  title: string;
  goal: string | null;
  raceDate: Date | null;
  taperDays: number | null;
  startDate: Date;
  weeks: Array<{
    weekNumber: number;
    focus: string | null;
    workouts: ContextWorkout[];
  }>;
};

function clip(value: string | null | undefined, max: number): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

export function formatCoachTurnContext(input: {
  isoDate: string;
  weekday: string;
  hasActivePlan: boolean;
  plan: ContextPlan | null;
  runs: ContextRun[];
}): string {
  const lines: string[] = [
    `Today is ${input.weekday}, ${input.isoDate}.`,
  ];

  if (!input.plan) {
    lines.push("No active training plan.");
  } else {
    lines.push(
      `Active plan: ${input.plan.title}` +
        (input.plan.goal ? ` — ${clip(input.plan.goal, 120)}` : "") +
        (input.plan.raceDate
          ? ` Race ${input.plan.raceDate.toISOString().slice(0, 10)}` +
            (input.plan.taperDays != null ? ` taper ${input.plan.taperDays}d` : "")
          : ""),
    );
    const today: string[] = [];
    const week: string[] = [];
    for (const planWeek of input.plan.weeks) {
      for (const workout of planWeek.workouts) {
        const dateKey = workoutDateKey(
          input.plan.startDate,
          planWeek.weekNumber,
          workout.dayOfWeek,
        );
        const bits = [
          workout.title,
          workout.type,
          workout.distanceMiles != null ? formatMiles(workout.distanceMiles) : null,
          workout.durationMin != null ? `${workout.durationMin} min` : null,
          workout.targetPace ? `pace ${workout.targetPace}` : null,
          workout.completed ? "marked done" : null,
        ].filter(Boolean);
        const line = `${dateKey}: ${bits.join(" · ")}`;
        if (dateKey === input.isoDate) today.push(line);
        if (dateKey >= input.isoDate && dateKey <= addDays(input.isoDate, 6)) {
          week.push(line);
        }
      }
    }
    lines.push(
      today.length
        ? `Today's workout${today.length > 1 ? "s" : ""}: ${today.join(" | ")}`
        : "Nothing scheduled for today.",
    );
    if (week.length) {
      lines.push(`Next 7 days: ${week.slice(0, 12).join(" | ")}`);
    }
  }

  if (!input.runs.length) {
    lines.push("No logged runs yet.");
  } else {
    lines.push("Recent runs (newest first). Call get_run_detail with the id before reviewing splits, heart rate, or hills:");
    for (const run of input.runs) {
      const pace = formatRunPace(run.distanceMiles, run.durationMin);
      const note = clip(run.notes, NOTE_CLIP);
      lines.push(
        [
          `id ${run.id}`,
          run.date.toISOString().slice(0, 10),
          formatMiles(run.distanceMiles),
          run.durationMin != null ? `${run.durationMin} min` : null,
          pace,
          run.type,
          run.source,
          run.stravaActivityId ? "splits/HR/hills available" : null,
          note ? `note: ${note}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      );
    }
  }

  return lines.join("\n");
}

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function loadCoachTurnContext(
  userId: string,
  timeZone?: string | null,
): Promise<{ text: string; hasActivePlan: boolean }> {
  const clock = getCoachClock(timeZone);
  const { prisma } = await import("@/lib/prisma");
  const [runs, plan] = await Promise.all([
    prisma.run.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: RECENT_RUN_LIMIT,
      select: {
        id: true,
        date: true,
        distanceMiles: true,
        durationMin: true,
        type: true,
        source: true,
        stravaActivityId: true,
        notes: true,
      },
    }),
    prisma.trainingPlan.findFirst({
      where: { userId, isActive: true },
      include: {
        weeks: {
          orderBy: { weekNumber: "asc" },
          include: { workouts: { orderBy: { dayOfWeek: "asc" } } },
        },
      },
    }),
  ]);

  return {
    hasActivePlan: Boolean(plan),
    text: formatCoachTurnContext({
      isoDate: clock.isoDate,
      weekday: clock.weekday,
      hasActivePlan: Boolean(plan),
      plan,
      runs,
    }),
  };
}
