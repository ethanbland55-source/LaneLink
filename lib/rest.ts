/**
 * Rest timer science: how long to rest between sets, and what colour the timer is.
 *
 * Defaults (seconds), with the reasoning:
 *  - Strength, 3 reps: min 180 / ideal 210 / max 300. Heavy triples need near-full
 *    phosphocreatine and nervous-system recovery. Schoenfeld et al. 2016 (JSCR):
 *    3-minute rests beat 1-minute rests for strength AND hypertrophy in trained men.
 *    de Salles et al. 2009 (Sports Med review): 3–5 min for maximal strength.
 *  - Strength, 5 reps: 150 / 180 / 240.  Strength, 8 reps: 120 / 150 / 180.
 *    NSCA Essentials (Haff & Triplett 2016): strength/power 2–5 min; hypertrophy
 *    30–90 s (we stay above that because performance here comes first).
 *    Grgic et al. 2017 review: longer rests protect repetitions across sets.
 *  - Power (loaded: hang clean, power pull-up): 150 / 180 / 240. Quality of every rep
 *    matters more than density, so rest like strength.
 *  - Plyo / bodyweight power (jumps, power press-ups): 90 / 120 / 180. Near-full
 *    phosphocreatine resynthesis takes about 2–3 min; lighter loads need a bit less.
 *  - Core: 45 / 60 / 90.
 *  - Taper (any non-core): 120 / 150 / 210. Only 2 sets of 3 at 80%, so fatigue is low and
 *    there is no reason to dawdle, but quality still comes first.
 *  - Anything else: generic fallback by reps (<=3: 3-rep window … >8: 90/120/150).
 *
 * `loadPct` is accepted so callers can pass the whole prescription, but the
 * windows do not change with it: the taper flag already carries the "80%" case.
 *
 * restState colours: short (< min, red), ready (min..max inclusive, green), long (> max, amber).
 */
import type { ExerciseKind } from "@/lib/gymplan";

export type RestWindow = { min: number; ideal: number; max: number }; // seconds

const W = (min: number, ideal: number, max: number): RestWindow => ({ min, ideal, max });

export const REST_STRENGTH_3 = W(180, 210, 300);
export const REST_STRENGTH_5 = W(150, 180, 240);
export const REST_STRENGTH_8 = W(120, 150, 180);
export const REST_POWER = W(150, 180, 240);
export const REST_PLYO = W(90, 120, 180);
export const REST_CORE = W(45, 60, 90);
export const REST_TAPER = W(120, 150, 210);
export const REST_FALLBACK_HIGH_REPS = W(90, 120, 150);

function byReps(reps: number): RestWindow {
  if (reps <= 3) return REST_STRENGTH_3;
  if (reps <= 5) return REST_STRENGTH_5;
  if (reps <= 8) return REST_STRENGTH_8;
  return REST_FALLBACK_HIGH_REPS;
}

export function restFor(x: { kind: ExerciseKind; reps: number; loadPct?: number; taper?: boolean }): RestWindow {
  if (x.kind === "core") return { ...REST_CORE };
  if (x.taper) return { ...REST_TAPER };
  switch (x.kind) {
    case "strength": return { ...byReps(x.reps) };
    case "power": return { ...REST_POWER };
    case "plyo": return { ...REST_PLYO };
    default: return { ...byReps(x.reps) };
  }
}

export function restState(elapsedSec: number, w: RestWindow): "short" | "ready" | "long" {
  if (elapsedSec < w.min) return "short";
  if (elapsedSec <= w.max) return "ready";
  return "long";
}

/**
 * The rest after one particular set. The exercise window is the middle of the road; this
 * shades it by what just happened:
 *  - Position: early sets need less (about 90% after set 1), later sets more (110% before
 *    the last one), as fatigue builds across sets (Willardson 2006 review; Grgic 2017).
 *  - Workout fatigue: up to +8% by how far through the whole session you are.
 *  - Missed reps: +10% per rep short of target, up to +25% — a sign recovery wasn't full.
 *  - Load: heavier than suggested adds up to +15%; clearly lighter takes 5% off.
 * The factor stays between 0.8 and 1.35 and times round to 5 s.
 */
export function restAfterSet(
  w: RestWindow,
  x: { setNo: number; sets: number; workoutFrac: number; reps?: number; target?: number; weightKg?: number | null; suggestKg?: number | null },
): RestWindow {
  // Between sets 1→2 … (n-1)→n, rising from 0.9 to 1.1; two-set exercises sit at 1.
  let f = x.sets > 2 ? 0.9 + (0.2 * Math.min(x.setNo - 1, x.sets - 2)) / (x.sets - 2) : 1;
  f += 0.08 * Math.max(0, Math.min(1, x.workoutFrac));
  if (x.target && x.reps != null && x.reps < x.target) f += Math.min(0.25, 0.1 * (x.target - x.reps));
  if (x.weightKg && x.suggestKg) {
    const r = x.weightKg / x.suggestKg;
    if (r > 1) f += Math.min(0.15, r - 1);
    else if (r < 0.9) f -= 0.05;
  }
  f = Math.max(0.8, Math.min(1.35, f));
  const r5 = (v: number) => Math.round((v * f) / 5) * 5;
  return { min: r5(w.min), ideal: r5(w.ideal), max: r5(w.max) };
}
