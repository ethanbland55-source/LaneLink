/**
 * The coach: reads the scale and decides two things.
 *
 * 1. **The focus** (when it's on auto): Perform, Balanced or Lean.
 *    - Inside a taper or a meet → Perform, always. You don't diet into a taper.
 *    - Body fat more than 1 point over your target → Lean.
 *    - Within a point of it → Balanced (recomposition: lose a little fat, build).
 *    - More than a point under it → Perform (a small surplus to build muscle).
 *    Body fat comes from the scan trend when there's enough of it, otherwise
 *    the latest scan.
 *
 * 2. **The steer**: a small calorie correction (±3% a step, ±12% in total),
 *    because every energy equation is a few hundred kcal wrong for somebody.
 *    It compares how fast your trend weight is actually moving with what the
 *    focus is aiming for, and only acts when the gap is bigger than the noise
 *    in the slope (one standard error), at most once a week. Scans add a
 *    second opinion once there are enough of them: body fat climbing while
 *    you're trying to lose it tightens a little more; lean mass falling fast
 *    loosens, because losing muscle is the one outcome that is never worth it.
 *
 * The rates come from lib/trend.ts, which already corrects for time of day
 * (an evening weigh-in reads ~1 kg heavy) and smooths out a salty dinner.
 */

import { composition, isScan, weightRate, type Composition, type Rate, type WeighIn } from "./trend";
import { FOCUS, type Focus } from "./day";

export const STEER_STEP = 0.03;
export const STEER_MAX = 0.12;
export const STEER_EVERY_DAYS = 7;
export const RATE_WINDOW = 21;
export const MIN_READINGS = 6;
export const MIN_SPAN_DAYS = 10;

export type CoachInput = {
  entries: WeighIn[];
  today: string;
  focus: Focus;
  focusAuto: boolean;
  bfTarget: number | null;
  steer: number;
  steerOn: string | null;
  /** True inside a taper or meet window (from lib/season.ts). */
  protect: boolean;
};

export type CoachOut = {
  focus: Focus;
  focusWhy: string;
  rate: Rate | null;
  comp: Composition | null;
  bfNow: number | null;
  aim: [number, number];
  steer: number;
  steerChanged: boolean;
  headline: string;
  detail: string;
  tone: "good" | "watch" | "act" | "wait";
  readingsNeeded: number;
};

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

export function coach(x: CoachInput): CoachOut {
  const rate = weightRate(x.entries, RATE_WINDOW);
  const comp = composition(x.entries);
  const latestScan = [...x.entries].filter(isScan).sort((a, b) => (a.day < b.day ? 1 : -1))[0];
  const bfNow = comp?.settled ? comp.current.bfPct : latestScan?.bf_pct != null ? Number(latestScan.bf_pct) : null;

  // ---- focus --------------------------------------------------------------
  let focus = x.focus;
  let focusWhy = "You chose this.";
  if (x.protect) {
    focus = "perform";
    focusWhy = "Taper or meet — fuelling comes first.";
  } else if (x.focusAuto) {
    if (bfNow == null || x.bfTarget == null) {
      focus = "balanced";
      focusWhy = "No scan yet — balanced until there is one.";
    } else if (bfNow > x.bfTarget + 1) {
      focus = "lean";
      focusWhy = `Body fat ${bfNow.toFixed(1)}% vs your ${x.bfTarget}% target.`;
    } else if (bfNow < x.bfTarget - 1) {
      focus = "perform";
      focusWhy = `Under your ${x.bfTarget}% target — room to build.`;
    } else {
      focus = "balanced";
      focusWhy = `Close to your ${x.bfTarget}% target — recomposition.`;
    }
  }
  const aim = FOCUS[focus].aimPctWeek;

  // ---- steer --------------------------------------------------------------
  let steer = x.steer;
  let steerChanged = false;
  const due = !x.steerOn || daysBetween(x.steerOn, x.today) >= STEER_EVERY_DAYS;
  const enough = !!rate && rate.readings >= MIN_READINGS && rate.days >= MIN_SPAN_DAYS;
  const readingsNeeded = rate ? Math.max(0, MIN_READINGS - rate.readings) : MIN_READINGS;

  let headline = "";
  let detail = "";
  let tone: CoachOut["tone"] = "wait";

  if (!enough) {
    headline = readingsNeeded > 0 ? `${readingsNeeded} more weigh-in${readingsNeeded === 1 ? "" : "s"} to start steering` : "A few more days to start steering";
    detail = "";
  } else {
    const pct = rate!.pctPerWeek;
    const se = rate!.sePctPerWeek;
    let move = 0;
    if (pct < aim[0] - se) move = +STEER_STEP;
    else if (pct > aim[1] + se) move = -STEER_STEP;

    if (comp?.settled && !x.protect) {
      if ((focus === "lean" || focus === "balanced") && comp.bfPtsPerMonth > comp.bfSePtsPerMonth && move >= 0) move -= STEER_STEP / 2;
      if (comp.leanKgPerMonth < -0.5 - comp.leanSeKgPerMonth && move <= 0) move += STEER_STEP * 0.66;
    }
    if (x.protect) move = Math.max(0, move);

    const sign = (v: number) => (v > 0 ? "+" : "");
    const rateTxt = `${sign(pct)}${pct.toFixed(2)}%/wk (${sign(rate!.kgPerWeek)}${rate!.kgPerWeek.toFixed(2)} kg)`;
    if (move !== 0 && due) {
      steer = Math.max(-STEER_MAX, Math.min(STEER_MAX, x.steer + move));
      steerChanged = steer !== x.steer;
    }
    if (move === 0) {
      tone = "good";
      headline = "On track";
      detail = `Trend ${rateTxt} — inside the ${aim[0]} to ${aim[1]}%/wk aim for ${FOCUS[focus].label}.`;
    } else if (move > 0) {
      tone = "act";
      headline = steerChanged ? "Eating a little more" : "Leaning towards more food";
      detail = `Trend ${rateTxt} is below the aim. ${steerChanged ? `Food up ~${Math.round(STEER_STEP * 100)}%.` : "Next adjustment when a week has passed."}`;
    } else {
      tone = "act";
      headline = steerChanged ? "Trimming a little" : "Leaning towards less food";
      detail = `Trend ${rateTxt} is above the aim. ${steerChanged ? `Food down ~${Math.round(STEER_STEP * 100)}%.` : "Next adjustment when a week has passed."}`;
    }
  }

  return { focus, focusWhy, rate, comp, bfNow, aim, steer, steerChanged, headline, detail, tone, readingsNeeded };
}
