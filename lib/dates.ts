/**
 * Tiny calendar helpers. Every day is an ISO string "YYYY-MM-DD" and every
 * calculation is done on UTC midnights, so British Summer Time changes
 * (late March / late October) can never make a day 23 or 25 hours long and
 * throw a day count out by one.
 */

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

const WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const MS_DAY = 86_400_000;

function toUtc(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  const dt = new Date(ms);
  const y = String(dt.getUTCFullYear()).padStart(4, "0");
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** The day n days after `day` (n may be negative). */
export function addDays(day: string, n: number): string {
  return fromUtc(toUtc(day) + n * MS_DAY);
}

/** Whole days from a to b (b − a). Positive when b is later. */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / MS_DAY);
}

/** Position in the week, Monday = 0 … Sunday = 6. */
function mondayIndex(day: string): number {
  return (new Date(toUtc(day)).getUTCDay() + 6) % 7;
}

/** The Monday of the ISO week that contains `day`. */
export function weekStart(day: string): string {
  return addDays(day, -mondayIndex(day));
}

export function weekdayOf(day: string): Weekday {
  return WEEKDAYS[mondayIndex(day)];
}

/** Every day from `from` to `to`, both included. Empty if to < from. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const n = daysBetween(from, to);
  for (let i = 0; i <= n; i++) out.push(addDays(from, i));
  return out;
}

/** ISO week label such as "2027-W10" (ISO year, so 2026-12-31 may be 2027-W53/W01). */
export function isoWeekKey(day: string): string {
  const monday = weekStart(day);
  const thursday = addDays(monday, 3);
  const isoYear = Number(thursday.slice(0, 4));
  const jan1 = `${isoYear}-01-01`;
  const week = Math.floor(daysBetween(jan1, thursday) / 7) + 1;
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}
