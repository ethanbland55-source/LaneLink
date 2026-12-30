import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { bodyFrom, iso, readEntries, readMeets, readProfile, todayKey } from "@/lib/lane";
import { bestMax, liftsBody } from "@/lib/gymweek";
import { nextTaperMeet } from "@/lib/season";
import { cleanPlan, cleanTaper, weekNow } from "@/lib/gymcustom";
import { isOwner } from "@/lib/owner";

export const dynamic = "force-dynamic";

type Lifted = { day: string; weightKg: number; reps: number; taper: boolean };
/** The top set of each workout, by exercise. */
async function maxHistory(userId: number): Promise<Map<string, Lifted[]>> {
  const rows = (await sql`
    select distinct on (s.exercise_id, s.workout_id) s.exercise_id, s.day, s.weight_kg, s.reps, w.mode
      from gym_sets s join gym_workouts w on w.id = s.workout_id
     where s.user_id = ${userId} and s.weight_kg is not null and w.ended_at is not null
     order by s.exercise_id, s.workout_id, s.weight_kg desc, s.reps asc`) as any[];
  const out = new Map<string, Lifted[]>();
  for (const r of rows) out.set(String(r.exercise_id), [...(out.get(String(r.exercise_id)) ?? []), { day: iso(r.day), weightKg: Number(r.weight_kg), reps: Number(r.reps), taper: r.mode === "taper" }]);
  return out;
}

async function view(userId: number) {
  const [p, history, entries, meets] = await Promise.all([readProfile(userId), maxHistory(userId), readEntries(userId), readMeets(userId)]);
  const today = todayKey();
  const kg = bodyFrom(p, entries, today).weightKg;
  return {
    own: isOwner(userId),
    taper: p.gymTaper,
    /** The meet the taper is for next. */
    meet: nextTaperMeet(today, meets),
    /** Today's worked-out one-rep max for each lift, as the weight you'd put on. */
    maxes: Object.fromEntries([...history].flatMap(([id, h]) => {
      const e = p.gymPlan?.sessions.flatMap((s) => s.exercises).find((x) => x.id === id);
      const max = e ? bestMax(h, today, liftsBody(e.name) ? kg : 0) : null;
      return max == null ? [] : [[id, Math.round(max - (liftsBody(e!.name) ? kg : 0))]];
    })),
    sessions: (p.gymPlan?.sessions ?? []).map((s) => (s.cycle.type === "cycle" ? { ...s, cycle: { ...s.cycle, now: weekNow(s, today) } } : s)),
  };
}

export async function GET() {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  return NextResponse.json(await view(who.id));
}

/** { sessions: [...] } replaces the plan; { taper: {...} } sets how the gym eases off before a meet. */
export async function PUT(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  await sql`insert into profile (id) values (${who.id}) on conflict (id) do nothing`;

  if (Array.isArray(b.sessions)) {
    const open = (await sql`select 1 from gym_workouts where user_id=${who.id} and ended_at is null limit 1`) as any[];
    if (open.length) return NextResponse.json({ error: "Finish your workout first." }, { status: 400 });
    const r = cleanPlan(b, todayKey(), () => randomBytes(5).toString("hex"), isOwner(who.id));
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    if (isOwner(who.id) && !r.plan.sessions.length) return NextResponse.json({ error: "Keep at least one session." }, { status: 400 });
    await sql`update profile set gym_plan=${r.plan.sessions.length ? JSON.stringify(r.plan) : null}::jsonb where id=${who.id}`;
  }
  if (b.taper) {
    const r = cleanTaper(b.taper);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    await sql`update profile set gym_taper=${JSON.stringify(r.taper)}::jsonb where id=${who.id}`;
  }
  return NextResponse.json(await view(who.id));
}
