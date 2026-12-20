import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { defaultAnchor, iso, readGymHistory, readMeets, readOverrides, readProfile, todayKey } from "@/lib/lane";
import { gymDay, recoveryNote, sessionGapHours, sessionKind, suggestLoad, SEED_PROGRAMME, type LoadEntry, type SessionId } from "@/lib/gymplan";

import { SESSION_NAME } from "@/lib/gymnames";

export const dynamic = "force-dynamic";


type SetRow = { workoutId: number; exerciseId: string; setNo: number; reps: number; weightKg: number | null; restSec: number | null; day: string };

async function readSets(userId: number, workoutIds: number[]): Promise<SetRow[]> {
  if (!workoutIds.length) return [];
  const rows = (await sql`
    select workout_id, exercise_id, set_no, reps, weight_kg, rest_sec, day from gym_sets
     where user_id = ${userId} and workout_id = any(${workoutIds}) order by workout_id, exercise_id, set_no`) as any[];
  return rows.map((r) => ({
    workoutId: Number(r.workout_id),
    exerciseId: String(r.exercise_id),
    setNo: Number(r.set_no),
    reps: Number(r.reps),
    weightKg: r.weight_kg == null ? null : Number(r.weight_kg),
    restSec: r.rest_sec == null ? null : Number(r.rest_sec),
    day: iso(r.day),
  }));
}

async function state(userId: number, pick?: SessionId) {
  const today = todayKey();
  const [p, meets, overrides, history] = await Promise.all([readProfile(userId), readMeets(userId), readOverrides(userId), readGymHistory(userId)]);
  const active = history.find((h) => !h.endedAt) ?? null;
  const completed = history.filter((h) => h.endedAt).map((h) => ({ day: h.day, session: h.session, completed: true }));
  const ctx = { meets, overrides, waveAnchor: defaultAnchor(p, today), history: completed };
  const plan = gymDay(today, ctx, (active?.session as SessionId) ?? pick);

  const sets = await readSets(userId, history.map((h) => h.id));
  const modeOf = new Map(history.map((h) => [h.id, h.mode]));

  // Per exercise: every previous workout's sets (newest first), for ghosts and progression.
  const byEx = new Map<string, { workoutId: number; day: string; sets: SetRow[] }[]>();
  for (const h of history) {
    if (active && h.id === active.id) continue;
    for (const ex of new Set(sets.filter((s) => s.workoutId === h.id).map((s) => s.exerciseId))) {
      const list = byEx.get(ex) ?? [];
      list.push({ workoutId: h.id, day: h.day, sets: sets.filter((s) => s.workoutId === h.id && s.exerciseId === ex) });
      byEx.set(ex, list);
    }
  }

  const exercises = plan.prescription.map((rx) => {
    const past = byEx.get(rx.exerciseId) ?? [];
    const loadHist: LoadEntry[] = past
      .filter((w) => w.sets.some((s) => s.weightKg != null))
      .map((w) => {
        const top = Math.max(...w.sets.map((s) => s.weightKg ?? 0));
        const atTop = w.sets.filter((s) => (s.weightKg ?? 0) === top);
        return { day: w.day, weightKg: top, reps: Math.min(...atTop.map((s) => s.reps)), sets: w.sets.length, taper: modeOf.get(w.workoutId) === "taper" };
      });
    const meta = SEED_PROGRAMME.find((e) => e.id === rx.exerciseId);
    return {
      ...rx,
      loaded: meta?.loaded ?? true,
      suggest: suggestLoad(loadHist, rx, plan.week),
      last: past[0] ? { day: past[0].day, sets: past[0].sets.map((s) => ({ setNo: s.setNo, reps: s.reps, weightKg: s.weightKg })) } : null,
      done: active ? sets.filter((s) => s.workoutId === active.id && s.exerciseId === rx.exerciseId).map((s) => ({ setNo: s.setNo, reps: s.reps, weightKg: s.weightKg })) : [],
    };
  });

  // Recovery: hours since the last gym session ended, and since the last swim today/yesterday.
  const lastDone = history.find((h) => h.endedAt && (!active || h.id !== active.id));
  const gap = lastDone ? sessionGapHours(lastDone.endedAt!, new Date().toISOString()) : null;
  const note = gap != null && !active ? recoveryNote(gap, sessionKind(lastDone!.session), "gym") : null;

  return {
    today,
    session: plan.session,
    sessionName: SESSION_NAME[plan.session],
    mode: plan.mode,
    week: plan.week,
    active,
    exercises,
    recovery: note,
    recent: history.filter((h) => h.endedAt).slice(0, 12).map((h) => ({ ...h, name: SESSION_NAME[h.session], sets: sets.filter((s) => s.workoutId === h.id).length })),
  };
}

export async function GET(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const s = new URL(req.url).searchParams.get("session");
  return NextResponse.json(await state(who.id, s === "S1" || s === "S2" || s === "S3" ? s : undefined));
}

export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  const today = todayKey();

  if (b.action === "start") {
    const pick: SessionId | undefined = ["S1", "S2", "S3"].includes(b.session) ? b.session : undefined;
    const cur = await state(who.id, pick);
    if (!cur.active) {
      await sql`insert into gym_workouts (user_id, day, session, mode) values (${who.id}, ${today}, ${cur.session}, ${cur.mode})`;
      // Tell the day it has a gym session in it.
      const dp = (await sql`select kind, sessions from day_plans where user_id=${who.id} and day=${today}`) as any[];
      const at = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
      if (!dp[0]) {
        await sql`insert into day_plans (user_id, day, kind, sessions) values (${who.id}, ${today}, 'gym', ${JSON.stringify([{ type: "gym", at }])}::jsonb)`;
      } else if (!["gym", "swim_gym", "double_gym"].includes(dp[0].kind)) {
        const kind = dp[0].kind === "swim" ? "swim_gym" : dp[0].kind === "double" ? "double_gym" : "gym";
        const sessions = [...((dp[0].sessions ?? []) as any[]).filter((s) => s.type === "swim"), { type: "gym", at }];
        await sql`update day_plans set kind=${kind}, sessions=${JSON.stringify(sessions)}::jsonb where user_id=${who.id} and day=${today}`;
      }
    }
    return NextResponse.json(await state(who.id));
  }

  if (b.action === "set") {
    const wid = Number(b.workoutId);
    const own = (await sql`select day, session from gym_workouts where id=${wid} and user_id=${who.id}`) as any[];
    if (!own[0]) return NextResponse.json({ error: "No such workout" }, { status: 404 });
    const reps = Math.max(0, Math.min(100, Math.round(Number(b.reps) || 0)));
    const w = b.weightKg === null || b.weightKg === "" || b.weightKg == null ? null : Math.max(0, Math.min(500, Number(b.weightKg)));
    const rest = Number(b.restSec) > 0 ? Math.min(3600, Math.round(Number(b.restSec))) : null;
    await sql`
      insert into gym_sets (user_id, day, session, exercise_id, set_no, reps, weight_kg, rest_sec, workout_id)
      values (${who.id}, ${iso(own[0].day)}, ${own[0].session}, ${String(b.exerciseId)}, ${Number(b.setNo)}, ${reps}, ${w}, ${rest}, ${wid})
      on conflict (user_id, workout_id, exercise_id, set_no) do update set reps=excluded.reps, weight_kg=excluded.weight_kg,
        rest_sec=coalesce(excluded.rest_sec, gym_sets.rest_sec), done_at=now()`;
    return NextResponse.json(await state(who.id));
  }

  if (b.action === "unset") {
    await sql`delete from gym_sets where user_id=${who.id} and workout_id=${Number(b.workoutId)} and exercise_id=${String(b.exerciseId)} and set_no=${Number(b.setNo)}`;
    return NextResponse.json(await state(who.id));
  }

  if (b.action === "end") {
    await sql`update gym_workouts set ended_at = now() where id=${Number(b.workoutId)} and user_id=${who.id} and ended_at is null`;
    // A workout with nothing logged was a mis-tap: remove it so the rotation doesn't move.
    const n = (await sql`select count(*)::int as n from gym_sets where workout_id=${Number(b.workoutId)} and user_id=${who.id}`) as any[];
    if (!n[0]?.n) await sql`delete from gym_workouts where id=${Number(b.workoutId)} and user_id=${who.id}`;
    return NextResponse.json(await state(who.id));
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
