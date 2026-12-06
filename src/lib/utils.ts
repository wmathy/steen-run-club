export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export function formatMiles(miles: number): string {
  return `${miles.toFixed(miles >= 10 ? 1 : 2)} mi`;
}

export function formatDuration(min: number | null | undefined): string {
  if (min == null) return "—";
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h <= 0) return `${m} min`;
  return `${h}h ${m.toString().padStart(2, "0")}m`;
}

/** Pace from logged distance and duration, e.g. "8:42/mi". Null when either is missing. */
export function formatRunPace(
  distanceMiles: number,
  durationMin: number | null | undefined,
): string | null {
  if (durationMin == null || !(distanceMiles > 0) || !(durationMin > 0)) return null;
  const totalSeconds = Math.round((durationMin * 60) / distanceMiles);
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return null;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}/mi`;
}

/** dayOfWeek in plans: 0=Monday … 6=Sunday */
export function dayName(dayOfWeek: number): string {
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][dayOfWeek] ?? "?";
}

export function workoutTypeLabel(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

/**
 * Parse a calendar date (YYYY-MM-DD or Date) into a local noon Date.
 * For Date values from Postgres/Prisma (often midnight or noon UTC), use
 * UTC Y/M/D so US timezones don't shift the calendar day back one day.
 * Always returns a fresh Date (never mutates input).
 */
export function parsePlanDate(value: Date | string): Date {
  if (value instanceof Date) {
    const y = value.getUTCFullYear();
    const m = value.getUTCMonth();
    const d = value.getUTCDate();
    return new Date(y, m, d, 12, 0, 0);
  }
  const s = String(value).slice(0, 10);
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

/** Stable YYYY-MM-DD from a local-noon plan Date (or any local calendar Date). */
export function calendarDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Today's calendar key in the environment's local timezone. */
export function todayDateKey(now = new Date()): string {
  return calendarDateKey(
    new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0),
  );
}

/**
 * Monday (local) of the week containing `date`.
 * JS getDay(): 0=Sun … 6=Sat → plan dayOfWeek 0=Mon … 6=Sun.
 */
export function startOfWeekMonday(date: Date | string): Date {
  const d = parsePlanDate(date);
  const jsDay = d.getDay(); // 0=Sun … 6=Sat
  const offsetToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  const out = new Date(d.getTime());
  out.setDate(out.getDate() + offsetToMonday);
  return out;
}

/**
 * Week N Mon–Sun. Week 1 is the Monday-week that contains plan.startDate
 * (so day names always match real calendar dates).
 */
export function weekDateRange(
  planStart: Date | string,
  weekNumber: number,
): { start: Date; end: Date } {
  const start = startOfWeekMonday(planStart);
  const startCopy = new Date(start.getTime());
  startCopy.setDate(startCopy.getDate() + (weekNumber - 1) * 7);
  const end = new Date(startCopy.getTime());
  end.setDate(end.getDate() + 6);
  return { start: startCopy, end };
}

/**
 * Concrete date for a workout.
 * dayOfWeek: 0=Monday … 6=Sunday, relative to the Monday of plan week N.
 */
export function workoutDate(
  planStart: Date | string,
  weekNumber: number,
  dayOfWeek: number,
): Date {
  const d = startOfWeekMonday(planStart);
  const dow = Math.min(6, Math.max(0, Math.floor(dayOfWeek)));
  const out = new Date(d.getTime());
  out.setDate(out.getDate() + (weekNumber - 1) * 7 + dow);
  return out;
}

/** YYYY-MM-DD for a plan workout (stable across client/server when start is ISO date). */
export function workoutDateKey(
  planStart: Date | string,
  weekNumber: number,
  dayOfWeek: number,
): string {
  return calendarDateKey(workoutDate(planStart, weekNumber, dayOfWeek));
}

/** e.g. "Mar 3" or "Mar 3 – Mar 9, 2026" */
export function formatShortDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function formatWeekRange(start: Date, end: Date): string {
  const sameYear = start.getFullYear() === end.getFullYear();
  const startStr = start.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const endStr = end.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `${startStr} – ${endStr}`;
}
