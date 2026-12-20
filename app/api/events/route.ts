import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { iso } from "@/lib/lane";

export const dynamic = "force-dynamic";

/** "1:02.34" / "62.34" / "1.02.34" → ms. */
function parseTime(t: unknown): number | null {
  const s = String(t ?? "").trim().replace(/\s/g, "");
  const m = /^(?:(\d{1,2})[:.])?(\d{1,2})[.:](\d{1,2})$/.exec(s) ?? /^(\d{1,3})$/.exec(s);
  if (!m) return null;
  if (m.length === 2) return Number(m[1]) * 1000;
  const min = Number(m[1] ?? 0), sec = Number(m[2]), cs = Number(m[3].padEnd(2, "0"));
  if (sec >= 60) return null;
  return (min * 60 + sec) * 1000 + cs * 10;
}

async function view(userId: number) {
  const events = (await sql`select * from swim_events where user_id=${userId} order by sort_order, id`) as any[];
  const results = (await sql`select r.*, m.name as meet_name from swim_results r left join meets m on m.id = r.meet_id where r.user_id=${userId} order by r.day desc`) as any[];
  return {
    events: events.map((e) => {
      const rs = results.filter((r) => Number(r.event_id) === Number(e.id));
      const pb = rs.length ? Math.min(...rs.map((r) => Number(r.time_ms))) : null;
      return { id: Number(e.id), event: String(e.event), course: String(e.course), targetMs: e.target_ms == null ? null : Number(e.target_ms), pbMs: pb };
    }),
    results: results.map((r) => ({
      id: Number(r.id),
      eventId: Number(r.event_id),
      meetId: r.meet_id == null ? null : Number(r.meet_id),
      meetName: r.meet_name ?? null,
      day: iso(r.day),
      timeMs: Number(r.time_ms),
      round: r.round ?? null,
    })),
  };
}

export async function GET() {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  return NextResponse.json(await view(who.id));
}

export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  const id = who.id;
  if (b.event) {
    const name = String(b.event.event ?? "").trim().slice(0, 40);
    if (!name) return NextResponse.json({ error: "Event name please." }, { status: 400 });
    const course = b.event.course === "SC" ? "SC" : "LC";
    const target = b.event.target ? parseTime(b.event.target) : null;
    if (b.event.id) await sql`update swim_events set event=${name}, course=${course}, target_ms=${target} where id=${Number(b.event.id)} and user_id=${id}`;
    else await sql`insert into swim_events (user_id, event, course, target_ms, sort_order) values (${id}, ${name}, ${course}, ${target}, coalesce((select max(sort_order)+1 from swim_events where user_id=${id}),0))`;
  }
  if (b.deleteEvent) {
    await sql`delete from swim_results where event_id=${Number(b.deleteEvent)} and user_id=${id}`;
    await sql`delete from swim_events where id=${Number(b.deleteEvent)} and user_id=${id}`;
  }
  if (b.result) {
    const ms = parseTime(b.result.time);
    if (!ms || !/^\d{4}-\d{2}-\d{2}$/.test(b.result.day ?? "")) return NextResponse.json({ error: "Time like 58.32 or 2:04.10" }, { status: 400 });
    await sql`insert into swim_results (user_id, meet_id, event_id, day, time_ms, round)
      values (${id}, ${b.result.meetId ? Number(b.result.meetId) : null}, ${Number(b.result.eventId)}, ${b.result.day}, ${ms}, ${b.result.round ?? null})`;
  }
  if (b.deleteResult) await sql`delete from swim_results where id=${Number(b.deleteResult)} and user_id=${id}`;
  return NextResponse.json(await view(id));
}
