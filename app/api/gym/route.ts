import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { bodyFrom, countTraining, defaultAnchor, iso, readBlocks, readEntries, readGymHistory, readMeets, readOverrides, readProfile, todayKey } from "@/lib/lane";
import { gymDay, recoveryNote, sessionGapHours, sessionKind, suggestLoad, type GymWeek, type LoadEntry, type Prescription } from "@/lib/gymplan";

import { customDay, suggestCustom, type CustomCtx } from "@/lib/gymcustom";
import { bestMax, liftsBody, partsText, setTargets, timetabled } from "@/lib/gymweek";
import { addDays } from "@/lib/dates";
import { isOwner } from "@/lib/owner";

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

async function state(userId: number, pickRaw?: string) {
  const today = todayKey();
  const [p, meets, overrides, history, blocks, entries] = await Promise.all([readProfile(userId), readMeets(userId), readOverrides(userId), readGymHistory(userId), readBlocks(userId), readEntries(userId)]);
  const active = history.find((h) => !h.endedAt) ?? null;
  const completed = history.filter((h) => h.endedAt).map((h) => ({ day: h.day, session: h.session, completed: true }));
  const base: CustomCtx = { plan: p.gymPlan ?? { sessions: [] }, taper: p.gymTaper, meets, overrides, history: completed };
  const ids = base.plan.sessions.map((x) => x.id);
  const own = isOwner(userId);
  const pick = pickRaw && ids.includes(pickRaw) ? pickRaw : timetabled(today, blocks, completed, ids) ?? undefined;
  const mine: CustomCtx | null = own ? null : base;
  const theirDay = mine && customDay(today, mine, active?.session ?? pick);
  const his = own ? gymDay(today, { ...base, overrides, waveAnchor: defaultAnchor(p, today) }, active?.session ?? pick) : null;
  const plan = theirDay ?? his!;
  const theirs = base.plan.sessions.find((x) => x.id === plan.session);
  const bodyKg = bodyFrom(p, entries, today).weightKg;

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

  // The day decides, not what most of its week is. A week written by hand brings its own weights.
  const byHand = plan.prescription.some((r) => r.parts);
  const week = his ? { ...his.week, mode: byHand ? ("build" as const) : his.mode } : plan.week;
  const exercises = plan.prescription.map((rx) => {
    const past = byEx.get(rx.exerciseId) ?? [];
    const loadHist: LoadEntry[] = past
      .filter((w) => w.sets.some((s) => s.weightKg != null))
      .map((w) => {
        const top = Math.max(...w.sets.map((s) => s.weightKg ?? 0));
        const atTop = w.sets.filter((s) => (s.weightKg ?? 0) === top);
        return { day: w.day, weightKg: top, reps: Math.min(...atTop.map((s) => s.reps)), sets: w.sets.length, taper: modeOf.get(w.workoutId) === "taper" };
      });
    const ex = theirs?.exercises.find((e) => e.id === rx.exerciseId);
    /** An ordinary week's weight for these sets and reps. */
    const usual = (sets: number, reps: number) =>
      !ex || !theirs ? { weightKg: null, why: "" }
        : mine ? suggestCustom(loadHist, ex, { ...theirDay!.prescription.find((r) => r.exerciseId === ex.id)!, sets, reps }, theirs, today, mine)
          : suggestLoad(loadHist, { ...(rx as Prescription), sets, reps }, week as GymWeek, { e: ex, track: his!.track, pct: p.gymTaper.pct });
    const targets = rx.parts && ex && (() => {
      const body = liftsBody(ex.name) ? bodyKg : 0;
      const near = loadHist.filter((h) => !h.taper && h.day >= addDays(today, -28));
      const pool = near.length ? near : loadHist.filter((h) => !h.taper).slice(0, 1);
      return setTargets(rx.parts!, {
        normal: (sets, reps) => usual(sets, reps).weightKg,
        working: pool.length ? Math.max(...pool.map((h) => h.weightKg)) : ex.startKg,
        max: ex.oneRm ? ex.oneRm + body : bestMax(loadHist, today, body) ?? (ex.startKg ? (ex.startKg + body) * (1 + 10 / 30) : null),
        bodyKg: body,
        step: ex.stepKg || 2.5,
      });
    })();
    const plain = rx.parts?.length === 1 && rx.parts[0].load === "normal";
    return {
      ...rx,
      loaded: ex ? !ex.bodyweight : true,
      step: mine && ex ? ex.stepKg || 2.5 : undefined,
      // One ordinary line needs nothing set by set.
      targets: targets && !plain ? targets : undefined,
      setsText: rx.parts && rx.parts.length > 1 ? rx.parts.map((x) => `${x.sets}×${x.reps}`).join(" + ") : null,
      suggest: targets && !plain ? { weightKg: targets[targets.length - 1].kg, why: partsText(rx.parts!) } : usual(rx.sets, rx.reps),
      last: past[0] ? { day: past[0].day, sets: past[0].sets.map((s) => ({ setNo: s.setNo, reps: s.reps, weightKg: s.weightKg })) } : null,
      done: active ? sets.filter((s) => s.workoutId === active.id && s.exerciseId === rx.exerciseId).map((s) => ({ setNo: s.setNo, reps: s.reps, weightKg: s.weightKg })) : [],
    };
  });

  // Recovery: hours since the last gym session ended, and since the last swim today/yesterday.
  const lastDone = history.find((h) => h.endedAt && (!active || h.id !== active.id));
  const gap = lastDone ? sessionGapHours(lastDone.endedAt!, new Date().toISOString()) : null;
  const note = gap != null && !active ? recoveryNote(gap, own ? sessionKind(lastDone!.session, base.plan, today) : "strength", "gym") : null;

  const nameOf = (id: string) => base.plan.sessions.find((x) => x.id === id)?.name ?? "Workout";
  return {
    today,
    custom: !own,
    sessions: base.plan.sessions.map((x) => ({ id: x.id, name: own ? x.id : x.name })),
    session: plan.session,
    sessionName: nameOf(plan.session),
    mode: plan.mode,
    week: plan.week,
    active,
    exercises,
    recovery: note,
    recent: history.filter((h) => h.endedAt).slice(0, 12).map((h) => ({ ...h, name: nameOf(h.session), sets: sets.filter((s) => s.workoutId === h.id).length })),
  };
}

export async function GET(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const s = new URL(req.url).searchParams.get("session");
  return NextResponse.json(await state(who.id, s ?? undefined));
}

export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  const today = todayKey();

  if (b.action === "start") {
    const pick = typeof b.session === "string" ? b.session : undefined;
    const cur = await state(who.id, pick);
    if (!cur.session) return NextResponse.json({ error: "Set up a gym plan first." }, { status: 400 });
    if (!cur.active) {
      await sql`insert into gym_workouts (user_id, day, session, mode) values (${who.id}, ${today}, ${cur.session}, ${cur.mode})`;
      // Today's plan is left alone: the day you set in the morning stays as it is.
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
    else {
      // Finished with sets logged, so it really happened: that day gets fuelled for it.
      const w = (await sql`select day from gym_workouts where id=${Number(b.workoutId)} and user_id=${who.id}`) as any[];
      if (w[0]) await countTraining(who.id, iso(w[0].day), true);
    }
    return NextResponse.json(await state(who.id));
  }

  if (b.action === "cancel") {
    // Throw the workout away with its sets; the rotation doesn't move.
    const wid = Number(b.workoutId);
    const w = (await sql`select id from gym_workouts where id=${wid} and user_id=${who.id} and ended_at is null`) as any[];
    if (w[0]) {
      await sql`delete from gym_sets where workout_id=${wid} and user_id=${who.id}`;
      await sql`delete from gym_workouts where id=${wid} and user_id=${who.id}`;
    }
    return NextResponse.json(await state(who.id));
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
