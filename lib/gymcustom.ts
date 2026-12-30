/**
 * A gym plan you write yourself. Pure: no database, no clock.
 *
 * A plan is a list of sessions done in order, one after the other, on whatever
 * days you train. Each session has its own cycle:
 *   same   the same reps every week
 *   cycle  a set of weeks that repeats (3, 4, 5 reps, back to 3), each week with
 *          its reps and how much of your normal weight to use (a lighter week is 80%)
 *   build  steps that count back from the next meet you're tapering for (8, 5, 3)
 * An exercise follows its session's cycle unless it has reps of its own.
 *
 * Before a meet you taper for, the gym eases off and then stops. When, and by
 * how much, is yours to set, or it can be switched off.
 *
 * A week written by hand on the calendar (lib/gymweek.ts) beats both the cycle and
 * the easing off. Core keeps its own reps.
 *
 * The owner's plan is kept in the same shape, but lib/gymplan.ts works it out.
 */
import { addDays, daysBetween, weekStart } from "@/lib/dates";
import { taperEligible, taperWeekOn, type Meet } from "@/lib/season";
import { restFor, type RestWindow } from "@/lib/rest";
import type { ExerciseKind, GymMode, LoadEntry } from "@/lib/gymplan";
import { cleanTaperWeeks, isLight, partsShort, partsText, totalSets, type Part, type TaperWeek, type Track, type WeekPlan } from "@/lib/gymweek";

export type Step = { reps: number; pct: number };
export type Cycle = { type: "same" } | { type: "cycle"; anchor: string; weeks: Step[] } | { type: "build"; weeksEach: number; steps: Step[] };
export type PlanExercise = {
  id: string;
  name: string;
  kind: ExerciseKind;
  sets: number;
  /** Null = follow the session's cycle. */
  reps: number | null;
  perSide: boolean;
  bodyweight: boolean;
  startKg: number | null;
  /** How much goes on once every set is done. */
  stepKg: number;
  /** A tested one-rep max. Unset = worked out from recent sets. */
  oneRm?: number | null;
  /** The owner's core lifts: reps that move with the week. */
  coreReps?: [number, number, number];
  holdSec?: [number, number] | null;
  /** A carry: the reps are metres. */
  metres?: boolean;
};
export type PlanSession = {
  id: string; name: string; cycle: Cycle; exercises: PlanExercise[];
  /** Which line of a written week it follows. Unset = whichever most of it is. */
  track?: Track;
  /** The line applies from this day; before it, the other one did. */
  trackFrom?: string;
};
export type GymPlan = { sessions: PlanSession[] };

export type GymTaper = {
  on: boolean;
  /** Days before the meet that it starts easing off. */
  from: number;
  /** No gym from this many days before. 0 = right up to the meet. */
  stop: number;
  sets: number;
  /** Null = the reps you'd normally do. */
  reps: number | null;
  pct: number;
  /** Set up week by week instead. Then the days, sets and weight above aren't used. */
  weeks?: TaperWeek[] | null;
};
/** The day a taper starts, for a meet. */
export const taperFrom = (start: string, t: GymTaper) => (!t.on ? start : t.weeks?.length ? addDays(weekStart(start), -7 * (t.weeks.length - 1)) : addDays(start, -t.from));
export const DEFAULT_TAPER: GymTaper = { on: true, from: 12, stop: 5, sets: 2, reps: null, pct: 80 };

export type CustomCtx = {
  plan: GymPlan;
  taper: GymTaper;
  meets: Meet[];
  /** Weeks switched off or written by hand. */
  overrides: { weekStart: string; off?: boolean; plan?: WeekPlan | null }[];
  history?: { day: string; session: string; completed: boolean }[];
};

// ---- the calendar ------------------------------------------------------

function nextMeet(day: string, meets: Meet[]): Meet | null {
  let next: Meet | null = null;
  for (const m of meets) if (m.start > day && taperEligible(m, day) && (!next || m.start < next.start)) next = m;
  return next;
}

/** The line of the week a session follows on a day. */
export function trackOn(s: Pick<PlanSession, "track" | "trackFrom" | "exercises">, day: string): Track {
  const n = (k: ExerciseKind[]) => s.exercises.filter((e) => k.includes(e.kind)).length;
  const t = s.track ?? (n(["power", "plyo"]) > n(["strength"]) ? "power" : "strength");
  return s.trackFrom && day < s.trackFrom ? (t === "strength" ? "power" : "strength") : t;
}

const weekOff = (day: string, overrides: CustomCtx["overrides"]) => overrides.some((o) => o.off && weekStart(o.weekStart) === weekStart(day));

/**
 * What was written for a line of the week on this day: on the calendar first, then in
 * a taper set up week by week. Nothing if the week is off or
 * there's a meet on. A meet switched to full send late is the newer decision, so its
 * easing off wins over a week written before that.
 */
export function written(track: Track, day: string, c: Pick<CustomCtx, "meets" | "taper" | "overrides">): Part[] | null {
  const parts = c.overrides.find((o) => weekStart(o.weekStart) === weekStart(day))?.plan?.[track];
  const set = taperWeekOn(day, c.meets, c.taper);
  if (weekOff(day, c.overrides) || c.meets.some((m) => m.start <= day && day <= m.end)) return null;
  const next = c.taper.on ? nextMeet(day, c.meets) : null;
  const late = next && next.priority !== "A" && day >= taperFrom(next.start, c.taper);
  if (parts?.length && !late) return parts;
  return set && !set.off && set[track].length ? set[track] : null;
}

export function customMode(day: string, c: Pick<CustomCtx, "meets" | "taper" | "overrides">): GymMode {
  if (weekOff(day, c.overrides) || c.meets.some((m) => m.start <= day && day <= m.end)) return "off";
  const next = c.taper.on ? nextMeet(day, c.meets) : null;
  if (next && c.taper.weeks?.length) return taperWeekOn(day, c.meets, c.taper)?.off ? "off" : "build";
  if (next) {
    const out = daysBetween(day, next.start);
    if (out <= c.taper.stop) return "off";
    if (out <= c.taper.from) return "taper";
  }
  return "build";
}

/** Where a session's cycle is on a day. `round` counts finished cycles. */
export function stepOn(s: PlanSession, day: string, c: Pick<CustomCtx, "meets" | "taper">): { step: Step; index: number; of: number; round: number } | null {
  const ws = weekStart(day);
  if (s.cycle.type === "cycle") {
    const n = s.cycle.weeks.length;
    if (!n) return null;
    const w = daysBetween(weekStart(s.cycle.anchor), ws) / 7;
    const index = ((w % n) + n) % n;
    return { step: s.cycle.weeks[index], index, of: n, round: Math.floor(w / n) };
  }
  if (s.cycle.type === "build") {
    const n = s.cycle.steps.length;
    if (!n) return null;
    const meet = nextMeet(day, c.meets);
    let index = 0;
    if (meet) {
      const k = daysBetween(ws, weekStart(taperFrom(meet.start, c.taper))) / 7;
      index = Math.max(0, n - 1 - Math.floor(Math.max(0, k - 1) / s.cycle.weeksEach));
    }
    return { step: s.cycle.steps[index], index, of: n, round: 0 };
  }
  return null;
}

export function nextCustom(plan: GymPlan, history: { day: string; session: string; completed: boolean }[]): string {
  let last: { day: string; session: string } | null = null;
  for (const h of history) if (h.completed && (!last || h.day >= last.day)) last = h;
  const i = last ? plan.sessions.findIndex((s) => s.id === last!.session) : -1;
  return plan.sessions.length ? plan.sessions[(i + 1) % plan.sessions.length].id : "";
}

// ---- a day's session ---------------------------------------------------

export type CustomRx = {
  exerciseId: string; name: string; kind: ExerciseKind; sets: number; reps: number; perSide: boolean;
  holdSec: null; loadPct: number; rest: RestWindow; cue: string; metres?: boolean;
  /** This week's own sets, when it was written by hand. */
  parts?: Part[];
};
export type CustomDay = {
  day: string; session: string; name: string; mode: GymMode; prescription: CustomRx[];
  week: { label: string; loadPct: number; sets: number | null; reps: number | null };
};

const normalReps = (e: PlanExercise, step: Step | undefined) => e.reps ?? step?.reps ?? 8;

export function customDay(day: string, c: CustomCtx, pick?: string | null): CustomDay {
  const id = pick && c.plan.sessions.some((s) => s.id === pick) ? pick : nextCustom(c.plan, c.history ?? []);
  const s = c.plan.sessions.find((x) => x.id === id);
  const parts = s ? written(trackOn(s, day), day, c) : null;
  const mode = parts ? (isLight(parts) ? "taper" : "build") : customMode(day, c);
  if (!s) return { day, session: "", name: "", mode, prescription: [], week: { label: "", loadPct: 100, sets: null, reps: null } };
  const at = stepOn(s, day, c);
  const taper = mode === "taper";
  const prescription = mode === "off" ? [] : s.exercises.map((e): CustomRx => {
    const normal = normalReps(e, at?.step);
    if (parts) {
      // Everything but core, and anything given reps of its own inside a cycle, does the week as written.
      const own = e.kind === "core" || (e.reps != null && s.cycle.type !== "same");
      const reps = own ? normal : parts[parts.length - 1].reps;
      return {
        exerciseId: e.id, name: e.name, kind: e.kind, sets: !own ? totalSets(parts) : taper ? Math.min(e.sets, totalSets(parts)) : e.sets, reps, perSide: e.perSide,
        holdSec: null, loadPct: 100, rest: restFor({ kind: e.kind, reps, taper: taper && !parts.some((p) => p.load === "rpe") }), cue: "", ...(own ? {} : { parts }), ...(e.metres ? { metres: true } : {}),
      };
    }
    const reps = taper && e.kind !== "core" ? (c.taper.reps ?? normal) : normal;
    const loadPct = e.kind === "core" || e.bodyweight ? 100 : taper ? c.taper.pct : e.reps == null ? at?.step.pct ?? 100 : 100;
    return {
      exerciseId: e.id, name: e.name, kind: e.kind, sets: taper ? Math.min(e.sets, c.taper.sets) : e.sets, reps, perSide: e.perSide,
      holdSec: null, loadPct, rest: restFor({ kind: e.kind, reps, loadPct, taper }), cue: "", ...(e.metres ? { metres: true } : {}),
    };
  });
  return { day, session: s.id, name: s.name, mode, prescription, week: { label: parts ? partsText(parts) : labelFor(s, mode, at, c.taper), loadPct: taper ? c.taper.pct : at?.step.pct ?? 100, sets: taper ? c.taper.sets : null, reps: taper ? c.taper.reps : null } };
}

function labelFor(s: PlanSession, mode: GymMode, at: ReturnType<typeof stepOn>, t: GymTaper): string {
  if (mode === "off") return "No gym";
  if (mode === "taper") return `Taper · ${t.sets} sets at ${t.pct}%`;
  if (!at) return "";
  const pct = at.step.pct !== 100 ? ` at ${at.step.pct}%` : "";
  return s.cycle.type === "cycle" ? `Week ${at.index + 1} of ${at.of} · ${at.step.reps} reps${pct}` : `${at.step.reps} reps${pct}`;
}

/** Each day of a week written by hand (null where the usual rules apply), and how the calendar says it. */
export function writtenModes(ws: string, sessions: PlanSession[], c: Pick<CustomCtx, "meets" | "taper" | "overrides">): { modes: (GymMode | null)[]; lines: string[] | null; label: string } {
  const tracks = (["strength", "power"] as Track[]).filter((t) => sessions.some((s) => trackOn(s, ws) === t));
  const days = Array.from({ length: 7 }, (_, i) => tracks.flatMap((t) => { const p = written(t, addDays(ws, i), c); return p ? [{ t, p }] : []; }));
  const said = days.find((d) => d.length) ?? [];
  const name = { strength: "Strength", power: "Power" };
  return {
    modes: days.map((d) => (d.length ? (d.some((x) => isLight(x.p)) ? "taper" : "build") : null)),
    lines: said.length ? said.map((x) => `${name[x.t][0]} ${partsShort(x.p)}`) : null,
    label: said.map((x) => `${name[x.t]} ${partsText(x.p)}`).join(" · "),
  };
}

export type CustomWeek = { weekStart: string; mode: GymMode; label: string; lines: string[]; change: { day: string; mode: GymMode } | null };

/** One row of the season calendar. */
export function customWeek(day: string, c: CustomCtx): CustomWeek {
  const ws = weekStart(day);
  const wrote = writtenModes(ws, c.plan.sessions, c);
  const modes = wrote.modes.map((m, i) => m ?? customMode(addDays(ws, i), c));
  const count = (m: GymMode) => modes.filter((x) => x === m).length;
  const mode = (["off", "taper", "build"] as GymMode[]).reduce((a, b) => (count(b) > count(a) ? b : a), "off");
  const ci = modes.findIndex((m, i) => i > 0 && m !== modes[i - 1]);
  if (wrote.lines && mode !== "off") return { weekStart: ws, mode, label: wrote.label, lines: wrote.lines, change: ci > 0 ? { day: addDays(ws, ci), mode: modes[ci] } : null };
  const lines = mode === "build"
    ? c.plan.sessions.flatMap((s) => { const at = stepOn(s, ws, c); return at ? [`${s.name} ×${at.step.reps}${at.step.pct !== 100 ? ` ${at.step.pct}%` : ""}`] : []; })
    : mode === "taper" ? [`${c.taper.sets} sets ${c.taper.pct}%`] : ["No gym"];
  const label = mode === "taper" ? "Gym taper" : mode === "off" ? "No gym" : [...new Set(c.plan.sessions.flatMap((s) => { const at = stepOn(s, ws, c); return at && s.cycle.type === "cycle" ? [`Week ${at.index + 1} of ${at.of}`] : []; }))].slice(0, 1).join("");
  return { weekStart: ws, mode, label, lines, change: ci > 0 ? { day: addDays(ws, ci), mode: modes[ci] } : null };
}

// ---- what to lift ------------------------------------------------------

const halfKg = (kg: number, step: number) => { const s = step > 0 && step < 2.5 ? step : 2.5; return Math.round((Math.round(kg / s) * s) * 100) / 100; };
const epley = (reps: number) => 1 + reps / 30;

/** A carry: the same weight while the distance goes up, then heavier when it drops back. */
export function carryLoad(history: LoadEntry[], metres: number, sets: number, stepKg: number): { weightKg: number; why: string } | null {
  const sorted = [...history].sort((a, b) => a.day.localeCompare(b.day));
  const last = sorted.filter((h) => !h.taper).pop() ?? sorted.pop();
  if (!last) return null;
  const up = metres < last.reps && last.sets >= sets && !last.taper;
  return up ? { weightKg: last.weightKg + stepKg, why: `Back to ${metres} m: +${stepKg} kg` } : { weightKg: last.weightKg, why: `Same ${last.weightKg} kg as last time` };
}

/** `day` is the workout's; history is every earlier workout that used a weight. */
export function suggestCustom(history: LoadEntry[], e: PlanExercise, rx: CustomRx, s: PlanSession, day: string, c: CustomCtx): { weightKg: number | null; why: string } {
  const sorted = [...history].sort((a, b) => a.day.localeCompare(b.day));
  const taper = customMode(day, c) === "taper";
  if (!sorted.length) {
    if (e.startKg == null) return { weightKg: null, why: e.bodyweight ? "" : "First time: pick a weight you could do 2 more reps with" };
    return { weightKg: halfKg((e.startKg * rx.loadPct) / 100, e.stepKg), why: rx.loadPct < 100 ? `${rx.loadPct}% of your starting weight` : "Your starting weight" };
  }
  if (taper && rx.loadPct < 100) {
    const near = sorted.filter((h) => !h.taper && h.day >= addDays(day, -28));
    const top = Math.max(...(near.length ? near : sorted.slice(-1)).map((h) => h.weightKg));
    return { weightKg: halfKg((top * rx.loadPct) / 100, e.stepKg), why: `Taper: ${rx.loadPct}% of your recent ${top} kg` };
  }
  if (e.metres) return carryLoad(sorted, rx.reps, rx.sets, e.stepKg)!;
  // What each past workout was asking for, from the plan as it is now.
  const past = sorted.filter((h) => !h.taper).map((h) => { const at = stepOn(s, h.day, c); return { ...h, target: normalReps(e, at?.step), pct: e.reps == null ? at?.step.pct ?? 100 : 100, round: at?.round ?? 0 }; });
  const full = past.filter((h) => h.pct === 100);
  const pool = full.length ? full : past.length ? past : sorted.map((h) => ({ ...h, target: h.reps, pct: 100, round: 0 }));
  const now = stepOn(s, day, c);
  const same = [...pool].reverse().find((h) => h.target === rx.reps);
  let kg: number, why: string;
  if (same) {
    const done = same.sets >= rx.sets && same.reps >= rx.reps;
    const wait = e.reps == null && s.cycle.type === "cycle" && s.cycle.weeks.length > 1 && now?.round === same.round;
    const up = done && !wait && e.stepKg > 0;
    kg = same.weightKg + (up ? e.stepKg : 0);
    why = up ? `Every set done last time: +${e.stepKg} kg` : done ? `Same as last time` : `Not every rep was done last time: repeat ${same.weightKg} kg`;
  } else {
    const last = pool[pool.length - 1];
    // A power lift keeps its weight and moves faster; anything else is re-worked for the new reps, two in hand.
    kg = e.kind === "power" ? last.weightKg : (last.weightKg * epley(last.reps + 2)) / epley(rx.reps + 2);
    why = `Worked out from your ${last.weightKg} kg × ${last.reps}`;
  }
  if (rx.loadPct < 100) return { weightKg: halfKg((kg * rx.loadPct) / 100, e.stepKg), why: `Lighter week: ${rx.loadPct}%` };
  return { weightKg: same ? Math.round(kg * 100) / 100 : halfKg(kg, e.stepKg), why };
}

// ---- reading what was typed --------------------------------------------

const KINDS: ExerciseKind[] = ["strength", "power", "plyo", "core"];
const int = (v: unknown, lo: number, hi: number): number | null => {
  if (v == null || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
const kgOf = (v: unknown, hi: number): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= hi ? Math.round(n * 100) / 100 : null;
};
const triple = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => int(x, 1, 300) != null);
const idOf = (v: unknown, used: Set<string>, make: () => string): string => {
  let id = typeof v === "string" && /^[A-Za-z0-9-]{2,24}$/.test(v) && !used.has(v) ? v : make();
  while (used.has(id)) id = make();
  used.add(id);
  return id;
};

/** Checks a plan and tidies it. The message names what to fix. `now` on a cycle is which week this week is, from 1. */
export function cleanPlan(raw: any, today: string, make: () => string, own = false): { plan: GymPlan } | { error: string } {
  const sessions: PlanSession[] = [];
  const used = new Set<string>();
  for (const r of (Array.isArray(raw?.sessions) ? raw.sessions : []).slice(0, 10)) {
    const name = String(r?.name ?? "").trim().slice(0, 40);
    if (!name) return { error: "Give the session a name." };
    const steps = (xs: unknown): Step[] | null => {
      const out = (Array.isArray(xs) ? xs : []).slice(0, 12).map((x: any) => ({ reps: int(x?.reps, 1, 50), pct: int(x?.pct ?? 100, 30, 110) }));
      return out.length && out.every((x) => x.reps != null && x.pct != null) ? (out as Step[]) : null;
    };
    let cycle: Cycle = { type: "same" };
    if (r?.cycle?.type === "cycle") {
      const weeks = steps(r.cycle.weeks);
      if (!weeks) return { error: `Fill in the reps for each week of ${name}.` };
      const now = int(r.cycle.now, 1, weeks.length) ?? 1;
      cycle = { type: "cycle", weeks, anchor: addDays(weekStart(today), -7 * (now - 1)) };
      // Unchanged: keep the old start, so finished cycles still count.
      const old = typeof r.cycle.anchor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.cycle.anchor) ? r.cycle.anchor : null;
      if (old && (((daysBetween(weekStart(old), weekStart(today)) / 7) % weeks.length) + weeks.length) % weeks.length === now - 1) cycle.anchor = weekStart(old);
    } else if (r?.cycle?.type === "build") {
      const st = steps(r.cycle.steps);
      if (!st) return { error: `Fill in the reps for each step of ${name}.` };
      cycle = { type: "build", steps: st, weeksEach: int(r.cycle.weeksEach, 1, 12) ?? 3 };
    }
    const exercises: PlanExercise[] = [];
    for (const x of (Array.isArray(r?.exercises) ? r.exercises : []).slice(0, 25)) {
      const n = String(x?.name ?? "").trim().slice(0, 60);
      if (!n) return { error: `One of the exercises in ${name} has no name.` };
      const sets = int(x?.sets, 1, 12);
      if (sets == null) return { error: `How many sets of ${n}?` };
      const reps = int(x?.reps, 1, 100);
      if (reps == null && ((cycle.type === "same" && !own) || (x?.reps != null && x.reps !== ""))) return { error: `How many reps of ${n}?` };
      exercises.push({
        id: idOf(x?.id, used, make), name: n, kind: KINDS.includes(x?.kind) ? x.kind : "strength", sets, reps,
        perSide: !!x?.perSide, bodyweight: !!x?.bodyweight, startKg: kgOf(x?.startKg, 500) || null, stepKg: kgOf(x?.stepKg, 50) ?? 2.5,
        ...(kgOf(x?.oneRm, 600) ? { oneRm: kgOf(x.oneRm, 600) } : {}),
        ...(triple(x?.coreReps, 3) ? { coreReps: x.coreReps.map(Number) as [number, number, number] } : {}),
        ...(x?.metres ? { metres: true } : {}),
        ...(triple(x?.holdSec, 2) ? { holdSec: x.holdSec.map(Number) as [number, number] } : {}),
      });
    }
    if (!exercises.length) return { error: `Add at least one exercise to ${name}.` };
    // The owner's go by number: S1, S2, S3, then S4 for one he adds.
    const taken = new Set<string>([...used, ...raw.sessions.map((y: any) => String(y?.id))]);
    const id = idOf(r?.id, used, own ? () => `S${Array.from({ length: 20 }, (_, n) => n + 1).find((n) => !taken.has(`S${n}`))}` : make);
    sessions.push({
      id, name, cycle, exercises,
      ...(r?.track === "strength" || r?.track === "power" ? { track: r.track as Track } : {}),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(r?.trackFrom ?? "") ? { trackFrom: r.trackFrom as string } : {}),
    });
  }
  return { plan: { sessions } };
}

export function cleanTaper(raw: any): { taper: GymTaper } | { error: string } {
  const from = int(raw?.from, 1, 42), stop = int(raw?.stop ?? 0, 0, 41), sets = int(raw?.sets, 1, 12), pct = int(raw?.pct, 30, 100);
  if (from == null) return { error: "It can start 1 to 42 days before." };
  if (stop == null || stop >= from) return { error: "The gym has to stop after it starts easing off." };
  if (sets == null) return { error: "How many sets?" };
  if (pct == null) return { error: "The weight can be 30% to 100%." };
  const reps = int(raw?.reps, 1, 50);
  if (reps == null && raw?.reps != null && raw.reps !== "") return { error: "The reps can be 1 to 50, or blank." };
  const w = cleanTaperWeeks(raw?.weeks);
  if ("error" in w) return w;
  return { taper: { on: raw?.on !== false, from, stop, sets, reps, pct, weeks: w.weeks } };
}

/** What's in the database, or null when there's no plan yet. */
export function storedPlan(v: unknown): GymPlan | null {
  const p = v as GymPlan | null;
  return p && Array.isArray(p.sessions) && p.sessions.length ? p : null;
}
export const storedTaper = (v: unknown): GymTaper => ({ ...DEFAULT_TAPER, ...(v && typeof v === "object" ? (v as object) : {}) });

/** Which week of its cycle a session is in now, from 1. */
export const weekNow = (s: PlanSession, today: string): number | null =>
  s.cycle.type === "cycle" ? (stepOn(s, today, { meets: [], taper: DEFAULT_TAPER })?.index ?? 0) + 1 : null;
