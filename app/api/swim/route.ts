import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { countTraining, readBlocks, readMeets, readOverrides, readProfile, readSwims, todayKey, toSwim } from "@/lib/lane";
import { parseSet } from "@/lib/swimset";
import { swimPlanned, taperCompliance, weekVolumeCheck } from "@/lib/season";
import { itemsOn } from "@/lib/gymweek";
import { addDays } from "@/lib/dates";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Sessions for a range (default: the last 35 days), plus today's phase and taper checks. */
export async function GET(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const u = new URL(req.url).searchParams;
  const today = todayKey();
  const to = DAY.test(u.get("to") ?? "") ? u.get("to")! : today;
  const from = DAY.test(u.get("from") ?? "") ? u.get("from")! : addDays(to, -48);
  const [swims, meets, weeks, blocks, p, wrow] = await Promise.all([
    readSwims(who.id, from, to),
    readMeets(who.id),
    readOverrides(who.id),
    readBlocks(who.id),
    readProfile(who.id),
    sql`select weight_kg from weigh_ins where user_id=${who.id} and weight_kg is not null order by day desc limit 1`,
  ]);
  const daily = new Map<string, number>();
  for (const s of swims) daily.set(s.day, (daily.get(s.day) ?? 0) + s.distance);
  const days = [...daily].map(([day, metres]) => ({ day, metres }));
  return NextResponse.json({
    today,
    weightKg: Number((wrow as any[])[0]?.weight_kg) || 75,
    phase: swimPlanned(today, meets, { weeks, blocks, taper: p.gymTaper }),
    /** The timetable for the week on screen: what each day's swim is meant to be. */
    planned: Object.fromEntries(Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((d) => [d, (itemsOn(d, blocks) ?? []).filter((x) => x.type === "swim").map((x) => ({ half: x.half, label: x.label }))])),
    swims,
    compliance: taperCompliance(days, meets, undefined, { weeks, blocks, taper: p.gymTaper }).filter((r) => r.status !== "n/a"),
    weeks: weekVolumeCheck(days, meets, undefined, { weeks, blocks, taper: p.gymTaper }),
  });
}

/** Save a set (create, or update with `id`). The text is parsed here, once. */
export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  const raw = String(b.raw ?? "").slice(0, 8000);
  if (!raw.trim()) return NextResponse.json({ error: "Empty set" }, { status: 400 });
  const day = DAY.test(b.day ?? "") ? b.day : todayKey();
  const slot = b.slot === "am" ? "am" : "pm";
  const at = typeof b.at === "string" && /^\d{2}:\d{2}$/.test(b.at) ? b.at : null;
  const rpe = Number(b.rpe) >= 1 && Number(b.rpe) <= 10 ? Math.round(Number(b.rpe)) : null;
  const title = String(b.title ?? "").slice(0, 60);
  const source = b.source === "photo" ? "photo" : "text";
  const p = parseSet(raw);
  const dist = Math.round(p.totals.distance), load = Math.round(p.totals.load * 10) / 10, est = Math.round(p.totals.estMinutes);

  let rows: any[];
  if (b.id) {
    rows = (await sql`
      update swim_sessions set day=${day}, slot=${slot}, at_time=${at}, title=${title}, raw=${raw}, distance_m=${dist}, load=${load}, est_min=${est}, rpe=${rpe}, source=${source}
       where id=${Number(b.id)} and user_id=${who.id} returning *`) as any[];
  } else {
    rows = (await sql`
      insert into swim_sessions (user_id, day, slot, at_time, title, raw, distance_m, load, est_min, rpe, source)
      values (${who.id}, ${day}, ${slot}, ${at}, ${title}, ${raw}, ${dist}, ${load}, ${est}, ${rpe}, ${source}) returning *`) as any[];
  }
  // The day plan should know there was a swim, so it gets fuelled.
  await countTraining(who.id, day);
  return NextResponse.json(toSwim(rows[0]));
}

export async function DELETE(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const id = Number(new URL(req.url).searchParams.get("id"));
  await sql`delete from swim_sessions where id=${id} and user_id=${who.id}`;
  return NextResponse.json({ ok: true });
}
