/**
 * His gym programme and how it is periodised around the swim season.
 *
 * THE PROGRAMME: three sessions that rotate S1 → S2 → S3 → S1 …
 * Sessions are NOT tied to weekdays: he presses "Start workout" on whatever day
 * he trains and `nextSession` says which one is due (the one after the most
 * recent completed session; S1 if none; a manual choice always wins).
 *   S1 Full Body Strength, S2 Full Body Power, S3 Upper Body Power (with three S-tagged lifts).
 *
 * THE RULES, AS THE ATHLETE STATED THEM
 *  - S1 is a STRENGTH day: 3 working sets. The rep target follows a block that
 *    steps 8 → 5 → 3 as the season heads into a meet.
 *    Default: counting back from the start of the gym taper before the next
 *    taper meet, the 3 whole weeks before the taper week are 3 reps, the 3
 *    before those 5 reps, everything earlier 8 reps (no taper meet ahead: 8).
 *  - S2 and S3 are POWER days: 3 sets of everything on a rolling 3-week wave of
 *    3 → 4 → 5 reps, then back to 3 with either the weight up or the bar
 *    moved faster. The S-tagged lifts in S3 (bench, seal row, overhead press)
 *    follow the S3 power wave for reps.
 *  - Core has its own reps (index 0/1/2 of coreReps). On S1 the index follows the
 *    strength block (8→0, 5→1, 3→2); on S2/S3 it follows the wave (3→0, 4→1, 5→2).
 *  - Taper (taper meets only, full send included). Counted in days to the
 *    first meet day, because gym days float:
 *    12 → 6 days out: every exercise 2 sets × 3 reps at 80% of recent working
 *    weight; core = 2 sets at index-0 reps. That is one rotation (Mon/Wed/Fri
 *    or Sun/Tue/Thu before a Thursday meet), so the last session is 6–7 days out.
 *    5 days out up to the meet, and on meet days → no gym at all.
 *    13+ days out is a normal build week (ideally the ×5 power week).
 *  - Weeks are explicit: WeekOverride sets a week's reps (e.g. a double 3 week:
 *    3,3,4,5) or switches it off. The wave continues forward from an overridden
 *    week and the cycle counter goes up when a 5 week is followed by a 3 week.
 *    Taper/off windows always beat overrides (GymWeek.source tells the UI).
 *
 * All of that is where it STARTS. His coach's plan comes in blocks and changes, so:
 *  - the sessions, exercises and gym taper can be edited (ctx.plan, ctx.taper);
 *  - a week written by hand (WeekOverride.plan, see lib/gymweek.ts) beats the wave,
 *    the strength block AND the taper windows. Only race days and full send beat it.
 *
 * Week-based vs date-based: reps are decided by the week the workout falls in
 * (Monday weekStart). Taper/off is decided by the actual DATE, so a workout on
 * 8 days out is a taper session and the next day (7 out) is off, even in the
 * same week. GymWeek.mode is a summary for the calendar: "taper" if any day of
 * the week is in the taper window, "off" only if every day is in the no-gym
 * window. Use `gymDay` for the real decision.
 */
import { addDays, daysBetween, weekStart } from "@/lib/dates";
import { taperEligible, taperWeekOn, type Meet } from "@/lib/season";
import { restFor, type RestWindow } from "@/lib/rest";

import { carryLoad, taperFrom, trackOn, written, writtenModes, type GymPlan, type GymTaper, type PlanExercise, type PlanSession } from "@/lib/gymcustom";
import { isLight, totalSets, type Part, type Track, type WeekPlan } from "@/lib/gymweek";

/** S1, S2, S3, and any he adds. */
export type SessionId = string;
export type ExerciseKind = "strength" | "power" | "plyo" | "core";
export type Exercise = {
  id: string;
  session: SessionId;
  name: string;
  kind: ExerciseKind;
  order: number;
  perSide?: boolean;
  holdSec?: [number, number] | null;
  coreReps?: [number, number, number];
  /** false for jumps, press-ups and core unless the user adds weight */
  loaded: boolean;
};

// ---- constants ---------------------------------------------------------
export const BUILD_SETS = 3;
export const TAPER_SETS = 2;
export const TAPER_REPS = 3;
export const TAPER_LOAD_PCT = 80;
export const GYM_TAPER_FROM = 12; // days out
export const GYM_TAPER_TO = 6;
export const GYM_OFF_FROM = 5; // 5 days out .. meet days: no gym
export const STRENGTH_BLOCK_WEEKS = 3;
export const ROTATION: SessionId[] = ["S1", "S2", "S3"];

const ex = (
  id: string, session: SessionId, name: string, kind: ExerciseKind, order: number,
  o: Partial<Pick<Exercise, "perSide" | "holdSec" | "coreReps">> & { loaded?: boolean } = {},
): Exercise => ({
  id, session, name, kind, order,
  perSide: o.perSide ?? false,
  holdSec: o.holdSec ?? null,
  ...(o.coreReps ? { coreReps: o.coreReps } : {}),
  loaded: o.loaded ?? (kind === "strength" || kind === "power"),
});

/**
 * Judgement calls: jumps and the power press-up are kind "plyo" (bodyweight, rest like plyometrics);
 * pull-ups and dips count as loaded (he can add a belt); core is unloaded.
 */
export const SEED_PROGRAMME: Exercise[] = [
  ex("s1-tbdl", "S1", "TBDL (trap-bar deadlift)", "strength", 1),
  ex("s1-rdl", "S1", "RDL", "strength", 2),
  ex("s1-machine-row", "S1", "Machine Row", "strength", 3),
  ex("s1-pullup-underhand", "S1", "Pull-up Underhand", "strength", 4),
  ex("s1-dips", "S1", "Dips", "strength", 5),
  ex("s1-dead-bugs", "S1", "Dead-bugs", "core", 6, { perSide: true, coreReps: [10, 8, 6] }),
  ex("s1-pallof-press", "S1", "Pallof Press", "core", 7, { perSide: true, coreReps: [10, 8, 6], holdSec: [2, 3] }),
  ex("s2-vertical-jump", "S2", "Vertical Jump", "plyo", 1),
  ex("s2-horizontal-jump", "S2", "Horizontal Jump", "plyo", 2),
  ex("s2-power-pullup", "S2", "Power Pull Up", "power", 3),
  ex("s2-power-pressup", "S2", "Power Press Up", "plyo", 4),
  ex("s2-hang-power-clean", "S2", "Hang Power Clean", "power", 5),
  ex("s2-woodchops", "S2", "Woodchops", "core", 6, { perSide: true, coreReps: [3, 4, 5] }),
  ex("s2-decline-situp-twists", "S2", "Decline Sit-up Twists", "core", 7, { perSide: true, coreReps: [7, 8, 9] }),
  ex("s3-pullups", "S3", "Pull Ups", "power", 1),
  ex("s3-bench-press", "S3", "Bench Press", "strength", 2),
  ex("s3-seal-row", "S3", "Seal Row", "strength", 3),
  ex("s3-overhead-press", "S3", "Overhead Press", "strength", 4),
  ex("s3-hanging-leg-raise", "S3", "Hanging Leg Raise", "core", 5, { coreReps: [6, 8, 10] }),
  ex("s3-standing-pallof-press", "S3", "Standing Pallof Press", "core", 6, { perSide: true, coreReps: [8, 10, 12] }),
];

const LOWER_LIFTS = new Set(["s1-tbdl", "s1-rdl"]);
/** The programme in the shape the plan editor uses: what he starts from. Null reps = they move with the week. */
export const OWNER_PLAN: GymPlan = {
  sessions: ([["S1", "Full Body Strength", "strength"], ["S2", "Full Body Power", "power"], ["S3", "Upper Body Power", "power"]] as const).map(([id, name, track]): PlanSession => ({
    id, name, track, cycle: { type: "same" },
    exercises: SEED_PROGRAMME.filter((e) => e.session === id).sort((a, b) => a.order - b.order).map((e): PlanExercise => ({
      id: e.id, name: e.name, kind: e.kind, sets: BUILD_SETS, reps: null, perSide: !!e.perSide, bodyweight: !e.loaded, startKg: null,
      stepKg: LOWER_LIFTS.has(e.id) ? 5 : 2.5, ...(e.coreReps ? { coreReps: e.coreReps } : {}), ...(e.holdSec ? { holdSec: e.holdSec } : {}),
    })),
  })),
};
export const OWNER_TAPER: GymTaper = { on: true, from: GYM_TAPER_FROM, stop: GYM_OFF_FROM, sets: TAPER_SETS, reps: TAPER_REPS, pct: TAPER_LOAD_PCT };

// ---- rotation ----------------------------------------------------------

/** The session after the most recent completed one (S1 if none). `manual` always wins. */
export function nextSession(
  history: { day: string; session: SessionId; completed: boolean }[],
  manual?: SessionId | null,
  rotation: SessionId[] = ROTATION,
): SessionId {
  if (manual) return manual;
  let last: { day: string; session: SessionId } | null = null;
  for (const h of history) {
    if (h.completed && (!last || h.day >= last.day)) last = h; // ties: later in the array wins
  }
  if (!last) return rotation[0];
  return rotation[(rotation.indexOf(last.session) + 1) % rotation.length];
}

// ---- weeks -------------------------------------------------------------

export type StrengthReps = 8 | 5 | 3;
export type PowerReps = 3 | 4 | 5;
export type WeekOverride = { weekStart: string; strengthReps?: StrengthReps; powerReps?: PowerReps; off?: boolean; note?: string; plan?: WeekPlan | null };
export type GymMode = "build" | "taper" | "off";
export type GymWeek = {
  weekStart: string;
  mode: GymMode;
  strengthReps: StrengthReps;
  powerReps: PowerReps;
  sets: number;
  loadPct: number; // 100 or 80
  waveCycle: number; // completed 3-4-5 cycles since the anchor (negative before it)
  coreIdx: { S1: 0 | 1 | 2; S2: 0 | 1 | 2; S3: 0 | 1 | 2 };
  source: "default" | "override" | "taper";
  label: string;
  /** a different mode starting part-way through the week (e.g. taper from Saturday) */
  change: { day: string; mode: GymMode } | null;
  /** How the calendar says it, when S×/P× won't do. */
  lines?: string[];
};
export type GymCtx = {
  meets: Meet[];
  overrides: WeekOverride[];
  /** a Monday that was a "3" week of the power wave */
  waveAnchor: string;
  /** completed sessions, for choosing the default session in gymDay */
  history?: { day: string; session: SessionId; completed: boolean }[];
  /** His edited programme and taper. Unset = as built in. */
  plan?: GymPlan;
  taper?: GymTaper;
};
const taperOf = (ctx: Pick<GymCtx, "taper">) => ctx.taper ?? OWNER_TAPER;
const sessionsOf = (ctx: Pick<GymCtx, "plan">) => (ctx.plan ?? OWNER_PLAN).sessions;
const writtenCtx = (ctx: GymCtx) => ({ meets: ctx.meets, overrides: ctx.overrides, taper: taperOf(ctx) });

/** What the calendar says about one date, ignoring overrides. */
export function gymMode(day: string, meets: Meet[], taper: GymTaper = OWNER_TAPER): { mode: GymMode; daysOut: number | null; meet: Meet | null } {
  const racing = meets.find((m) => m.start <= day && day <= m.end);
  if (racing) return { mode: "off", daysOut: daysBetween(day, racing.start), meet: racing };
  let next: Meet | null = null;
  for (const m of meets) {
    if (m.start > day && taperEligible(m, day) && (!next || m.start < next.start)) next = m;
  }
  if (!next || !taper.on) return { mode: "build", daysOut: null, meet: null };
  const out = daysBetween(day, next.start);
  if (taper.weeks?.length) {
    const off = taperWeekOn(day, meets, taper)?.off;
    return { mode: off ? "off" : "build", daysOut: out, meet: off ? next : null };
  }
  if (out <= taper.stop) return { mode: "off", daysOut: out, meet: next };
  if (out <= taper.from) return { mode: "taper", daysOut: out, meet: next };
  return { mode: "build", daysOut: out, meet: null };
}

const NEXT_WAVE: Record<PowerReps, PowerReps> = { 3: 4, 4: 5, 5: 3 };
const PREV_WAVE: Record<PowerReps, PowerReps> = { 3: 5, 4: 3, 5: 4 };

function overrideMap(overrides: WeekOverride[]): Map<string, WeekOverride> {
  const map = new Map<string, WeekOverride>();
  for (const o of overrides) map.set(weekStart(o.weekStart), o); // last one wins
  return map;
}

/** Power reps and cycle count for a week, walking the wave from the anchor. */
function waveAt(ws: string, ctx: GymCtx, ov: Map<string, WeekOverride>): { reps: PowerReps; cycle: number } {
  const anchor = weekStart(ctx.waveAnchor);
  const n = daysBetween(anchor, ws) / 7;
  let reps: PowerReps = ov.get(anchor)?.powerReps ?? 3;
  let cycle = 0;
  if (n >= 0) {
    for (let i = 1; i <= n; i++) {
      const r: PowerReps = ov.get(addDays(anchor, 7 * i))?.powerReps ?? NEXT_WAVE[reps];
      if (reps === 5 && r === 3) cycle++;
      reps = r;
    }
  } else {
    for (let i = -1; i >= n; i--) {
      const r: PowerReps = ov.get(addDays(anchor, 7 * i))?.powerReps ?? PREV_WAVE[reps];
      if (r === 5 && reps === 3) cycle--;
      reps = r;
    }
  }
  return { reps, cycle };
}

/**
 * Default strength reps: count back from the taper week of the next taper meet.
 * A meet only counts if it is a taper meet as of the END of the week asked about,
 * so switching a B meet to full send never rewrites weeks that were already done.
 */
function defaultStrengthReps(ws: string, meets: Meet[], taper: GymTaper): StrengthReps {
  const wEnd = addDays(ws, 6);
  let next: Meet | null = null;
  for (const m of meets) {
    if (m.end >= ws && taperEligible(m, wEnd) && (!next || m.start < next.start)) next = m;
  }
  if (!next) return 8;
  const k = daysBetween(ws, weekStart(taperFrom(next.start, taper))) / 7; // whole weeks before the taper week
  if (k <= STRENGTH_BLOCK_WEEKS) return 3;
  if (k <= 2 * STRENGTH_BLOCK_WEEKS) return 5;
  return 8;
}

type Reps = { strengthReps: StrengthReps; powerReps: PowerReps; waveCycle: number; override: WeekOverride | null };

function planFor(ws: string, ctx: GymCtx): Reps {
  const ov = overrideMap(ctx.overrides);
  const o = ov.get(ws) ?? null;
  const wave = waveAt(ws, ctx, ov);
  return {
    strengthReps: o?.strengthReps ?? defaultStrengthReps(ws, ctx.meets, taperOf(ctx)),
    powerReps: wave.reps,
    waveCycle: wave.cycle,
    override: o,
  };
}

const strengthIdx = (r: StrengthReps): 0 | 1 | 2 => (r === 8 ? 0 : r === 5 ? 1 : 2);
const powerIdx = (r: PowerReps): 0 | 1 | 2 => (r === 3 ? 0 : r === 4 ? 1 : 2);

const taperText = (t: GymTaper) => (t.reps ? `${t.sets}×${t.reps} @ ${t.pct}%` : `${t.sets} sets @ ${t.pct}%`);

export function gymWeek(weekStartDay: string, ctx: GymCtx): GymWeek {
  const ws = weekStart(weekStartDay);
  const plan = planFor(ws, ctx);
  const t = taperOf(ctx);
  const wrote = writtenModes(ws, sessionsOf(ctx), writtenCtx(ctx));
  const modes = wrote.modes.map((m, i) => m ?? gymMode(addDays(ws, i), ctx.meets, t).mode);
  // The week is summarised by what most of its days are; a change part-way
  // through (taper starting on the Saturday, say) is reported as `change`.
  const count = (m: GymMode) => modes.filter((x) => x === m).length;
  const main: GymMode = (["off", "taper", "build"] as GymMode[]).reduce((a, b) => (count(b) > count(a) ? b : a), "off");
  const ci = modes.findIndex((m, i) => i > 0 && m !== modes[i - 1]);
  const change = ci > 0 ? { day: addDays(ws, ci), mode: modes[ci] } : null;
  const ov = plan.override;
  const note = ov?.note ? ` (${ov.note})` : "";
  const buildIdx = { S1: strengthIdx(plan.strengthReps), S2: powerIdx(plan.powerReps), S3: powerIdx(plan.powerReps) };
  const common = { weekStart: ws, waveCycle: plan.waveCycle, change };

  if (wrote.lines && main !== "off") {
    return { ...common, mode: main, strengthReps: plan.strengthReps, powerReps: plan.powerReps, sets: BUILD_SETS, loadPct: 100, coreIdx: buildIdx, source: "override", label: wrote.label, lines: wrote.lines };
  }
  if (main === "off") {
    return { ...common, mode: "off", strengthReps: plan.strengthReps, powerReps: plan.powerReps, sets: 0, loadPct: 100, coreIdx: buildIdx, source: "taper", label: `No gym — meet week${note}` };
  }
  if (main === "taper") {
    return { ...common, mode: "taper", strengthReps: 3, powerReps: 3, sets: t.sets, loadPct: t.pct, coreIdx: { S1: 0, S2: 0, S3: 0 }, source: "taper", label: `Taper — ${taperText(t)}${note}`, lines: [taperText(t)] };
  }
  if (ov?.off) {
    return { ...common, mode: "off", strengthReps: plan.strengthReps, powerReps: plan.powerReps, sets: 0, loadPct: 100, coreIdx: buildIdx, source: "override", label: `No gym — week off${note}` };
  }
  return {
    ...common, mode: "build", strengthReps: plan.strengthReps, powerReps: plan.powerReps,
    sets: BUILD_SETS, loadPct: 100, coreIdx: buildIdx,
    source: ov && (ov.strengthReps || ov.powerReps) ? "override" : "default",
    label: `Strength ×${plan.strengthReps} · Power ×${plan.powerReps}${note}`,
  };
}

export function gymSeason(from: string, to: string, ctx: GymCtx): GymWeek[] {
  const out: GymWeek[] = [];
  for (let ws = weekStart(from); ws <= to; ws = addDays(ws, 7)) out.push(gymWeek(ws, ctx));
  return out;
}

// ---- prescriptions -----------------------------------------------------

export type Prescription = {
  exerciseId: string;
  name: string;
  kind: ExerciseKind;
  sets: number;
  reps: number;
  perSide: boolean;
  holdSec: [number, number] | null;
  loadPct: number;
  rest: RestWindow;
  cue: string;
  /** A carry: the reps are metres. */
  metres?: boolean;
  /** This week's own sets, when it was written by hand. */
  parts?: Part[];
};

function cueFor(e: Pick<PlanExercise, "kind" | "holdSec" | "name">, reps: number, taper: boolean, pct: number): string {
  if (e.kind === "core") {
    if (e.holdSec) return `Hold ${e.holdSec[0]}–${e.holdSec[1]} s each rep`;
    if (e.name === "Woodchops") return "Explosive, full range — stop when speed drops";
    return "Controlled reps, no momentum";
  }
  if (taper) return `${pct}% — crisp and fast, leave reps in the tank`;
  if (e.kind === "plyo") return "Max intent, land soft — stop the set if height drops";
  if (e.kind === "power") return "Move it fast — stop the set if speed drops";
  if (reps <= 3) return "Heavy triples, full reset between reps";
  if (reps <= 5) return "Heavy but fast — leave a rep or two in the tank";
  return "Controlled tempo, stop 1–2 reps short of failure";
}

function prescribe(s: PlanSession, mode: GymMode, plan: { strengthReps: StrengthReps; powerReps: PowerReps; wave: PowerReps }, track: Track, parts: Part[] | null, t: GymTaper): Prescription[] {
  if (mode === "off") return [];
  const taper = mode === "taper";
  return s.exercises.map((e): Prescription => {
    // A pull-up is trained as strength when the session is a strength one.
    const kind = track === "strength" && e.kind === "power" ? "strength" : e.kind;
    const own = kind === "core" || e.reps != null;
    if (parts && !own) {
      const reps = parts[parts.length - 1].reps, easy = taper && !parts.some((p) => p.load === "rpe");
      return {
        exerciseId: e.id, name: e.name, kind, sets: totalSets(parts), reps, perSide: e.perSide, holdSec: e.holdSec ?? null, loadPct: 100,
        rest: restFor({ kind, reps, taper: easy }), cue: "", parts, ...(e.metres ? { metres: true } : {}),
      };
    }
    // Core that gets shorter as the week gets heavier goes with strength; core that builds goes with the power wave.
    const c = e.coreReps;
    // A distance goes up a step a week whatever the week's reps are.
    const idx = e.metres ? (taper ? 0 : powerIdx(plan.wave)) : taper && !parts ? 0 : c && c[0] > c[2] ? strengthIdx(plan.strengthReps) : powerIdx(plan.powerReps);
    const reps = e.reps ?? (kind === "core" ? c?.[idx] ?? 10 : taper ? t.reps ?? (track === "strength" ? plan.strengthReps : plan.powerReps) : track === "strength" ? plan.strengthReps : plan.powerReps);
    const loadPct = taper && !parts && !e.bodyweight && kind !== "core" ? t.pct : 100;
    return {
      exerciseId: e.id, name: e.name, kind,
      sets: !taper ? e.sets : Math.min(e.sets, parts ? totalSets(parts) : t.sets),
      reps, perSide: e.perSide, holdSec: e.holdSec ?? null, loadPct,
      rest: restFor({ kind, reps, loadPct, taper }),
      cue: e.metres ? "" : cueFor(e, reps, taper, t.pct),
      ...(e.metres ? { metres: true } : {}),
    };
  });
}

export type GymDay = { day: string; session: SessionId; name: string; track: Track; mode: GymMode; prescription: Prescription[]; week: GymWeek };

/**
 * Resolve a real workout date. The session defaults to the next one in the
 * rotation (from ctx.history). Taper/off comes from the date itself; reps come
 * from the week the date falls in. A week override with `off` switches the day
 * off unless the taper window already decided it.
 */
export function gymDay(day: string, ctx: GymCtx, session?: SessionId): GymDay {
  const all = sessionsOf(ctx);
  const id = session ?? nextSession(ctx.history ?? [], null, all.map((x) => x.id));
  const s = all.find((x) => x.id === id) ?? all[0];
  const track = trackOn(s, day);
  const ws = weekStart(day);
  const plan = planFor(ws, ctx);
  const parts = written(track, day, writtenCtx(ctx));
  let mode = parts ? (isLight(parts) ? "taper" : "build") : gymMode(day, ctx.meets, taperOf(ctx)).mode;
  if (plan.override?.off) mode = "off";
  return { day, session: s.id, name: s.name, track, mode, prescription: prescribe(s, mode, { ...plan, wave: waveAt(ws, ctx, new Map()).reps }, track, parts, taperOf(ctx)), week: gymWeek(ws, ctx) };
}

// ---- load suggestions --------------------------------------------------

export type LoadEntry = {
  day: string; weightKg: number; reps: number; sets: number;
  /** optional: logged during a taper session (ignored for build progression) */
  taper?: boolean;
  /** optional: the wave cycle of that week, if the logger stored it */
  waveCycle?: number;
};
export const LOAD_STEP = 2.5;
export const UPPER_INCREMENT = 2.5;
export const LOWER_INCREMENT = 5;
export const TAPER_LOOKBACK_DAYS = 21;

const roundStep = (kg: number) => Math.round(kg / LOAD_STEP) * LOAD_STEP;
const epleyFactor = (reps: number) => 1 + reps / 30;

/** `o` is the exercise as he has it now and the line its session follows; without it, as built in. */
export function suggestLoad(history: LoadEntry[], p: Prescription, week: GymWeek, o?: { e: PlanExercise; track: Track; pct: number }): { weightKg: number | null; why: string } {
  const e = SEED_PROGRAMME.find((x) => x.id === p.exerciseId);
  if (week.mode === "off") return { weightKg: null, why: "No gym this week" };
  if (!history.length) {
    if (o?.e.startKg) {
      const easy = week.mode === "taper";
      return { weightKg: easy ? roundStep((o.e.startKg * o.pct) / 100) : o.e.startKg, why: easy ? `${o.pct}% of your starting weight` : "Your starting weight" };
    }
    if (o ? o.e.bodyweight : e && !e.loaded) return { weightKg: null, why: "Bodyweight — add load only when the reps feel easy" };
    return { weightKg: null, why: "First time — pick a weight you could do 2 more reps with" };
  }
  const sorted = [...history].sort((a, b) => a.day.localeCompare(b.day));

  if (week.mode === "taper") {
    const ref = addDays(week.weekStart, 6);
    const recent = sorted.filter((h) => h.day <= ref && h.day >= addDays(ref, -TAPER_LOOKBACK_DAYS) && !h.taper);
    const pool = recent.length ? recent : [sorted[sorted.length - 1]];
    const top = Math.max(...pool.map((h) => h.weightKg));
    return { weightKg: roundStep((top * (o?.pct ?? TAPER_LOAD_PCT)) / 100), why: `Taper: ${o?.pct ?? TAPER_LOAD_PCT}% of your heaviest recent working weight (${top} kg)` };
  }

  if (p.metres) return carryLoad(sorted, p.reps, p.sets, o?.e.stepKg ?? UPPER_INCREMENT)!;

  let pool = sorted.filter((h) => !h.taper && h.day < week.weekStart);
  if (!pool.length) pool = sorted.filter((h) => !h.taper);
  if (!pool.length) pool = sorted;
  const last = pool[pool.length - 1];
  const same = [...pool].reverse().find((h) => h.reps === p.reps);
  const powerRule = o ? o.track === "power" && p.kind !== "core" : e ? e.session !== "S1" && e.kind !== "core" : p.kind === "power" || p.kind === "plyo";
  const inc = o ? o.e.stepKg : LOWER_LIFTS.has(p.exerciseId) ? LOWER_INCREMENT : UPPER_INCREMENT;

  if (same) {
    const done = same.sets >= p.sets;
    if (powerRule) {
      const increased = same.waveCycle !== undefined
        ? week.waveCycle > same.waveCycle
        : daysBetween(weekStart(same.day), week.weekStart) >= 21;
      if (increased && done) return { weightKg: roundStep(same.weightKg + (o?.e.stepKg ?? UPPER_INCREMENT)), why: `New wave cycle and you finished every set at ${p.reps} reps last time: +${o?.e.stepKg ?? UPPER_INCREMENT} kg` };
      if (increased) return { weightKg: same.weightKg, why: `Not every set was finished last cycle at ${p.reps} reps: repeat ${same.weightKg} kg` };
      return { weightKg: same.weightKg, why: `Same ${same.weightKg} kg as last time at ${p.reps} reps — same cycle, so move it faster` };
    }
    if (done) return { weightKg: roundStep(same.weightKg + inc), why: `All sets done at ${p.reps} reps last time: +${inc} kg` };
    return { weightKg: same.weightKg, why: `Not every set was finished at ${p.reps} reps last time: repeat ${same.weightKg} kg` };
  }

  if (powerRule) {
    return { weightKg: last.weightKg, why: `Wave moved to ${p.reps} reps: keep ${last.weightKg} kg and move it fast` };
  }
  // Strength block step: Epley e1RM from the last set, then back to the new rep target at RPE 8 (2 reps in hand).
  const e1rm = last.weightKg * epleyFactor(last.reps + 2);
  const w = roundStep(e1rm / epleyFactor(p.reps + 2));
  return { weightKg: w, why: `Rep target changed from ${last.reps} to ${p.reps}: estimated from your ${last.weightKg} kg × ${last.reps} (Epley, about RPE 8)` };
}

// ---- recovery between sessions -----------------------------------------

export const GYM_GAP_WARN_HOURS = 24;
export const HEAVY_BEFORE_SWIM_HOURS = 6;

/** Hours from the end of one session to the start of the next (ISO date-times). */
export function sessionGapHours(prevEnd: string, nextStart: string): number {
  return (Date.parse(nextStart) - Date.parse(prevEnd)) / 3_600_000;
}

/** S1 is the heavy strength day; S2 and S3 are power days. */
export function sessionKind(s: SessionId, plan: GymPlan = OWNER_PLAN, day = ""): "strength" | "power" {
  const x = plan.sessions.find((y) => y.id === s);
  return x ? trackOn(x, day || "9999-12-31") : "power";
}

/**
 * Short, explainable recovery flag. `prevKind` is what he just did; `nextKind`
 * is what is coming up (default another gym session). Returns null when fine.
 *  - gym → gym in under 24 h: flagged.
 *  - heavy strength → hard swim in under ~6 h: flagged.
 */
export function recoveryNote(
  gapHours: number,
  prevKind: "strength" | "power" | "swim",
  nextKind: "gym" | "hard-swim" | "easy-swim" = "gym",
): string | null {
  if (!(gapHours >= 0)) return null;
  if (nextKind === "gym" && prevKind !== "swim" && gapHours < GYM_GAP_WARN_HOURS) {
    return `Last gym ${Math.round(gapHours)} h ago — go lighter or wait.`;
  }
  if (nextKind === "hard-swim" && prevKind === "strength" && gapHours < HEAVY_BEFORE_SWIM_HOURS) {
    return `Heavy lift ${Math.round(gapHours)} h before a hard swim — keep the swim easy.`;
  }
  return null;
}
