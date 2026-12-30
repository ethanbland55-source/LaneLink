/**
 * Season calendar: meets and the swim taper.
 *
 * Pure functions only. "Today" is never read from the clock; every function
 * takes the day it should answer for. All date maths is in UTC (see dates.ts).
 *
 * THE RULES, AS THE ATHLETE STATED THEM
 *
 * 1. Which meets get a taper ("taper meets")
 *    - Priority "A" meets always get a taper.
 *    - "B" meets are trained through (no taper) UNLESS fullSend is switched on.
 *    - "C" meets are practice meets, same as B: no taper unless fullSend.
 *    - Any meet with fullSend = true is a taper meet, whatever its priority.
 *
 * 2. The taper itself, counted in days before the meet's first day (daysOut)
 *    - 14 down to 7 days out  -> taper75: 75% of normal volume, intensity stays high.
 *    - 6 down to 3 days out   -> taper50: 50% volume, same intensity.
 *    - 2 and 1 days out       -> rest: no swimming at all (0%).
 *    - first day to last day of the meet -> meet (racing).
 *    - the 2 days after the meet's last day -> recover (60%).
 *    - anything else          -> build (100%).
 *
 * 3. Full send
 *    A meet can be switched to full send at short notice (e.g. it is the last
 *    chance to get a qualifying time). `fullSendFrom` is the day the switch was
 *    made. From then on the same days-out rules apply, but they NEVER apply
 *    retroactively: days before fullSendFrom stay whatever they were (build,
 *    or a taper toward some other meet). If fullSend is on and fullSendFrom is
 *    missing/null, the switch is treated as always having been on.
 *    (An "A" meet is a taper meet regardless, so fullSendFrom does not hold it back.)
 *
 * 4. Overlaps
 *    - Always taper toward the NEAREST upcoming taper meet.
 *    - A meet day itself always wins, for ANY priority: racing days are racing days.
 *    - Between rest / recover / taper on one day, the order is
 *      rest (0%) > recover (60%) > taper50/taper75 > build. i.e. the
 *      quietest instruction wins, except that recover beats taper50 because
 *      "just raced" is the stronger fact.
 *    - Recovery only follows meets that are taper meets (A or full send);
 *      after a B/C meet he simply carries on training.
 *
 * 5. Compliance
 *    Coaches taper weekly totals, so `weekVolumeCheck` compares week sums, and
 *    `taperCompliance` does the same per day. The baseline is the mean daily
 *    metres of build days that had swimming (> 0 m) in the 21 days before the
 *    taper started (or before `baselineFrom` when given).
 */

import { addDays, daysBetween, eachDay, weekStart } from "@/lib/dates";
import { itemsOn, type Block, type TaperWeek, type WeekPlan } from "@/lib/gymweek";

export type Priority = "A" | "B" | "C"; // A = taper for it, B = train through (no taper unless fullSend), C = practice meet
export type Meet = {
  id: string;
  name: string;
  start: string;
  end: string;
  course: "SC" | "LC";
  priority: Priority;
  fullSend?: boolean;
  fullSendFrom?: string | null;
};
export type SwimPhase = "build" | "taper75" | "taper50" | "rest" | "meet" | "recover";
export type SwimDay = {
  day: string;
  phase: SwimPhase;
  volumePct: number;
  /** The meet this phase is about (null in plain build). */
  meet: Meet | null;
  /** Days from `day` to the meet's first day; 0 or negative once it has started; null in plain build. */
  daysOut: number | null;
  label: string;
  reason: string;
};

// ---- tunable constants -------------------------------------------------
export const TAPER_START_DAYS_OUT = 14;
export const TAPER75_FROM = 14;
export const TAPER75_TO = 7;
export const TAPER50_FROM = 6;
export const TAPER50_TO = 3;
export const REST_FROM = 2;
export const REST_TO = 1;
export const RECOVER_DAYS = 2;
export const VOLUME_BUILD = 100;
export const VOLUME_TAPER75 = 75;
export const VOLUME_TAPER50 = 50;
export const VOLUME_REST = 0;
export const VOLUME_RECOVER = 60;
export const VOLUME_MEET = 100;
export const BASELINE_WINDOW_DAYS = 21;
export const OVER_FACTOR = 1.1;
export const UNDER_FACTOR = 0.6;

/** Is this meet a taper meet on this particular day (priority A, or full send already switched on)? */
export function taperEligible(meet: Meet, day: string): boolean {
  if (meet.priority === "A") return true;
  if (!meet.fullSend) return false;
  return !meet.fullSendFrom || day >= meet.fullSendFrom;
}

/** Is this a taper meet at all, ignoring when the switch was made? */
export function isTaperMeet(meet: Meet): boolean {
  return meet.priority === "A" || !!meet.fullSend;
}

/** First day of the taper for a meet (14 days out, or the full-send switch day if later). */
export function taperStartDay(meet: Meet): string {
  const nominal = addDays(meet.start, -TAPER_START_DAYS_OUT);
  if (meet.priority !== "A" && meet.fullSend && meet.fullSendFrom && meet.fullSendFrom > nominal) {
    return meet.fullSendFrom;
  }
  return nominal;
}

/** Nearest meet starting after `day` that is a taper meet as of `day`. */
export function nextTaperMeet(day: string, meets: Meet[]): Meet | null {
  let best: Meet | null = null;
  for (const m of meets) {
    if (m.start > day && taperEligible(m, day) && (!best || m.start < best.start)) best = m;
  }
  return best;
}

function plural(n: number, w: string): string {
  return `${n} ${w}${n === 1 ? "" : "s"}`;
}

export function swimDay(day: string, meets: Meet[]): SwimDay {
  // 1. racing days always win
  const racing = meets
    .filter((m) => m.start <= day && day <= m.end)
    .sort((a, b) => a.priority.localeCompare(b.priority) || a.start.localeCompare(b.start))[0];
  if (racing) {
    return {
      day, phase: "meet", volumePct: VOLUME_MEET, meet: racing,
      daysOut: daysBetween(day, racing.start),
      label: `Race day — ${racing.name}`,
      reason: `${racing.name} is on today, so this is a racing day whatever its priority.`,
    };
  }

  // 2. taper toward the nearest upcoming taper meet
  const next = nextTaperMeet(day, meets);
  let taper: SwimDay | null = null;
  if (next) {
    const out = daysBetween(day, next.start);
    if (out <= TAPER_START_DAYS_OUT) {
      if (out >= TAPER75_TO) {
        taper = {
          day, phase: "taper75", volumePct: VOLUME_TAPER75, meet: next, daysOut: out,
          label: "Taper · 75% volume",
          reason: `${plural(out, "day")} to ${next.name}: 75% of normal volume, keep the intensity high.`,
        };
      } else if (out >= TAPER50_TO) {
        taper = {
          day, phase: "taper50", volumePct: VOLUME_TAPER50, meet: next, daysOut: out,
          label: "Taper · 50% volume",
          reason: `${plural(out, "day")} to ${next.name}: half volume at the same intensity.`,
        };
      } else {
        taper = {
          day, phase: "rest", volumePct: VOLUME_REST, meet: next, daysOut: out,
          label: `No swim — ${plural(out, "day")} to ${next.name}`,
          reason: `No swimming in the last ${plural(REST_FROM, "day")} before ${next.name}.`,
        };
      }
    }
  }
  if (taper && taper.phase === "rest") return taper;

  // 3. recovery after a taper meet
  let rec: Meet | null = null;
  for (const m of meets) {
    if (isTaperMeet(m) && m.end < day && day <= addDays(m.end, RECOVER_DAYS)) {
      if (!rec || m.end > rec.end) rec = m;
    }
  }
  if (rec) {
    return {
      day, phase: "recover", volumePct: VOLUME_RECOVER, meet: rec,
      daysOut: daysBetween(day, rec.start),
      label: `Recovery · ${VOLUME_RECOVER}% volume`,
      reason: `${plural(daysBetween(rec.end, day), "day")} after ${rec.name}: ease back in at ${VOLUME_RECOVER}% volume.`,
    };
  }
  if (taper) return taper;

  return {
    day, phase: "build", volumePct: VOLUME_BUILD, meet: null, daysOut: null,
    label: "Build · full volume",
    reason: "No taper meet inside the next 14 days, so train as normal.",
  };
}

type OwnTaper = { on: boolean; weeks?: TaperWeek[] | null };
/** The week of a taper set up by hand that this day falls in, for the next meet it's for. */
export function taperWeekOn(day: string, meets: Meet[], taper?: OwnTaper): TaperWeek | null {
  if (!taper?.on || !taper.weeks?.length) return null;
  const next = nextTaperMeet(day, meets);
  return next ? taper.weeks[daysBetween(weekStart(day), weekStart(next.start)) / 7] ?? null : null;
}

/** What's been written on the calendar by hand, and the taper if that was too. */
export type Written = { weeks: { weekStart: string; plan?: WeekPlan | null }[]; blocks: Block[]; taper?: OwnTaper };

/**
 * The day with anything written by hand on top. The rules above are where a taper
 * starts; a week given its own swimming volume, or a timetable with a swim on a day
 * they'd leave empty, wins. Race days never change.
 */
export function swimPlanned(day: string, meets: Meet[], w: Written): SwimDay {
  const sd = swimDay(day, meets);
  if (sd.phase === "meet") return sd;
  const swims = itemsOn(day, w.blocks)?.some((x) => x.type === "swim") ?? false;
  const volume = w.weeks.find((x) => weekStart(x.weekStart) === weekStart(day))?.plan?.volume ?? taperWeekOn(day, meets, w.taper)?.volume;
  const resting = sd.phase === "rest" && !swims;
  if (volume == null) return sd.phase === "rest" && swims ? { ...sd, phase: "taper50", volumePct: VOLUME_TAPER50, label: `Taper · ${VOLUME_TAPER50}% volume`, reason: "On your timetable." } : sd;
  if (resting) return sd;
  const phase: SwimPhase = volume >= 100 ? "build" : volume > 60 ? "taper75" : volume > 0 ? "taper50" : "rest";
  return { ...sd, phase, volumePct: volume, label: volume >= 100 ? "Build · full volume" : volume ? `${sd.phase === "build" ? "Easier week" : "Taper"} · ${volume}% volume` : "No swim this week", reason: "Set by you." };
}

export function swimRange(from: string, to: string, meets: Meet[], w: Written = { weeks: [], blocks: [] }): SwimDay[] {
  return eachDay(from, to).map((d) => swimPlanned(d, meets, w));
}

// ---- compliance --------------------------------------------------------

export type ComplianceStatus = "ok" | "over" | "under" | "rest-broken" | "n/a";
export type ComplianceRow = {
  day: string;
  phase: SwimPhase;
  target: number | null;
  actual: number;
  status: ComplianceStatus;
};

/** Mean metres of build days with swimming in the 21 days before `anchor`; null if there are none. */
function baselineBefore(anchor: string, metresByDay: Map<string, number>, meets: Meet[], w: Written): number | null {
  let sum = 0;
  let n = 0;
  for (const d of eachDay(addDays(anchor, -BASELINE_WINDOW_DAYS), addDays(anchor, -1))) {
    const m = metresByDay.get(d) ?? 0;
    if (m > 0 && swimPlanned(d, meets, w).phase === "build") {
      sum += m;
      n++;
    }
  }
  return n ? sum / n : null;
}

function metresMap(days: { day: string; metres: number }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const d of days) map.set(d.day, (map.get(d.day) ?? 0) + d.metres);
  return map;
}

/** Baseline anchor for a day: `baselineFrom` if given, else the start of the taper that day belongs to. */
function anchorFor(sd: SwimDay, baselineFrom?: string): string | null {
  if (baselineFrom) return baselineFrom;
  // An easier week with no meet behind it is measured against the weeks before it.
  return sd.meet ? taperStartDay(sd.meet) : sd.volumePct < VOLUME_BUILD ? weekStart(sd.day) : null;
}

export function taperCompliance(
  days: { day: string; metres: number }[],
  meets: Meet[],
  baselineFrom?: string,
  w: Written = { weeks: [], blocks: [] },
): ComplianceRow[] {
  const by = metresMap(days);
  const cache = new Map<string, number | null>();
  const sorted = [...new Set(days.map((d) => d.day))].sort();
  return sorted.map((day) => {
    const sd = swimPlanned(day, meets, w);
    const actual = by.get(day) ?? 0;
    const row = (target: number | null, status: ComplianceStatus): ComplianceRow => ({ day, phase: sd.phase, target, actual, status });
    if (sd.phase !== "taper75" && sd.phase !== "taper50" && sd.phase !== "rest") return row(null, "n/a");
    const anchor = anchorFor(sd, baselineFrom);
    if (!anchor) return row(null, "n/a");
    if (!cache.has(anchor)) cache.set(anchor, baselineBefore(anchor, by, meets, w));
    const base = cache.get(anchor) ?? null;
    if (sd.phase === "rest") return row(0, actual > 0 ? "rest-broken" : "ok");
    if (base === null) return row(null, "n/a");
    const target = (base * sd.volumePct) / 100;
    if (actual <= 0) return row(target, "n/a");
    if (actual > target * OVER_FACTOR) return row(target, "over");
    if (actual < target * UNDER_FACTOR) return row(target, "under");
    return row(target, "ok");
  });
}

export type WeekVolumeRow = {
  weekStart: string;
  target: number | null;
  actual: number;
  /** actual / target, null when there is no target. */
  ratio: number | null;
  status: "ok" | "over" | "under" | "rest-broken" | "n/a";
};

/**
 * Weekly version of taperCompliance. Only weeks that contain at least one
 * taper75/taper50/rest day are reported. Target = sum over the week's days of
 * baseline × volumePct (build days count 100%, recover 60%, rest 0%); meet
 * days are left out of both sides because racing metres are not training load.
 * Weeks with nothing logged are "n/a". "rest-broken" is reported if the week
 * has metres on a rest day and is otherwise ok.
 */
export function weekVolumeCheck(
  days: { day: string; metres: number }[],
  meets: Meet[],
  baselineFrom?: string,
  w: Written = { weeks: [], blocks: [] },
): WeekVolumeRow[] {
  if (!days.length) return [];
  const by = metresMap(days);
  const keys = [...by.keys()].sort();
  const first = weekStart(keys[0]);
  const last = weekStart(keys[keys.length - 1]);
  const out: WeekVolumeRow[] = [];
  for (let ws = first; ws <= last; ws = addDays(ws, 7)) {
    const wd = eachDay(ws, addDays(ws, 6)).map((d) => swimPlanned(d, meets, w));
    const tapered = wd.find((s) => s.phase === "taper75" || s.phase === "taper50" || s.phase === "rest");
    if (!tapered) continue;
    const anchor = anchorFor(tapered, baselineFrom);
    const base = anchor ? baselineBefore(anchor, by, meets, w) : null;
    let actual = 0;
    let target = 0;
    let restBroken = false;
    let logged = false;
    for (const s of wd) {
      if (s.phase === "meet") continue;
      const m = by.get(s.day) ?? 0;
      if (by.has(s.day)) logged = true;
      actual += m;
      target += ((base ?? 0) * s.volumePct) / 100;
      if (s.phase === "rest" && m > 0) restBroken = true;
    }
    if (base === null || !logged) {
      out.push({ weekStart: ws, target: base === null ? null : target, actual, ratio: null, status: restBroken ? "rest-broken" : "n/a" });
      continue;
    }
    const ratio = target > 0 ? actual / target : null;
    let status: WeekVolumeRow["status"] = "ok";
    if (restBroken) status = "rest-broken";
    else if (actual > target * OVER_FACTOR) status = "over";
    else if (actual < target * UNDER_FACTOR) status = "under";
    out.push({ weekStart: ws, target, actual, ratio, status });
  }
  return out;
}
