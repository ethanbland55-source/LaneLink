/**
 * The day engine: from "what kind of day is it" to grams on a plate.
 *
 * You tell it the morning's plan — rest, swim, swim + gym, double — and it
 * works out, in order:
 *
 *  1. **Energy.** Resting metabolism from lean mass (Cunningham, the equation
 *     that holds up best for lean athletes — ten Haaf & Weijs 2014), times an
 *     everyday-movement factor, plus what the training actually costs. A swim
 *     that has its set logged is costed from the set (metres, zones, time); one
 *     that hasn't uses a typical session until it is.
 *  2. **The focus.** Perform, Balanced or Lean (see FOCUS). Lean takes its cut
 *     mostly from rest days and keeps training days fuelled — the "fuel for the
 *     work required" model (Impey et al. 2018) — and never lets a training day's
 *     energy availability drop below 30 kcal/kg lean mass (Loucks 2011), which
 *     is where performance and hormones start to pay for it.
 *  3. **The steer.** A small correction learned from the scale (lib/coach.ts),
 *     because every energy equation is wrong for somebody by a few hundred kcal.
 *  4. **Macros.** Protein per kg of *lean* mass (2.2–2.7 g/kg FFM by focus;
 *     Helms et al. 2014 found 2.3–3.1 g/kg FFM protects muscle in a deficit);
 *     carbohydrate by how hard the day is (3 g/kg rest → 8 g/kg heavy; Burke et
 *     al. 2011, Thomas et al. 2016); fat is what's left, never under 0.6 g/kg.
 *  5. **Slots.** Breakfast, lunch, dinner always. A pre-swim snack and a
 *     recovery feed per swim, a post-gym feed, an optional evening protein. The
 *     training feeds get their carbohydrate and protein first (≈1 g/kg carbs +
 *     0.3 g/kg protein after a swim — Kerksick et al. 2017 ISSN), and the main
 *     meals share the rest, with ~0.4 g/kg protein each (Schoenfeld & Aragon 2018).
 *  6. **Grams.** Each slot's meal is a list of foods with no weights. A small
 *     bounded least-squares solver picks the grams that land the slot and the
 *     day on target, preferring normal-looking portions, then rounds to what you
 *     can actually weigh (5 g, whole bananas, whole bagels).
 *
 * Everything here is pure: no database, no clock. The API passes "today" in.
 */

import { pairCost, pairsIn, pairSlope } from "./pairs";
import { profileFor } from "./foods";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type Macros = { kcal: number; protein: number; carbs: number; fat: number };
export const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

export type Focus = "perform" | "balanced" | "lean";

export type DayKind = "rest" | "swim" | "swim_gym" | "gym" | "double" | "double_gym" | "gala";

export const DAY_KINDS: { id: DayKind; label: string; short: string; swims: number; gym: boolean }[] = [
  { id: "rest", label: "Rest day", short: "Rest", swims: 0, gym: false },
  { id: "swim", label: "Swim", short: "Swim", swims: 1, gym: false },
  { id: "swim_gym", label: "Swim + Gym", short: "Swim+Gym", swims: 1, gym: true },
  { id: "gym", label: "Gym only", short: "Gym", swims: 0, gym: true },
  { id: "double", label: "Double swim", short: "Double", swims: 2, gym: false },
  { id: "double_gym", label: "Double + Gym", short: "Double+Gym", swims: 2, gym: true },
  { id: "gala", label: "Gala / race day", short: "Gala", swims: 1, gym: false },
];

export function kindDef(k: DayKind) {
  return DAY_KINDS.find((d) => d.id === k) ?? DAY_KINDS[0];
}

export type Session =
  | { type: "swim"; slot: "am" | "pm"; at: string | null; minutes: number | null; metres: number | null; load: number | null; zoneMetres?: Partial<Record<1 | 2 | 3 | 4 | 5, number>> | null; logged: boolean }
  | { type: "gym"; /** Set by the timetable. Otherwise it goes in the afternoon. */ slot?: "am" | "pm"; at: string | null; minutes: number | null; session: string | null; logged: boolean };

export type Food = {
  id: number;
  name: string;
  kcal_100: number;
  protein_100: number;
  carbs_100: number;
  fat_100: number;
  unit_grams: number | null;
  unit_name: string | null;
  min_grams: number | null;
  max_grams: number | null;
  food_class: string | null;
};

export type RecipeItem = { foodId: number; min?: number | null; max?: number | null; fixed?: number | null };
export type Slot = "breakfast" | "pre_swim" | "post_swim" | "lunch" | "post_gym" | "dinner" | "snack" | "evening";

export const SLOT_LABEL: Record<Slot, string> = {
  breakfast: "Breakfast",
  pre_swim: "Pre-swim",
  post_swim: "Post-swim",
  lunch: "Lunch",
  post_gym: "Post-gym",
  dinner: "Dinner",
  snack: "Snack",
  evening: "Evening",
};
export const ALL_SLOTS: Slot[] = ["breakfast", "pre_swim", "post_swim", "lunch", "post_gym", "snack", "dinner", "evening"];

export type Recipe = { id: number; name: string; slots: Slot[]; items: RecipeItem[]; favourite: boolean };

export type Body = {
  weightKg: number;
  heightCm: number;
  age: number;
  sex: "male" | "female";
  bfPct: number | null;
  /** Everyday movement on top of BMR, before training. 1.3 ≈ student on their feet a fair bit. */
  neat: number;
};

/** A fixed dose that rides along with a meal. Never resized; its macros (if any) count. */
export type SuppIn = {
  id: number;
  name: string;
  dose: number;
  unit: string;
  timing: "anytime" | "with_food" | "pre_session" | "post_session" | "evening";
  slot: Slot | null;
  trainingOnly: boolean;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
};

export type Treat = { slot: Slot | "extra"; label: string; kcal: number; protein: number; carbs: number; fat: number };

export type DayInput = {
  body: Body;
  focus: Focus;
  /** Learned from the scale: −0.12 … +0.12. */
  steer: number;
  kind: DayKind;
  sessions: Session[];
  /** Swim taper/meet phase can switch a deficit off (never cut into a taper). */
  protectFuel?: boolean;
  foods: Food[];
  recipes: Recipe[];
  /** Pinned recipe per slot for today. Missing = the engine picks. */
  choices: Partial<Record<Slot, number | null>>;
  /** Meals already ticked off, by slot key. They keep their grams; the rest of the day works around them. */
  eaten?: Record<string, Eaten>;
  /** Day number, for gentle rotation between equally good recipes. */
  seed?: number;
  treat?: Treat | null;
  supplements?: SuppIn[];
  /** Keep foods in proportion gently, without the owner's own strong preferences. */
  softPairs?: boolean;
};

export type Eaten = { /** The time the tick filled in, so unticking can take it back out. */ at?: string | null; recipeId: number | null; name: string | null; items: { foodId: number; grams: number }[]; /** Weighed out or cooking: the grams are kept, but it isn't eaten yet. */ held?: boolean };

export type PlannedItem = { foodId: number; name: string; grams: number; units: number | null; unitName: string | null; macros: Macros };
export type PlannedSlot = {
  slot: Slot;
  /** The slot, plus "#1" for the second of its kind on a double day. */
  key: string;
  eaten: boolean;
  label: string;
  at: string | null;
  recipeId: number | null;
  recipeName: string | null;
  pinned: boolean;
  items: PlannedItem[];
  macros: Macros;
  target: Macros;
  why: string;
  treat?: Treat;
  supps: { id: number; name: string; dose: number; unit: string }[];
};

export type Energy = {
  bmr: number;
  bmrMethod: string;
  neat: number;
  training: { label: string; kcal: number }[];
  maintenance: number;
  focusAdjust: number;
  steer: number;
  target: number;
  eaFloorApplied: boolean;
};

export type DayPlan = {
  kind: DayKind;
  focus: Focus;
  energy: Energy;
  target: Macros;
  perKg: { protein: number; carbs: number; fat: number; proteinPerFfm: number | null };
  slots: PlannedSlot[];
  totals: Macros;
  notes: string[];
  ffm: number;
};

/* ------------------------------------------------------------------ */
/* Basics                                                              */
/* ------------------------------------------------------------------ */

const r1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function macrosOf(f: Food, grams: number): Macros {
  const k = grams / 100;
  return { kcal: f.kcal_100 * k, protein: f.protein_100 * k, carbs: f.carbs_100 * k, fat: f.fat_100 * k };
}
export function add(a: Macros, b: Macros): Macros {
  return { kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat };
}
export function sum(list: Macros[]): Macros {
  return list.reduce(add, { ...ZERO });
}
export function round(m: Macros): Macros {
  return { kcal: Math.round(m.kcal), protein: Math.round(m.protein), carbs: Math.round(m.carbs), fat: Math.round(m.fat) };
}

/** Lean mass: from body fat if we have it, otherwise an assumed athletic 13% (men) / 21% (women). */
export function ffmOf(b: Body): number {
  const bf = b.bfPct ?? (b.sex === "male" ? 13 : 21);
  return b.weightKg * (1 - bf / 100);
}

export function bmrOf(b: Body): { kcal: number; method: string } {
  if (b.bfPct != null) return { kcal: 500 + 22 * ffmOf(b), method: "Cunningham (lean mass)" };
  const s = b.sex === "male" ? 5 : -161;
  return { kcal: 10 * b.weightKg + 6.25 * b.heightCm - 5 * b.age + s, method: "Mifflin–St Jeor" };
}

/* ------------------------------------------------------------------ */
/* Training cost                                                       */
/* ------------------------------------------------------------------ */

/** METs by swim zone (Ainsworth Compendium 2011: moderate laps 5.8–8.3, vigorous/competitive 9.8–10.3). */
export const SWIM_MET: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 6.0, 2: 8.3, 3: 9.8, 4: 10.3, 5: 11.0 };
export const DEFAULT_SWIM = { minutes: 90, met: 8.3, metres: 4500 };
export const DEFAULT_GYM = { minutes: 60, met: 5.0 };

export function swimKcal(weightKg: number, s: Extract<Session, { type: "swim" }>): number {
  const minutes = s.minutes ?? DEFAULT_SWIM.minutes;
  let met = DEFAULT_SWIM.met;
  const z = s.zoneMetres;
  if (z) {
    const total = Object.values(z).reduce((a, b) => a + (b ?? 0), 0);
    if (total > 0) {
      met = 0;
      for (const k of [1, 2, 3, 4, 5] as const) met += ((z[k] ?? 0) / total) * SWIM_MET[k];
    }
  }
  // Net of what you'd have burned anyway in that time (MET − 1).
  return (met - 1) * weightKg * (minutes / 60);
}

export function gymKcal(weightKg: number, s: Extract<Session, { type: "gym" }>): number {
  return (DEFAULT_GYM.met - 1) * weightKg * ((s.minutes ?? DEFAULT_GYM.minutes) / 60);
}

/** "Work hours": swim time plus gym time at 60% weight — drives carbohydrate need. */
export function workHours(sessions: Session[]): number {
  let h = 0;
  for (const s of sessions) {
    if (s.type === "swim") h += (s.minutes ?? DEFAULT_SWIM.minutes) / 60;
    else h += (0.6 * (s.minutes ?? DEFAULT_GYM.minutes)) / 60;
  }
  return h;
}

/* ------------------------------------------------------------------ */
/* Focus                                                               */
/* ------------------------------------------------------------------ */

export const FOCUS: Record<
  Focus,
  { label: string; blurb: string; restAdjust: number; trainAdjust: number; proteinFfm: number; carbShift: number; aimPctWeek: [number, number] }
> = {
  perform: {
    label: "Perform",
    blurb: "Fully fuelled. For heavy blocks, tapers and meets.",
    restAdjust: 0,
    trainAdjust: 0.02,
    proteinFfm: 2.2,
    carbShift: 0.5,
    aimPctWeek: [-0.1, 0.25],
  },
  balanced: {
    label: "Balanced",
    blurb: "Slow recomposition: lose a little fat, keep building.",
    restAdjust: -0.1,
    trainAdjust: 0,
    proteinFfm: 2.4,
    carbShift: 0,
    aimPctWeek: [-0.25, 0.05],
  },
  lean: {
    label: "Lean",
    blurb: "Drop fat steadily (~0.5–0.7%/wk) while training stays fuelled.",
    restAdjust: -0.2,
    trainAdjust: -0.1,
    proteinFfm: 2.7,
    carbShift: -0.5,
    aimPctWeek: [-0.75, -0.35],
  },
};

/** Fat never above this (g/kg); the rest of a big day's energy is carbohydrate. */
export const FAT_CAP_PER_KG = 1.0;

/** Carbohydrate g/kg by how hard the day is (Burke 2011 bands, tuned for a swimmer). */
export function carbsPerKg(hours: number, kind: DayKind): number {
  if (kind === "gala") return 8;
  if (hours <= 0.01) return 3;
  if (hours <= 1) return 4.5;
  if (hours <= 2) return 6;
  if (hours <= 3) return 7;
  return 8;
}

/* ------------------------------------------------------------------ */
/* Targets                                                             */
/* ------------------------------------------------------------------ */

export function dayTargets(input: Pick<DayInput, "body" | "focus" | "steer" | "kind" | "sessions" | "protectFuel">): {
  energy: Energy;
  target: Macros;
  perKg: DayPlan["perKg"];
  ffm: number;
  notes: string[];
} {
  const { body, kind, sessions } = input;
  const focus = input.protectFuel && input.focus !== "perform" ? "perform" : input.focus;
  const f = FOCUS[focus];
  const notes: string[] = [];
  if (input.protectFuel && input.focus !== "perform") notes.push("Taper — fully fuelled.");

  const ffm = ffmOf(body);
  const b = bmrOf(body);
  const neat = b.kcal * (body.neat - 1);
  const training = sessions.map((s) =>
    s.type === "swim"
      ? {
          label: s.logged
            ? `Swim · ${s.metres ? `${(s.metres / 1000).toFixed(1)} km · ` : ""}${s.minutes} min`
            : `Swim · estimate${s.metres ? ` ${(s.metres / 1000).toFixed(1)} km` : ""} · ${s.minutes ?? DEFAULT_SWIM.minutes} min`,
          kcal: swimKcal(body.weightKg, s),
        }
      : { label: `Gym${s.session ? ` · ${s.session}` : ""}${s.logged ? ` · ${s.minutes} min` : ` · estimate ${s.minutes ?? DEFAULT_GYM.minutes} min`}`, kcal: gymKcal(body.weightKg, s) }
  );
  const trainKcal = training.reduce((a, t) => a + t.kcal, 0);
  const maintenance = b.kcal + neat + trainKcal;

  const isTraining = sessions.length > 0;
  const focusAdjust = isTraining ? f.trainAdjust : f.restAdjust;
  const steer = input.protectFuel ? Math.max(0, input.steer) : input.steer;
  let target = maintenance * (1 + focusAdjust + steer);

  // Energy availability floor on training days: intake − exercise ≥ 30 kcal/kg FFM.
  let eaFloorApplied = false;
  if (isTraining) {
    const floor = trainKcal + 30 * ffm;
    if (target < floor) {
      target = floor;
      eaFloorApplied = true;
      notes.push("Held at the training fuel floor.");
    }
  }
  // Never below BMR on any day.
  target = Math.max(target, b.kcal * 1.1);

  const hours = workHours(sessions);
  const protein = f.proteinFfm * ffm;
  let carbsKg = Math.max(2.5, carbsPerKg(hours, kind) + f.carbShift);
  let carbs = carbsKg * body.weightKg;
  const fatFloor = 0.6 * body.weightKg;
  let fat = (target - protein * 4 - carbs * 4) / 9;

  if (fat < fatFloor) {
    // Not enough room: take carbohydrate down, but not below 80% of the band on a training day.
    const minCarbs = (isTraining ? 0.8 : 0.7) * carbsPerKg(hours, kind) * body.weightKg;
    fat = fatFloor;
    carbs = Math.max(minCarbs, (target - protein * 4 - fat * 9) / 4);
    carbsKg = carbs / body.weightKg;
    target = protein * 4 + carbs * 4 + fat * 9;
  } else if (fat > FAT_CAP_PER_KG * body.weightKg) {
    // Lots of room (a big training day): the excess goes to carbohydrate, not fat —
    // it's what the training runs on, and real meals rarely carry more fat than this.
    const extra = (fat - FAT_CAP_PER_KG * body.weightKg) * 9;
    fat = FAT_CAP_PER_KG * body.weightKg;
    carbs += extra / 4;
    carbsKg = carbs / body.weightKg;
  }

  const t: Macros = { kcal: Math.round(target), protein: Math.round(protein), carbs: Math.round(carbs), fat: Math.round(fat) };
  return {
    energy: {
      bmr: Math.round(b.kcal),
      bmrMethod: b.method,
      neat: Math.round(neat),
      training: training.map((x) => ({ ...x, kcal: Math.round(x.kcal) })),
      maintenance: Math.round(maintenance),
      focusAdjust,
      steer,
      target: t.kcal,
      eaFloorApplied,
    },
    target: t,
    perKg: {
      protein: r1(t.protein / body.weightKg),
      carbs: r1(t.carbs / body.weightKg),
      fat: r1(t.fat / body.weightKg),
      proteinPerFfm: r1(t.protein / ffm),
    },
    ffm,
    notes,
  };
}

/* ------------------------------------------------------------------ */
/* Slots                                                               */
/* ------------------------------------------------------------------ */

function hm(at: string | null): number | null {
  if (!at) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(at);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function fmt(mins: number): string {
  const h = Math.floor(((mins % 1440) + 1440) % 1440 / 60);
  const m = ((mins % 60) + 60) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Which slots this day has, in eating order, with suggested times when sessions have times. */
export function slotsFor(sessions: Session[], available: Set<Slot>): { slot: Slot; at: string | null; after?: Session }[] {
  const out: { slot: Slot; at: string | null; order: number; after?: Session }[] = [
    { slot: "breakfast", at: null, order: 8 * 60 },
    { slot: "lunch", at: null, order: 13 * 60 },
    { slot: "dinner", at: null, order: 19 * 60 },
  ];
  for (const s of sessions) {
    const start = hm(s.at) ?? (s.type === "swim" ? (s.slot === "am" ? 6 * 60 : 17 * 60) : s.slot === "am" ? 9 * 60 + 30 : 16 * 60);
    const dur = s.minutes ?? (s.type === "swim" ? DEFAULT_SWIM.minutes : DEFAULT_GYM.minutes);
    if (s.type === "swim") {
      if (available.has("pre_swim")) out.push({ slot: "pre_swim", at: s.at ? fmt(start - 60) : null, order: start - 60 });
      if (available.has("post_swim")) out.push({ slot: "post_swim", at: s.at ? fmt(start + dur + 15) : null, order: start + dur + 15, after: s });
    } else if (available.has("post_gym")) {
      out.push({ slot: "post_gym", at: s.at ? fmt(start + dur + 15) : null, order: start + dur + 15, after: s });
    }
  }
  if (available.has("evening")) out.push({ slot: "evening", at: null, order: 22 * 60 });
  out.sort((a, b) => a.order - b.order);

  return out.map(({ slot, at, after }) => ({ slot, at, after }));
}

/** How the day's macros are shared out between slots. */
export function slotTargets(day: Macros, weightKg: number, slots: { slot: Slot }[]): Macros[] {
  const n = slots.length;
  const P = new Array(n).fill(0), C = new Array(n).fill(0), F = new Array(n).fill(0);
  let pLeft = day.protein, cLeft = day.carbs, fLeft = day.fat;
  const mains: number[] = [];

  slots.forEach((s, i) => {
    switch (s.slot) {
      case "pre_swim":
        C[i] = Math.min(0.6 * weightKg, cLeft * 0.15);
        P[i] = Math.min(10, pLeft * 0.05);
        F[i] = Math.min(5, fLeft * 0.05);
        break;
      case "post_swim":
        C[i] = Math.min(1.0 * weightKg, cLeft * 0.25);
        P[i] = 0.3 * weightKg;
        F[i] = Math.min(12, fLeft * 0.1);
        break;
      case "post_gym":
        C[i] = Math.min(0.5 * weightKg, cLeft * 0.12);
        P[i] = 0.3 * weightKg;
        F[i] = Math.min(10, fLeft * 0.08);
        break;
      case "evening":
        P[i] = 0.4 * weightKg;
        C[i] = Math.min(25, cLeft * 0.05);
        F[i] = Math.min(10, fLeft * 0.08);
        break;
      case "snack":
        P[i] = 0.2 * weightKg;
        C[i] = cLeft * 0.08;
        F[i] = fLeft * 0.08;
        break;
      default:
        mains.push(i);
    }
  });
  const sp = P.reduce((a, b) => a + b, 0), sc = C.reduce((a, b) => a + b, 0), sf = F.reduce((a, b) => a + b, 0);
  pLeft -= sp;
  cLeft -= sc;
  fLeft -= sf;

  // Mains: protein evenly; carbs lean towards the main meal that follows training.
  const weights = mains.map((i) => {
    const prev = slots[i - 1]?.slot;
    return prev === "post_swim" || prev === "post_gym" || prev === "pre_swim" ? 1.15 : 1;
  });
  const wsum = weights.reduce((a, b) => a + b, 0) || 1;
  mains.forEach((i, k) => {
    P[i] = Math.max(0, pLeft) / Math.max(1, mains.length);
    C[i] = (Math.max(0, cLeft) * weights[k]) / wsum;
    F[i] = Math.max(0, fLeft) / Math.max(1, mains.length);
  });

  return slots.map((_, i) => ({ protein: P[i], carbs: C[i], fat: F[i], kcal: P[i] * 4 + C[i] * 4 + F[i] * 9 }));
}

/* ------------------------------------------------------------------ */
/* Portion bounds                                                      */
/* ------------------------------------------------------------------ */

/** [min, typical, max] grams by food class when nothing more specific is set. */
const CLASS_PORTION: Record<string, [number, number, number]> = {
  lean_protein: [80, 160, 320],
  fatty_protein: [40, 90, 200],
  oily_fish: [80, 130, 240],
  egg: [50, 120, 240],
  dairy_high_protein: [100, 250, 550],
  dairy_fatty: [15, 40, 100],
  milk: [100, 250, 500],
  grain_dry: [40, 90, 220],
  grain_cooked: [100, 220, 480],
  bread: [30, 80, 200],
  starchy_veg: [100, 250, 550],
  veg: [40, 90, 250],
  fruit: [80, 120, 300],
  legume: [60, 150, 320],
  nut_seed: [8, 20, 45],
  fat_oil: [3, 8, 20],
  sauce: [8, 20, 50],
  supplement: [15, 30, 60],
  sweet: [5, 25, 70],
  drink: [100, 250, 600],
  other: [20, 100, 300],
};

export type Bound = { min: number; max: number; typical: number; step: number; unit: number | null; unitName: string | null; stiff: number };

/** How strongly a food wants to stay near a normal portion. Veg, milk and sauces shouldn't balloon to fill macros. */
const STIFF: Record<string, number> = { veg: 0.6, milk: 0.35, drink: 0.35, sauce: 0.25, fat_oil: 0.25, fruit: 0.15, supplement: 0.15, dairy_high_protein: 0.08 };

export function boundFor(f: Food, it?: RecipeItem): Bound {
  const prof = profileFor(f.name, f);
  let cls = f.food_class || prof.cls;
  if (cls === "grain") cls = f.kcal_100 > 250 ? "grain_dry" : "grain_cooked";
  const [cmin, ctyp, cmax] = CLASS_PORTION[cls] ?? CLASS_PORTION.other;
  let unit = f.unit_grams ?? prof.unitGrams ?? null;
  let unitName = f.unit_name ?? prof.unitName ?? null;
  // A range narrower than one tin or scoop only makes sense weighed out.
  if (unit && it?.min != null && it?.max != null && it.max > it.min && it.max - it.min < unit) unit = unitName = null;
  if (it?.fixed != null && it.fixed > 0) {
    return { min: it.fixed, max: it.fixed, typical: it.fixed, step: 1, unit: null, unitName: null, stiff: 0 };
  }
  let min = it?.min ?? f.min_grams ?? cmin;
  let max = it?.max ?? f.max_grams ?? cmax;
  if (max < min) max = min;
  if (unit) {
    min = Math.max(unit, Math.round(min / unit) * unit);
    max = Math.max(min, Math.round(max / unit) * unit);
  }
  const typical = clamp(it?.min != null && it?.max != null ? (min + max) / 2 : ctyp, min, max);
  const step = unit ?? (f.kcal_100 >= 600 ? 1 : f.kcal_100 >= 250 ? 5 : 5);
  return { min, max, typical, step, unit, unitName, stiff: STIFF[cls] ?? 0.04 };
}

/* ------------------------------------------------------------------ */
/* Solver                                                              */
/* ------------------------------------------------------------------ */

type Var = { soft?: boolean; slot: number; food: Food; b: Bound };

/**
 * Bounded least squares by coordinate descent.
 *
 * Minimises, over grams g:
 *   Σ_slots Σ_macro  w_m · ((slot macro − slot target) / scale_m)²
 * + D · Σ_macro w_m · ((day macro − day target) / scale_m)²
 * + R · Σ_items ((g − typical) / typical)²
 * + how far foods eaten together are out of proportion (lib/pairs.ts)
 * Every term is quadratic in each g on its own, so each coordinate step is an
 * exact minimum clipped to the bounds. Twenty foods, a few hundred sweeps,
 * well under a millisecond.
 */
function solve(vars: Var[], slotT: Macros[], dayT: Macros, fixedSlot: Macros[], dayFixed: Macros): number[] {
  const keys: (keyof Macros)[] = ["protein", "carbs", "fat", "kcal"];
  const scale: Macros = { protein: 10, carbs: 25, fat: 8, kcal: 120 };
  const w: Macros = { protein: 1.4, carbs: 1, fat: 1, kcal: 0.6 };
  const D = 3;
  const R = 0.04;

  const g = vars.map((v) => v.b.typical);
  const pairs = pairsIn(vars, vars.some((v) => v.soft));
  const paired = new Set(pairs.flatMap((p) => [p.a, p.b]));
  const per = vars.map((v) => ({
    protein: v.food.protein_100 / 100,
    carbs: v.food.carbs_100 / 100,
    fat: v.food.fat_100 / 100,
    kcal: v.food.kcal_100 / 100,
  }));

  const slotSum = slotT.map((_, s) => ({ ...fixedSlot[s] }));
  const daySum = { ...dayFixed };
  vars.forEach((v, i) => {
    for (const k of keys) {
      slotSum[v.slot][k] += per[i][k] * g[i];
      daySum[k] += per[i][k] * g[i];
    }
  });

  for (let sweep = 0; sweep < 400; sweep++) {
    let moved = 0;
    for (let i = 0; i < vars.length; i++) {
      const v = vars[i];
      if (v.b.min === v.b.max) continue;
      const s = v.slot;
      let A = 0, B = 0;
      for (const k of keys) {
        const c = per[i][k];
        if (!c) continue;
        const ws = w[k] / (scale[k] * scale[k]);
        const restSlot = slotSum[s][k] - c * g[i] - slotT[s][k];
        const restDay = daySum[k] - c * g[i] - dayT[k];
        A += ws * c * c + D * ws * c * c;
        B += ws * c * restSlot + D * ws * c * restDay;
      }
      const t = v.b.typical;
      const r = v.b.stiff || R;
      A += r / (t * t);
      B += (r * -t) / (t * t);
      let next = clamp(-B / A, v.b.min, v.b.max);
      const was = g[i];
      if (paired.has(i)) {
        // Still convex, just not one parabola: find where the slope crosses zero.
        let lo = v.b.min, hi = v.b.max;
        for (let n = 0; n < 24; n++) {
          g[i] = (lo + hi) / 2;
          if (A * g[i] + B + pairSlope(pairs, g, i) > 0) hi = g[i];
          else lo = g[i];
        }
        next = (lo + hi) / 2;
        g[i] = was;
      }
      const d = next - was;
      if (Math.abs(d) > 1e-6) {
        for (const k of keys) {
          slotSum[s][k] += per[i][k] * d;
          daySum[k] += per[i][k] * d;
        }
        g[i] = next;
        moved += Math.abs(d);
      }
    }
    if (moved < 0.01) break;
  }
  return g;
}

/** Round to something you can weigh, then nudge the most flexible carb and protein foods to repair the day. */
function roundAndRepair(vars: Var[], g: number[], dayT: Macros, dayFixed: Macros): { grams: number[]; err: number } {
  const pairs = pairsIn(vars, vars.some((v) => v.soft));
  const out = g.map((x, i) => {
    const b = vars[i].b;
    const step = b.unit ?? b.step;
    return clamp(Math.round(x / step) * step, b.min, b.max);
  });
  const totals = () => {
    const t = { ...dayFixed };
    vars.forEach((v, i) => (t.kcal += macrosOf(v.food, out[i]).kcal, t.protein += macrosOf(v.food, out[i]).protein, t.carbs += macrosOf(v.food, out[i]).carbs, t.fat += macrosOf(v.food, out[i]).fat));
    return t;
  };
  // Greedy: up to 40 single-step moves that reduce the weighted error.
  const err = (t: Macros) =>
    pairCost(pairs, out) + 1.4 * ((t.protein - dayT.protein) / 8) ** 2 + ((t.carbs - dayT.carbs) / 15) ** 2 + ((t.fat - dayT.fat) / 6) ** 2 + 0.6 * ((t.kcal - dayT.kcal) / 80) ** 2;
  for (let it = 0; it < 40; it++) {
    const base = err(totals());
    let best = -1, bestDir = 0, bestErr = base;
    for (let i = 0; i < vars.length; i++) {
      const b = vars[i].b;
      if (b.min === b.max) continue;
      const step = b.unit ?? b.step;
      for (const dir of [-1, 1]) {
        const nv = out[i] + dir * step;
        if (nv < b.min - 1e-9 || nv > b.max + 1e-9) continue;
        out[i] = nv;
        const e = err(totals());
        out[i] -= dir * step;
        if (e < bestErr - 1e-9) {
          bestErr = e;
          best = i;
          bestDir = dir;
        }
      }
    }
    if (best < 0) break;
    const b = vars[best].b;
    out[best] += bestDir * (b.unit ?? b.step);
  }
  return { grams: out, err: err(totals()) };
}

/**
 * Solve, then round. Something that only comes in big steps (a tin) is tried at
 * each size with everything else re-solved around it, rather than rounded last
 * and leaving the rest of the meal sized for a portion that isn't there.
 */
function fit(vars: Var[], slotT: Macros[], dayT: Macros, fixedSlot: Macros[], dayFixed: Macros): number[] {
  let tries: Var[][] = [vars];
  vars.forEach((v, i) => {
    const { min, max, unit } = v.b;
    if (!unit || max <= min || (max - min) / unit > 3 || tries.length > 8) return;
    const sizes: number[] = [];
    for (let x = min; x <= max + 1e-9; x += unit) sizes.push(x);
    tries = tries.flatMap((t) => sizes.map((x) => t.map((w, k) => (k === i ? { ...w, b: { ...w.b, min: x, max: x, typical: x } } : w))));
  });
  return tries
    .map((t) => roundAndRepair(t, solve(t, slotT, dayT, fixedSlot, dayFixed), dayT, dayFixed))
    .reduce((a, b) => (b.err < a.err ? b : a)).grams;
}

/* ------------------------------------------------------------------ */
/* Recipe choice                                                       */
/* ------------------------------------------------------------------ */

function fitError(r: Recipe, foods: Map<number, Food>, t: Macros): number {
  // How well can this recipe alone reach this slot's target? Solve it on its own.
  const vars: Var[] = r.items.flatMap((it) => {
    const f = foods.get(it.foodId);
    return f ? [{ slot: 0, food: f, b: boundFor(f, it) }] : [];
  });
  if (!vars.length) return Infinity;
  const g = solve(vars, [t], t, [{ ...ZERO }], { ...ZERO });
  const m = sum(vars.map((v, i) => macrosOf(v.food, g[i])));
  return 1.4 * ((m.protein - t.protein) / 10) ** 2 + ((m.carbs - t.carbs) / 25) ** 2 + ((m.fat - t.fat) / 8) ** 2;
}

/* ------------------------------------------------------------------ */
/* The whole day                                                       */
/* ------------------------------------------------------------------ */

/** Which slot of today's layout a supplement goes with (index), or -1 to skip it today. */
export function placeSupp(sp: SuppIn, layout: { slot: Slot }[], training: boolean): number {
  if (sp.trainingOnly && !training) return -1;
  const at = (s: Slot) => layout.findIndex((l) => l.slot === s);
  if (sp.slot) {
    const i = at(sp.slot);
    if (i >= 0) return i;
  }
  const order: Record<SuppIn["timing"], Slot[]> = {
    anytime: ["breakfast", "lunch", "dinner"],
    with_food: ["breakfast", "lunch", "dinner"],
    pre_session: ["pre_swim", "lunch", "breakfast"],
    post_session: ["post_swim", "post_gym", "dinner"],
    evening: ["evening", "dinner"],
  };
  for (const s of order[sp.timing]) {
    const i = at(s);
    if (i >= 0) return i;
  }
  return layout.length ? 0 : -1;
}

/**
 * The day, with ticked meals held at what was eaten.
 *
 * A meal is only pinned down once the plan would otherwise have moved it, one
 * meal at a time in eating order. So ticking something off never nudges the
 * meals still to come; only a real change to the day does.
 */
export function planDay(input: DayInput): DayPlan {
  const had = input.eaten ?? {};
  const held: Record<string, Eaten> = {};
  const rank = (k: string) => ALL_SLOTS.indexOf(k.split("#")[0] as Slot) + (k.includes("#") ? 0.5 : 0);
  const left = Object.keys(had).sort((a, b) => rank(a) - rank(b));
  for (;;) {
    const p = layDay({ ...input, eaten: held });
    const as = (items: { foodId: number; grams: number }[]) => items.map((i) => `${i.foodId}:${i.grams}`).join();
    const moved = left.findIndex((k) => {
      const s = p.slots.find((x) => x.key === k);
      return !s || (!s.treat && as(s.items) !== as(had[k].items));
    });
    if (moved < 0) return { ...p, slots: p.slots.map((s) => ({ ...s, eaten: s.key in had && !had[s.key].held })) };
    const [k] = left.splice(moved, 1);
    held[k] = had[k];
  }
}

function layDay(input: DayInput): DayPlan {
  const t = dayTargets(input);
  const foods = new Map(input.foods.map((f) => [f.id, f]));
  const bySlot = new Map<Slot, Recipe[]>();
  for (const r of input.recipes) for (const s of r.slots) bySlot.set(s, [...(bySlot.get(s) ?? []), r]);

  const available = new Set<Slot>([...bySlot.keys()]);
  const base: { slot: Slot; at: string | null }[] = slotsFor(input.sessions, available);
  const keyed = (l: typeof base) => l.map((x, i) => {
    const nth = l.slice(0, i).filter((y) => y.slot === x.slot).length;
    return nth ? `${x.slot}#${nth}` : x.slot;
  });
  // A meal you've had stays on the day even if the day no longer calls for it.
  const eaten = input.eaten ?? {};
  for (const k of Object.keys(eaten)) if (!keyed(base).includes(k)) base.push({ slot: k.split("#")[0] as Slot, at: null });
  const layout = base;
  const keys = keyed(layout);
  const notes = [...t.notes];

  // A treat replaces a slot's meal (or sits on top as an extra).
  const treat = input.treat ?? null;
  const slotT = slotTargets(t.target, input.body.weightKg, layout);

  const chosen: (Recipe | null)[] = layout.map((l, i) => {
    if (treat && treat.slot === l.slot) return null;
    const had = eaten[keys[i]];
    if (had?.items.length) return { id: had.recipeId ?? 0, name: had.name ?? "", slots: [l.slot], favourite: false, items: had.items.map((x) => ({ foodId: x.foodId })) };
    const pinnedId = input.choices[l.slot];
    const cands = bySlot.get(l.slot) ?? [];
    if (pinnedId != null) {
      const pinned = input.recipes.find((r) => r.id === pinnedId);
      if (pinned) return pinned;
    }
    if (!cands.length) return null;
    if (cands.length === 1) return cands[0];
    // Score each candidate; favourites get a head start; the seed rotates near-ties.
    const scored = cands.map((r, k) => ({
      r,
      e: fitError(r, foods, slotT[i]) * (r.favourite ? 0.7 : 1) + (((input.seed ?? 0) + k) % cands.length) * 0.02,
    }));
    scored.sort((a, b) => a.e - b.e);
    return scored[0].r;
  });

  // Fixed contributions: the treat.
  const fixedSlot = layout.map((l) =>
    treat && treat.slot === l.slot ? { kcal: treat.kcal, protein: treat.protein, carbs: treat.carbs, fat: treat.fat } : { ...ZERO }
  );
  let dayFixed: Macros = treat ? { kcal: treat.kcal, protein: treat.protein, carbs: treat.carbs, fat: treat.fat } : { ...ZERO };
  if (treat && treat.slot === "extra") notes.push(`${treat.label} included.`);

  const suppAt = new Map<number, number>();
  for (const sp of input.supplements ?? []) {
    const i = placeSupp(sp, layout, input.sessions.length > 0);
    if (i < 0) continue;
    suppAt.set(sp.id, i);
    const m = { kcal: sp.kcal, protein: sp.protein, carbs: sp.carbs, fat: sp.fat };
    fixedSlot[i] = add(fixedSlot[i], m);
    dayFixed.kcal += m.kcal;
    dayFixed.protein += m.protein;
    dayFixed.carbs += m.carbs;
    dayFixed.fat += m.fat;
  }

  const vars: Var[] = [];
  chosen.forEach((r, s) => {
    if (!r) return;
    const had = eaten[keys[s]]?.items;
    for (const [k, it] of r.items.entries()) {
      const f = foods.get(it.foodId);
      if (!f) continue;
      const b = boundFor(f, it);
      const g = had?.length ? had[k].grams : null;
      vars.push({ slot: s, food: f, soft: input.softPairs, b: g == null ? b : { ...b, min: g, max: g, typical: Math.max(1, g) } });
    }
  });

  const grams = fit(vars, slotT, t.target, fixedSlot, dayFixed);

  const slots: PlannedSlot[] = layout.map((l, s) => {
    const r = chosen[s];
    const items: PlannedItem[] = [];
    vars.forEach((v, i) => {
      if (v.slot !== s) return;
      const gr = grams[i];
      items.push({
        foodId: v.food.id,
        name: v.food.name,
        grams: Math.round(gr),
        // Only when it's a whole number of them: 150 g of tuna isn't "1 tin".
        units: v.b.unit && Math.abs(gr / v.b.unit - Math.round(gr / v.b.unit)) < 0.05 ? Math.round(gr / v.b.unit) : null,
        unitName: v.b.unitName,
        macros: round(macrosOf(v.food, gr)),
      });
    });
    const isTreat = !!treat && treat.slot === l.slot;
    const supps = (input.supplements ?? []).filter((sp) => suppAt.get(sp.id) === s);
    const suppM = sum(supps.map((sp) => ({ kcal: sp.kcal, protein: sp.protein, carbs: sp.carbs, fat: sp.fat })));
    const m = isTreat ? round(fixedSlot[s]) : round(add(sum(items.map((x) => x.macros)), suppM));
    return {
      slot: l.slot,
      key: keys[s],
      eaten: keys[s] in eaten,
      label: SLOT_LABEL[l.slot],
      at: l.at,
      recipeId: r?.id || null,
      recipeName: isTreat ? treat!.label : r?.name || null,
      pinned: input.choices[l.slot] != null,
      items,
      macros: m,
      target: round(slotT[s]),
      why: whyFor(l.slot, input.body.weightKg),
      treat: isTreat ? treat! : undefined,
      supps: supps.map((sp) => ({ id: sp.id, name: sp.name, dose: sp.dose, unit: sp.unit })),
    };
  });

  const totals = round(add(sum(slots.map((s) => s.macros)), treat && treat.slot === "extra" ? dayFixed : ZERO));
  const missing = layout.filter((_, i) => !chosen[i] && !(treat && treat.slot === layout[i].slot)).map((l) => SLOT_LABEL[l.slot]);
  if (missing.length) notes.push(`No meal set for ${missing.join(", ")}.`);
  const gap = totals.kcal - t.target.kcal;
  if (Math.abs(gap) > 150 && vars.length) notes.push(gap < 0 ? `${-gap} kcal short — add a snack meal.` : `${gap} kcal over.`);

  return { kind: input.kind, focus: input.protectFuel && input.focus !== "perform" ? "perform" : input.focus, energy: t.energy, target: t.target, perKg: t.perKg, slots, totals, notes, ffm: r1(t.ffm) };
}

function whyFor(slot: Slot, kg: number): string {
  switch (slot) {
    case "pre_swim":
      return "Easy carbohydrate 45–75 min before — topped-up, not full.";
    case "post_swim":
      return `Recovery: ~${Math.round(kg * 0.3)} g protein and fast carbs within the hour.`;
    case "post_gym":
      return `~${Math.round(kg * 0.3)} g protein to start rebuilding.`;
    case "evening":
      return "Slow protein before bed for overnight repair.";
    default:
      return "";
  }
}
