/**
 * Server-side assembly: reads everything a screen needs from the database and
 * runs the pure engines over it. Routes call these; nothing here renders.
 */

import { sql } from "./db";
import { ensureLibrary, listFoods, listRecipes, listSupps } from "./library";
import { planDay, kindDef, DEFAULT_SWIM, DEFAULT_GYM, type Body, type DayKind, type DayPlan, type Eaten, type Focus, type Session, type Slot, type Treat } from "./day";
import { coach, type CoachOut } from "./coach";
import { isScan, trendLine, type WeighIn } from "./trend";
import { SEGMENT_KEYS, EXTRA_KEYS } from "./scan";
import { swimDay, swimPlanned, type Meet, type SwimDay } from "./season";
import { gymDay, OWNER_PLAN, OWNER_TAPER, type GymDay, type SessionId, type WeekOverride } from "./gymplan";
import { customDay, storedPlan, storedTaper, type GymPlan, type GymTaper } from "./gymcustom";
import { itemsOn, storedWeek, timetabled, type Block, type BlockItem } from "./gymweek";
import { isOwner } from "./owner";
import { topUp, type TopUp } from "./topup";
import { parseSet } from "./swimset";
import { addDays, weekdayOf } from "./dates";

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
// The driver turns a SQL date into local midnight, so read it back in local parts
// (toISOString would shift BST dates to the day before).
export const iso = (d: unknown): string =>
  d instanceof Date
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    : String(d).slice(0, 10);

/** "Today" in the UK, rolling over at 3am so a late snack still counts to the day it belongs to. */
export function todayKey(now = new Date()): string {
  const shifted = new Date(now.getTime() - 3 * 3600_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(shifted);
}

/* ------------------------------------------------------------------ */
/* Profile & body                                                      */
/* ------------------------------------------------------------------ */

export type LaneProfile = {
  sex: "male" | "female";
  dob: string | null;
  heightCm: number;
  weightKg: number;
  neat: number;
  focus: Focus;
  focusAuto: boolean;
  bfTarget: number | null;
  steer: number;
  steerOn: string | null;
  waveAnchor: string | null;
  /** Their gym plan, or null before there is one. The owner starts from the built-in one. */
  gymPlan: GymPlan | null;
  gymTaper: GymTaper;
  /** False until they've said who they are: the plan would be for somebody else. */
  setupDone: boolean;
  guide: { tour?: boolean; hidden?: boolean; noGym?: boolean; [area: string]: boolean | undefined };
};

/** Under 18: always fully fuelled, never cut. The owner's account is as he set it. */
export const growing = (userId: number, p: LaneProfile, day: string) => !isOwner(userId) && p.dob != null && ageOn(p.dob, day) < 18;

export async function readProfile(userId: number): Promise<LaneProfile> {
  const rows = (await sql`select * from profile where id = ${userId}`) as any[];
  const p = rows[0] ?? {};
  return {
    sex: p.sex === "female" ? "female" : "male",
    dob: p.dob ? iso(p.dob) : null,
    heightCm: Number(p.height_cm) || 180,
    weightKg: Number(p.weight_kg) || 75,
    neat: Number(p.base_activity) || 1.3,
    focus: (["perform", "balanced", "lean"].includes(p.focus) ? p.focus : "balanced") as Focus,
    focusAuto: p.focus_auto !== false,
    bfTarget: num(p.bf_target_pct),
    steer: Number(p.lane_steer) || 0,
    steerOn: p.lane_steer_on ? iso(p.lane_steer_on) : null,
    waveAnchor: p.wave_anchor ? iso(p.wave_anchor) : null,
    gymPlan: storedPlan(p.gym_plan) ?? (isOwner(userId) ? OWNER_PLAN : null),
    gymTaper: isOwner(userId) ? { ...OWNER_TAPER, ...(p.gym_taper ?? {}) } : storedTaper(p.gym_taper),
    setupDone: isOwner(userId) || !!p.setup_done,
    guide: p.guide ?? {},
  };
}

export function ageOn(dob: string | null, day: string): number {
  if (!dob) return 21;
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = day.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

export async function readEntries(userId: number): Promise<WeighIn[]> {
  const rows = (await sql`select * from weigh_ins where user_id = ${userId} order by day`) as any[];
  return rows.map((r) => {
    const e: any = {
      day: iso(r.day),
      weight_kg: num(r.weight_kg),
      tag: r.tag ?? null,
      at_time: r.at_time ?? null,
      bf_pct: num(r.bf_pct),
      bf_method: r.bf_method ?? null,
    };
    for (const k of [...EXTRA_KEYS, ...SEGMENT_KEYS]) if (k in r) e[k] = num(r[k]);
    return e as WeighIn;
  });
}

export function bodyFrom(p: LaneProfile, entries: WeighIn[], day: string): Body {
  const trend = trendLine(entries.filter((e) => e.day <= day));
  const weight = trend.length ? trend[trend.length - 1].trend : p.weightKg;
  const scan = [...entries].filter((e) => isScan(e) && e.day <= day).pop();
  return {
    weightKg: Math.round(weight * 10) / 10,
    heightCm: p.heightCm,
    age: ageOn(p.dob, day),
    sex: p.sex,
    bfPct: scan?.bf_pct != null ? Number(scan.bf_pct) : null,
    neat: p.neat,
  };
}

/* ------------------------------------------------------------------ */
/* Season                                                              */
/* ------------------------------------------------------------------ */

export function toMeet(r: any): Meet & { venue: string | null } {
  return {
    id: String(r.id),
    name: String(r.name),
    start: iso(r.start_day),
    end: iso(r.end_day),
    course: r.course === "SC" ? "SC" : "LC",
    priority: (["A", "B", "C"].includes(r.priority) ? r.priority : "B") as Meet["priority"],
    fullSend: !!r.full_send,
    fullSendFrom: r.full_send_from ? iso(r.full_send_from) : null,
    venue: r.venue ?? null,
  };
}

export async function readMeets(userId: number) {
  const rows = (await sql`select * from meets where user_id = ${userId} order by start_day`) as any[];
  return rows.map(toMeet);
}

export async function readOverrides(userId: number): Promise<WeekOverride[]> {
  const rows = (await sql`select * from gym_weeks where user_id = ${userId} order by week_start`) as any[];
  return rows.map((r) => ({
    weekStart: iso(r.week_start),
    strengthReps: (num(r.strength_reps) ?? undefined) as WeekOverride["strengthReps"],
    powerReps: (num(r.power_reps) ?? undefined) as WeekOverride["powerReps"],
    off: !!r.off,
    note: r.note ?? undefined,
    plan: storedWeek(r.plan),
  }));
}

export async function readBlocks(userId: number): Promise<Block[]> {
  const rows = (await sql`select * from training_blocks where user_id = ${userId} order by start_day, id`) as any[];
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name), start: iso(r.start_day), end: iso(r.end_day), days: (r.days ?? []) as BlockItem[][] }));
}

/** The default wave anchor: the Monday of the first week the app saw you, which counts as a "3" week. */
export function defaultAnchor(p: LaneProfile, today: string): string {
  if (p.waveAnchor) return p.waveAnchor;
  const d = new Date(today + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(today, -dow);
}

export async function readGymHistory(userId: number) {
  const rows = (await sql`
    select id, day, session, mode, started_at, ended_at from gym_workouts
     where user_id = ${userId} order by started_at desc limit 60`) as any[];
  return rows.map((r) => ({
    id: Number(r.id),
    day: iso(r.day),
    session: String(r.session) as SessionId,
    mode: String(r.mode),
    startedAt: new Date(r.started_at).toISOString(),
    endedAt: r.ended_at ? new Date(r.ended_at).toISOString() : null,
  }));
}

export function protectsFuel(sd: SwimDay): boolean {
  return sd.phase === "taper75" || sd.phase === "taper50" || sd.phase === "rest" || sd.phase === "meet" || sd.phase === "recover";
}

/* ------------------------------------------------------------------ */
/* Swims                                                               */
/* ------------------------------------------------------------------ */

export type SwimRow = {
  id: number;
  day: string;
  slot: "am" | "pm";
  title: string;
  raw: string;
  distance: number;
  load: number;
  estMin: number;
  rpe: number | null;
  source: string;
  at: string | null;
};

/** Totals come from the text each time, so a set saved before the reader improved is corrected too. */
export function toSwim(r: any): SwimRow {
  const t = parseSet(String(r.raw ?? "")).totals;
  const read = t.distance > 0;
  return {
    id: Number(r.id),
    day: iso(r.day),
    slot: r.slot === "am" ? "am" : "pm",
    title: String(r.title ?? ""),
    raw: String(r.raw ?? ""),
    distance: read ? Math.round(t.distance) : Number(r.distance_m) || 0,
    load: read ? t.load : Number(r.load) || 0,
    estMin: read ? Math.round(t.estMinutes) : Number(r.est_min) || 0,
    rpe: num(r.rpe),
    source: String(r.source ?? "text"),
    at: r.at_time ?? null,
  };
}

export async function readSwims(userId: number, from: string, to: string): Promise<SwimRow[]> {
  const rows = (await sql`
    select * from swim_sessions where user_id = ${userId} and day between ${from} and ${to} order by day, slot, id`) as any[];
  return rows.map(toSwim);
}

/* ------------------------------------------------------------------ */
/* The day                                                             */
/* ------------------------------------------------------------------ */

export type StoredSession = { type: "swim"; slot: "am" | "pm"; at: string | null } | { type: "gym"; slot?: "am" | "pm"; at: string | null };

export type DayRow = {
  kind: DayKind;
  sessions: StoredSession[];
  choices: Partial<Record<Slot, number | null>>;
  /** By slot key, so a double's two post-swims have their own. */
  times: Record<string, string>;
  treat: (Treat & { whole?: boolean }) | null;
  eaten: Record<string, Eaten>;
  set: boolean;
};

export function skeleton(kind: DayKind, prev: StoredSession[] = []): StoredSession[] {
  const k = kindDef(kind);
  const prevSwims = prev.filter((s): s is Extract<StoredSession, { type: "swim" }> => s.type === "swim");
  const prevGym = prev.find((s): s is Extract<StoredSession, { type: "gym" }> => s.type === "gym");
  const out: StoredSession[] = [];
  if (k.swims === 2) {
    out.push({ type: "swim", slot: "am", at: prevSwims.find((s) => s.slot === "am")?.at ?? null });
    out.push({ type: "swim", slot: "pm", at: prevSwims.find((s) => s.slot === "pm")?.at ?? null });
  } else if (k.swims === 1) {
    const s = prevSwims[0];
    out.push({ type: "swim", slot: s?.slot ?? "pm", at: s?.at ?? null });
  }
  if (k.gym) out.push({ type: "gym", ...(prevGym?.slot ? { slot: prevGym.slot } : {}), at: prevGym?.at ?? null });
  return out;
}

export async function readDayRow(userId: number, day: string): Promise<DayRow> {
  const rows = (await sql`select * from day_plans where user_id = ${userId} and day = ${day}`) as any[];
  if (rows[0]) {
    const r = rows[0];
    return {
      kind: r.kind as DayKind,
      sessions: (r.sessions ?? []) as StoredSession[],
      choices: r.choices ?? {},
      times: r.times ?? {},
      treat: r.treat ?? null,
      eaten: r.eaten ?? {},
      set: true,
    };
  }
  // Not set yet: the timetable, if a block covers it.
  const [blocks, meets] = await Promise.all([readBlocks(userId), readMeets(userId)]);
  const items = itemsOn(day, blocks);
  if (items) {
    const planned = items.map((x): StoredSession => (x.type === "swim" ? { type: "swim", slot: x.half, at: null } : { type: "gym", slot: x.half, at: null }));
    const kind = meets.some((m) => m.start <= day && day <= m.end) ? "gala" : kindWith("rest", new Set(items.filter((x) => x.type === "swim").map((x) => x.half)).size, items.some((x) => x.type === "gym"));
    return { kind, sessions: skeleton(kind, planned), choices: {}, times: {}, treat: null, eaten: {}, set: false };
  }
  // Otherwise guess from the same weekday in recent weeks.
  const wd = weekdayOf(day);
  const past = (await sql`
    select day, kind, sessions from day_plans where user_id = ${userId} and day < ${day} and day >= ${addDays(day, -35)}
     order by day desc`) as any[];
  const same = past.find((p) => weekdayOf(iso(p.day)) === wd);
  const kind = (same?.kind as DayKind) ?? "swim";
  return { kind, sessions: skeleton(kind, ((same?.sessions ?? []) as StoredSession[]).map((x) => ({ ...x, at: null }))), choices: {}, times: {}, treat: null, eaten: {}, set: false };
}

/** The day's kind once this much training has really happened. Only ever adds. */
export function kindWith(kind: DayKind, swims: number, gym: boolean): DayKind {
  if (kind === "gala") return kind;
  const k = kindDef(kind);
  const s = Math.min(2, Math.max(k.swims, swims));
  const g = k.gym || gym;
  return s === 2 ? (g ? "double_gym" : "double") : s === 1 ? (g ? "swim_gym" : "swim") : g ? "gym" : "rest";
}

/** A swim was saved or a workout finished: make sure that day's plan has room for it. */
export async function countTraining(userId: number, day: string, gym = false): Promise<void> {
  const [cur, logs] = await Promise.all([readDayRow(userId, day), readSwims(userId, day, day)]);
  const slots = [...new Set(logs.map((l) => l.slot))];
  const kind = kindWith(cur.kind, slots.length, gym);
  if (kind === cur.kind) return;
  const planned = cur.sessions.flatMap((s) => (s.type === "swim" ? [s.slot] : []));
  const extra = slots.filter((s) => !planned.includes(s)).map((slot): StoredSession => ({ type: "swim", slot, at: logs.find((l) => l.slot === slot)?.at ?? null }));
  const sessions = JSON.stringify(skeleton(kind, [...cur.sessions, ...extra]));
  await sql`
    insert into day_plans (user_id, day, kind, sessions, choices, times, updated_at)
    values (${userId}, ${day}, ${kind}, ${sessions}::jsonb, '{}'::jsonb, '{}'::jsonb, now())
    on conflict (user_id, day) do update set kind = excluded.kind, sessions = excluded.sessions, updated_at = now()`;
}

/** Which logged swims belong to each planned one. Every log lands somewhere, so none goes unfuelled. */
export function matchSwims(planned: ("am" | "pm")[], logs: SwimRow[]): SwimRow[][] {
  if (planned.length < 2) return planned.map(() => logs);
  const out = planned.map((slot) => logs.filter((l) => l.slot === slot));
  // Both sets saved under the same half of the day: they're still the day's two swims.
  if (!out[0].length && out[1].length > 1) out[0] = [out[1].shift()!];
  else if (!out[1].length && out[0].length > 1) out[1] = out[0].splice(1);
  return out;
}

export type Today = {
  day: string;
  row: DayRow;
  plan: DayPlan | null;
  coach: CoachOut;
  swimDay: SwimDay;
  gym: { session: string; mode: GymDay["mode"]; /** Their own session's name. */ name?: string; /** No plan written yet. */ none?: boolean };
  gymToday: { id: number; session: string; startedAt: string; endedAt: string | null } | null;
  swims: SwimRow[];
  body: Body;
  bfTarget: number | null;
  focusAuto: boolean;
  focusChosen: Focus;
  lastWeighIn: string | null;
  growing: boolean;
  /** The day is short: one of his own meals, sized to fill it. The owner's only. */
  topUp: TopUp | null;
  /** What a new account still has to do. Null for the owner. */
  guide: { setup: boolean; tour: boolean; hidden: boolean; noGym: boolean; foods: number; mains: number; gym: boolean; kind: boolean } | null;
};

export async function buildToday(userId: number, day: string): Promise<Today> {
  await ensureLibrary(userId);
  const [p, entries, meets, overrides, history, row, foods, recipes, swims, supps, blocks] = await Promise.all([
    readProfile(userId),
    readEntries(userId),
    readMeets(userId),
    readOverrides(userId),
    readGymHistory(userId),
    readDayRow(userId, day),
    listFoods(userId),
    listRecipes(userId),
    readSwims(userId, addDays(day, -28), day),
    listSupps(userId),
    readBlocks(userId),
  ]);
  // A day is sized from what was known before it began: today's weigh-in counts from tomorrow,
  // so meals you've already eaten never get re-portioned under you.
  const settled = entries.filter((e) => e.day < day);
  const basis = settled.length ? settled : entries;
  const todaySwims = swims.filter((w) => w.day === day);
  const pastSwims = swims.filter((w) => w.day < day);

  const sd = swimPlanned(day, meets, { weeks: overrides, blocks, taper: p.gymTaper });
  // Close to a meet the fuel stays protected, however the swimming was written.
  const protect = protectsFuel(sd) || protectsFuel(swimDay(day, meets));
  const c = coach({
    entries: basis,
    today: day,
    focus: p.focus,
    focusAuto: p.focusAuto,
    bfTarget: p.bfTarget,
    steer: p.steer,
    steerOn: p.steerOn,
    protect,
  });
  const young = growing(userId, p, day);
  if (young) {
    c.focus = "perform";
    c.focusWhy = "Under 18 — always fully fuelled.";
    if (c.steer < 0) c.steer = 0;
    c.steerChanged = c.steer !== p.steer;
  }
  if (c.steerChanged && day === todayKey()) {
    await sql`update profile set lane_steer = ${c.steer}, lane_steer_on = ${day} where id = ${userId}`;
  }

  const completed = history.filter((h) => h.endedAt).map((h) => ({ day: h.day, session: h.session, completed: true }));
  const gymToday = history.find((h) => h.day === day) ?? null;
  const own = isOwner(userId);
  const before = completed.filter((h) => h.day < day || !gymToday);
  const due = gymToday?.session ?? timetabled(day, blocks, before, p.gymPlan?.sessions.map((s) => s.id) ?? []) ?? undefined;
  const ctx = { plan: p.gymPlan ?? { sessions: [] }, taper: p.gymTaper, meets, overrides, history: before };
  const theirs = own || !p.gymPlan ? null : customDay(day, ctx, due);
  const g = own ? gymDay(day, { ...ctx, waveAnchor: defaultAnchor(p, day) }, due) : null;
  const gym: Today["gym"] = g ? { session: g.session, mode: g.mode } : theirs ? { session: theirs.session, mode: theirs.mode, name: theirs.name } : { session: "", mode: "build", none: true };

  // Sessions, with the logged facts dropped in where we have them.
  const plannedSwims = row.sessions.filter((s) => s.type === "swim");
  const matched = matchSwims(plannedSwims.map((s) => s.slot), todaySwims);
  const sessions: Session[] = row.sessions.map((s) => {
    if (s.type === "swim") {
      const logs = matched[plannedSwims.indexOf(s)] ?? [];
      if (logs.length) {
        const zones: Partial<Record<1 | 2 | 3 | 4 | 5, number>> = {};
        let mins = 0;
        for (const w of logs) {
          const t = parseSet(w.raw).totals;
          mins += w.estMin || t.estMinutes;
          for (const [z, m] of Object.entries(t.byZone)) zones[Number(z) as 1] = (zones[Number(z) as 1] ?? 0) + (m as number);
        }
        return {
          type: "swim",
          slot: s.slot,
          at: logs[0].at ?? s.at,
          minutes: Math.max(30, Math.round(mins)) || DEFAULT_SWIM.minutes,
          metres: logs.reduce((a, w) => a + w.distance, 0),
          load: logs.reduce((a, w) => a + w.load, 0),
          zoneMetres: zones,
          logged: true,
        };
      }
      // Not logged yet: estimate from your last four weeks of logged swims
      // (same slot where possible), scaled to the taper's volume for today.
      const pool = pastSwims.filter((w) => w.slot === s.slot).length >= 2 ? pastSwims.filter((w) => w.slot === s.slot) : pastSwims;
      if (pool.length >= 2) {
        const med = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
        const vol = (sd.volumePct ?? 100) / 100;
        const zones: Partial<Record<1 | 2 | 3 | 4 | 5, number>> = {};
        for (const w of pool) for (const [z, m] of Object.entries(parseSet(w.raw).totals.byZone)) zones[Number(z) as 1] = (zones[Number(z) as 1] ?? 0) + (m as number);
        return {
          type: "swim",
          slot: s.slot,
          at: s.at,
          minutes: Math.max(20, Math.round(med(pool.map((w) => w.estMin || 0)) * vol)) || null,
          metres: Math.round(med(pool.map((w) => w.distance)) * vol),
          load: null,
          zoneMetres: zones,
          logged: false,
        };
      }
      return { type: "swim", slot: s.slot, at: s.at, minutes: null, metres: null, load: null, logged: false };
    }
    if (gymToday) {
      const mins = gymToday.endedAt ? Math.round((Date.parse(gymToday.endedAt) - Date.parse(gymToday.startedAt)) / 60000) : DEFAULT_GYM.minutes;
      return { type: "gym", slot: s.slot, at: s.at, minutes: Math.max(20, Math.min(150, mins)), session: gymToday.session, logged: !!gymToday.endedAt };
    }
    return { type: "gym", slot: s.slot, at: s.at, minutes: null, session: gym.session, logged: false };
  });

  const body = bodyFrom(p, basis, day);
  const wholeTreat = row.treat?.whole;
  const plan = wholeTreat
    ? null
    : planDay({
        body,
        focus: c.focus,
        steer: c.steer,
        kind: row.kind,
        sessions,
        protectFuel: protect,
        foods,
        recipes,
        choices: row.choices,
        eaten: row.eaten,
        seed: Math.floor(Date.parse(day) / 86400000),
        treat: row.treat ?? null,
        supplements: supps,
        softPairs: !own,
      });
  if (plan) for (const s of plan.slots) if (row.times[s.key]) s.at = row.times[s.key]!;

  return {
    day,
    row,
    plan,
    coach: c,
    swimDay: sd,
    gym,
    gymToday,
    swims: todaySwims,
    body,
    bfTarget: p.bfTarget,
    focusAuto: p.focusAuto,
    focusChosen: p.focus,
    lastWeighIn: entries.length ? entries[entries.length - 1].day : null,
    growing: young,
    topUp: own && plan ? topUp(plan, recipes, foods) : null,
    guide: own
      ? null
      : {
          setup: p.setupDone,
          tour: !!p.guide.tour,
          hidden: !!p.guide.hidden,
          noGym: !!p.guide.noGym,
          foods: foods.filter((f) => f.kcal_100 > 0).length,
          mains: (["breakfast", "lunch", "dinner"] as const).filter((s) => recipes.some((r) => r.slots.includes(s) && r.items.length)).length,
          gym: !!p.gymPlan,
          kind: row.set,
        },
  };
}
