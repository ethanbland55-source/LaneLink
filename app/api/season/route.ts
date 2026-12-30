import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { defaultAnchor, readBlocks, readMeets, readOverrides, readProfile, todayKey } from "@/lib/lane";
import { gymSeason } from "@/lib/gymplan";
import { customWeek, trackOn } from "@/lib/gymcustom";
import { isOwner } from "@/lib/owner";
import { swimRange, taperWeekOn } from "@/lib/season";
import { cleanBlock, cleanWeek } from "@/lib/gymweek";
import { addDays, weekStart } from "@/lib/dates";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function view(userId: number) {
  const today = todayKey();
  const [p, meets, overrides, blocks] = await Promise.all([readProfile(userId), readMeets(userId), readOverrides(userId), readBlocks(userId)]);
  const from = weekStart(addDays(today, -21));
  const lastMeet = [today, ...meets.map((m) => m.end), ...blocks.map((b) => b.end), ...overrides.map((o) => o.weekStart)].sort().pop()!;
  const to = addDays(weekStart(lastMeet > addDays(today, 84) ? lastMeet : addDays(today, 112)), 6);
  const anchor = defaultAnchor(p, today);
  const own = isOwner(userId);
  // Their own gym plan, if they have one. Without one the calendar is just the swimming.
  const ctx = { plan: p.gymPlan ?? { sessions: [] }, taper: p.gymTaper, meets, overrides };
  const mine = () => Array.from({ length: Math.round((Date.parse(to) - Date.parse(from)) / 604800000) }, (_, i) => {
    const w = customWeek(addDays(from, 7 * i), ctx);
    return p.gymPlan ? w : { ...w, mode: "build" as const, label: "", lines: [], change: null };
  });
  return {
    today,
    custom: !own,
    hasGym: own || !!p.gymPlan,
    waveAnchor: anchor,
    meets,
    overrides,
    blocks,
    taper: p.gymTaper,
    sessions: (p.gymPlan?.sessions ?? []).map((s) => ({ id: s.id, name: s.name, track: trackOn(s, "9999-12-31"), trackFrom: s.trackFrom })),
    weeks: (own ? gymSeason(from, to, { ...ctx, waveAnchor: anchor }) : mine()).map((w) => ({ ...w, set: taperWeekOn(w.weekStart, meets, p.gymTaper) })),
    days: swimRange(from, to, meets, { weeks: overrides, blocks, taper: p.gymTaper }).map((d) => ({ day: d.day, phase: d.phase, volumePct: d.volumePct, meet: d.meet?.id ?? null })),
  };
}

export async function GET() {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  return NextResponse.json(await view(who.id));
}

/**
 * - { meet: {...} }            create/update a meet
 * - { deleteMeet: id }
 * - { fullSend: id, on: bool } switch a meet to full send from today
 * - { week: { weekStart, off?, strength: Part[], power: Part[], focus?, effort?, volume?, note? } }  write a week by hand
 * - { block: {...} }, { deleteBlock: id }  a run of dates with a weekly timetable
 * - { clearWeek: weekStart }
 */
export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  const id = who.id;

  if (b.meet) {
    const m = b.meet;
    const name = String(m.name ?? "").trim().slice(0, 80);
    if (!name || !DAY.test(m.start) || !DAY.test(m.end ?? m.start)) return NextResponse.json({ error: "Name and dates please." }, { status: 400 });
    const end = m.end && m.end >= m.start ? m.end : m.start;
    const course = m.course === "SC" ? "SC" : "LC";
    const pr = ["A", "B", "C"].includes(m.priority) ? m.priority : "B";
    if (m.id) {
      await sql`update meets set name=${name}, start_day=${m.start}, end_day=${end}, course=${course}, priority=${pr}, venue=${m.venue ?? null}
        where id=${Number(m.id)} and user_id=${id}`;
    } else {
      await sql`insert into meets (user_id, name, start_day, end_day, course, priority, venue) values (${id}, ${name}, ${m.start}, ${end}, ${course}, ${pr}, ${m.venue ?? null})`;
    }
  }
  if (b.deleteMeet) await sql`delete from meets where id=${Number(b.deleteMeet)} and user_id=${id}`;
  if (b.fullSend) {
    await sql`update meets set full_send=${!!b.on}, full_send_from=${b.on ? todayKey() : null} where id=${Number(b.fullSend)} and user_id=${id}`;
  }
  if (b.week && DAY.test(b.week.weekStart)) {
    const w = b.week, ws = weekStart(w.weekStart);
    const r = cleanWeek(w);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    // Kept alongside, so core reps and the weeks after it follow on from this one.
    const heavy = r.plan.strength[r.plan.strength.length - 1]?.reps, fast = r.plan.power[r.plan.power.length - 1]?.reps;
    const sr = heavy == null ? null : heavy <= 3 ? 3 : heavy <= 6 ? 5 : 8;
    const prp = fast == null ? null : Math.max(3, Math.min(5, fast));
    const plan = JSON.stringify(r.plan);
    await sql`
      insert into gym_weeks (user_id, week_start, strength_reps, power_reps, off, plan)
      values (${id}, ${ws}, ${sr}, ${prp}, ${!!w.off}, ${plan}::jsonb)
      on conflict (user_id, week_start) do update set strength_reps=${sr}, power_reps=${prp}, off=${!!w.off}, plan=${plan}::jsonb`;
  }
  if (b.clearWeek && DAY.test(b.clearWeek)) await sql`delete from gym_weeks where user_id=${id} and week_start=${b.clearWeek}`;
  if (b.block) {
    const r = cleanBlock(b.block);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    const x = r.block, days = JSON.stringify(x.days);
    if (b.block.id) await sql`update training_blocks set name=${x.name}, start_day=${x.start}, end_day=${x.end}, days=${days}::jsonb where id=${Number(b.block.id)} and user_id=${id}`;
    else await sql`insert into training_blocks (user_id, name, start_day, end_day, days) values (${id}, ${x.name}, ${x.start}, ${x.end}, ${days}::jsonb)`;
  }
  if (b.deleteBlock) await sql`delete from training_blocks where id=${Number(b.deleteBlock)} and user_id=${id}`;
  if (b.waveAnchor && DAY.test(b.waveAnchor)) await sql`update profile set wave_anchor=${weekStart(b.waveAnchor)} where id=${id}`;
  return NextResponse.json(await view(id));
}
