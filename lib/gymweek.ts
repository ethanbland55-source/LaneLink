/**
 * A week of training written the way a coach writes it, and the blocks weeks sit in.
 * Pure: no database, no clock. Used by every account.
 *
 * A week has a line for strength and a line for power ("Strength: 2x3 @40% 1RM,
 * 1x3 @RPE 7"). Each line is one or more parts. A session follows one line or the
 * other. A week written by hand beats the automatic taper, because someone chose it.
 *
 * A block is a run of dates with a weekly timetable: which days have swimming, and
 * which gym session goes on which day.
 */
import { addDays, daysBetween, weekStart } from "@/lib/dates";

export type Track = "strength" | "power";
/** normal: your usual weight. pct: % of it. 1rm: % of your one-rep max. rpe: how hard the set should feel, out of 10. */
export type Load = "normal" | "pct" | "1rm" | "rpe";
export type Part = { sets: number; reps: number; load: Load; value: number | null };
export type WeekPlan = { strength: Part[]; power: Part[]; focus: string | null; effort: number | null; note: string | null; /** Swimming, as a % of a normal week. Null = worked out from your meets. */ volume?: number | null };

/** One week of a taper set up by hand. The list runs back from the meet: 0 is the week it starts in, 1 the week before. */
export type TaperWeek = { off: boolean; strength: Part[]; power: Part[]; /** Swimming, % of normal. Null = worked out from the meet. */ volume: number | null };

export const partText = (p: Part) =>
  `${p.sets}×${p.reps}${p.load === "pct" ? ` @ ${p.value}%` : p.load === "1rm" ? ` @ ${p.value}% 1RM` : p.load === "rpe" ? ` @ RPE ${p.value}` : ""}`;
export const partsText = (ps: Part[]) => ps.map(partText).join(" + ");
/** For the narrow column on the calendar. */
export const partsShort = (ps: Part[]) => {
  const p = ps[0];
  return !p ? "" : `${p.sets}×${p.reps}${p.load === "pct" || p.load === "1rm" ? ` ${p.value}%` : p.load === "rpe" ? ` R${p.value}` : ""}${ps.length > 1 ? "+" : ""}`;
};
/** Lighter than a normal week, so what's lifted says nothing about progress. */
export const isLight = (ps: Part[]) => ps.some((p) => p.load === "1rm" || (p.load === "pct" && (p.value ?? 100) < 100));
export const totalSets = (ps: Part[]) => ps.reduce((a, p) => a + p.sets, 0);

// ---- the weight for each set -------------------------------------------

export type SetTarget = { reps: number; kg: number | null; tag: string; part: number };

const epley = (reps: number) => 1 + reps / 30;
const roundTo = (kg: number, step: number) => { const s = step > 0 && step < 2.5 ? step : 2.5; return Math.round((Math.round(kg / s) * s) * 100) / 100; };
/** Pull-ups and dips lift you as well as the plate, so a % has to count both. */
export const liftsBody = (name: string) => /pull[\s-]?up|chin[\s-]?up|\bdips?\b/i.test(name);

/** One-rep max from the best recent set, taking each as having two reps left in it. */
export function bestMax(history: { day: string; weightKg: number; reps: number; taper?: boolean }[], day: string, bodyKg = 0): number | null {
  const sets = history.filter((h) => !h.taper && h.day <= day);
  const near = sets.filter((h) => h.day >= addDays(day, -84));
  const pool = near.length ? near : sets.slice(-3);
  return pool.length ? Math.max(...pool.map((h) => (h.weightKg + bodyKg) * epley(h.reps + 2))) : null;
}

/**
 * What to lift on every set. `normal` is what an ordinary week would suggest for
 * those reps; `max` is a one-rep max, including bodyweight when `bodyKg` is set.
 */
export function setTargets(
  parts: Part[],
  x: { normal: (sets: number, reps: number) => number | null; working: number | null; max: number | null; bodyKg?: number; step: number },
): SetTarget[] {
  const body = x.bodyKg ?? 0;
  return parts.flatMap((p, part) => {
    let kg: number | null = null;
    if (p.load === "normal") kg = x.normal(p.sets, p.reps);
    else if (p.load === "pct") kg = x.working == null ? null : roundTo((x.working * (p.value ?? 100)) / 100, x.step);
    else if (x.max != null) {
      const total = p.load === "1rm" ? (x.max * (p.value ?? 100)) / 100 : x.max / epley(p.reps + 10 - (p.value ?? 8));
      kg = Math.max(0, roundTo(total - body, x.step));
    }
    const tag = p.load === "1rm" ? `${p.value}% of max` : p.load === "rpe" ? `RPE ${p.value}` : p.load === "pct" ? `${p.value}%` : "";
    return Array.from({ length: p.sets }, () => ({ reps: p.reps, kg: kg || null, tag, part }));
  });
}

// ---- blocks ------------------------------------------------------------

export type BlockItem = { type: "swim" | "gym"; half: "am" | "pm"; /** Swims: where and what, like "Uni · Speed". */ label: string; /** Gym: the session's id. */ session: string | null };
export type Block = { id: number; name: string; start: string; end: string; /** Monday first. */ days: BlockItem[][] };

export function blockOn(day: string, blocks: Block[]): Block | null {
  // Two that overlap: the one that started later is the newer plan.
  return blocks.filter((b) => b.start <= day && day <= b.end).sort((a, b) => b.start.localeCompare(a.start) || b.id - a.id)[0] ?? null;
}

/** The timetable for a day, or null when no block covers it. */
export function itemsOn(day: string, blocks: Block[]): BlockItem[] | null {
  const b = blockOn(day, blocks);
  if (!b) return null;
  return [...(b.days[daysBetween(weekStart(day), day)] ?? [])].sort((x, y) => x.half.localeCompare(y.half));
}

/**
 * The session the timetable wants next: today's, else one missed earlier this week,
 * else the next one coming. Null when there's no block today, and the usual order applies.
 */
export function timetabled(day: string, blocks: Block[], done: { day: string; session: string }[], known: string[]): string | null {
  if (!blockOn(day, blocks)) return null;
  const gyms = (ws: string) => Array.from({ length: 7 }, (_, i) => addDays(ws, i)).flatMap((d) => (itemsOn(d, blocks) ?? []).flatMap((x) => (x.type === "gym" && x.session && known.includes(x.session) ? [{ day: d, session: x.session }] : [])));
  const ws = weekStart(day);
  const had = done.filter((h) => h.day >= ws && h.day <= day).map((h) => h.session);
  const left = gyms(ws).filter((g) => { const i = had.indexOf(g.session); if (i < 0) return true; had.splice(i, 1); return false; });
  return (left.find((g) => g.day === day) ?? left[0] ?? gyms(addDays(ws, 7))[0])?.session ?? null;
}

// ---- reading what was typed --------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, lo: number, hi: number): number | null => { const n = Math.round(Number(v)); return v != null && v !== "" && Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const text = (v: unknown, max: number): string | null => String(v ?? "").trim().slice(0, max) || null;

export function cleanWeek(raw: any): { plan: WeekPlan } | { error: string } {
  const line = (xs: unknown, name: string): Part[] | string => {
    const out: Part[] = [];
    for (const x of (Array.isArray(xs) ? xs : []).slice(0, 5) as any[]) {
      const sets = int(x?.sets, 1, 12), reps = int(x?.reps, 1, 50);
      if (sets == null || reps == null) return `Fill in the sets and reps for ${name}.`;
      const load: Load = ["pct", "1rm", "rpe"].includes(x?.load) ? x.load : "normal";
      const half = Math.round(Number(x?.value) * 2) / 2;
      const value = load === "normal" ? null : load === "rpe" ? (x?.value && half >= 4 && half <= 10 ? half : null) : int(x?.value, 10, 110);
      if (load !== "normal" && value == null) return load === "rpe" ? "RPE goes from 4 to 10." : "The weight can be 10% to 110%.";
      out.push({ sets, reps, load, value });
    }
    return out;
  };
  const strength = line(raw?.strength, "strength"), power = line(raw?.power, "power");
  if (typeof strength === "string") return { error: strength };
  if (typeof power === "string") return { error: power };
  const effort = int(raw?.effort, 1, 10);
  if (effort == null && raw?.effort != null && raw.effort !== "") return { error: "How hard the week is goes from 1 to 10." };
  const volume = int(raw?.volume, 0, 150);
  if (volume == null && raw?.volume != null && raw.volume !== "") return { error: "Swimming can be 0% to 150% of normal." };
  return { plan: { strength, power, focus: text(raw?.focus, 40), effort, note: text(raw?.note, 300), volume } };
}

/** The weeks of a taper, or null to go by days instead. */
export function cleanTaperWeeks(raw: unknown): { weeks: TaperWeek[] | null } | { error: string } {
  if (!Array.isArray(raw) || !raw.length) return { weeks: null };
  const weeks: TaperWeek[] = [];
  for (const x of raw.slice(0, 8)) {
    const r = cleanWeek({ strength: x?.off ? [] : x?.strength, power: x?.off ? [] : x?.power, volume: x?.volume });
    if ("error" in r) return r;
    weeks.push({ off: !!x?.off, strength: r.plan.strength, power: r.plan.power, volume: r.plan.volume ?? null });
  }
  return { weeks };
}

/** What's in the database, or null if nothing was written for that week. */
export function storedWeek(v: unknown): WeekPlan | null {
  const w = v as WeekPlan | null;
  if (!w || typeof w !== "object") return null;
  return { strength: w.strength ?? [], power: w.power ?? [], focus: w.focus ?? null, effort: w.effort ?? null, note: w.note ?? null, volume: w.volume ?? null };
}

export function cleanBlock(raw: any): { block: Omit<Block, "id"> } | { error: string } {
  const name = text(raw?.name, 40);
  if (!name) return { error: "Give the block a name." };
  if (!DAY.test(raw?.start ?? "") || !DAY.test(raw?.end ?? "")) return { error: "Pick the first and last day." };
  if (raw.end < raw.start) return { error: "The last day is before the first." };
  const days = Array.from({ length: 7 }, (_, i): BlockItem[] =>
    (Array.isArray(raw?.days?.[i]) ? raw.days[i] : []).slice(0, 6).map((x: any): BlockItem => ({
      type: x?.type === "gym" ? "gym" : "swim",
      half: x?.half === "am" ? "am" : "pm",
      label: text(x?.label, 60) ?? "",
      session: x?.type === "gym" ? text(x?.session, 24) : null,
    })),
  );
  return { block: { name, start: raw.start, end: raw.end, days } };
}
