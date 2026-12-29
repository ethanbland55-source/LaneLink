import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { readProfile, todayKey } from "@/lib/lane";
import { cleanPlan, cleanTaper, weekNow } from "@/lib/gymcustom";
import { isOwner } from "@/lib/owner";

export const dynamic = "force-dynamic";

async function view(userId: number) {
  const p = await readProfile(userId);
  const today = todayKey();
  return {
    builtIn: isOwner(userId),
    taper: p.gymTaper,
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
  if (isOwner(who.id)) return NextResponse.json({ error: "Your plan is built in." }, { status: 400 });
  const b = (await req.json().catch(() => ({}))) as any;
  await sql`insert into profile (id) values (${who.id}) on conflict (id) do nothing`;

  if (Array.isArray(b.sessions)) {
    const open = (await sql`select 1 from gym_workouts where user_id=${who.id} and ended_at is null limit 1`) as any[];
    if (open.length) return NextResponse.json({ error: "Finish your workout first." }, { status: 400 });
    const r = cleanPlan(b, todayKey(), () => randomBytes(5).toString("hex"));
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    await sql`update profile set gym_plan=${r.plan.sessions.length ? JSON.stringify(r.plan) : null}::jsonb where id=${who.id}`;
  }
  if (b.taper) {
    const r = cleanTaper(b.taper);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    await sql`update profile set gym_taper=${JSON.stringify(r.taper)}::jsonb where id=${who.id}`;
  }
  return NextResponse.json(await view(who.id));
}
