import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { userForToken } from "@/lib/devices";
import { todayKey } from "@/lib/lane";

export const dynamic = "force-dynamic";

/**
 * Readings in from the iPhone Shortcut.
 *
 * Fitdays writes each weigh-in to Apple Health. A personal automation on the
 * phone ("When Fitdays is closed → run Shortcut") reads the latest Weight and
 * Body Fat Percentage samples from Health and POSTs them here with your token.
 * Nothing to type, nothing to remember.
 *
 *   POST /api/ingest
 *   Authorization: Bearer lane_…
 *   { "weight": 76.3, "bodyFat": 12.1, "date": "2026-12-20", "time": "07:42" }
 *
 * Body fat may arrive as a fraction (0.121) — Health stores it that way — or a
 * percentage; both work. Only the fields sent are written, so a weight-only
 * morning never clears a scan typed in earlier the same day.
 */
export async function POST(req: Request) {
  await ensureSchema();
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "").trim() || new URL(req.url).searchParams.get("token");
  const userId = await userForToken(token);
  if (!userId) return NextResponse.json({ error: "Bad token" }, { status: 401 });

  const b = (await req.json().catch(() => ({}))) as any;
  const num = (v: unknown) => {
    const n = Number(String(v ?? "").replace(",", ".").replace(/[^\d.]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  let weight = num(b.weight ?? b.weight_kg);
  if (weight != null && weight > 250) weight = null;
  let bf = num(b.bodyFat ?? b.bf_pct ?? b.body_fat);
  if (bf != null && bf < 1) bf = bf * 100;
  if (bf != null && (bf < 3 || bf > 60)) bf = null;
  const day = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(b.date) ? b.date.slice(0, 10) : todayKey();
  const tm = typeof b.time === "string" ? /(\d{1,2}):(\d{2})/.exec(b.time) : null;
  const at = tm ? `${tm[1].padStart(2, "0")}:${tm[2]}` : null;

  if (weight == null && bf == null) return NextResponse.json({ error: "No weight or body fat in the request" }, { status: 400 });

  await sql`
    insert into weigh_ins (user_id, day, weight_kg, at_time, tag, bf_pct, bf_method)
    values (${userId}, ${day}, ${weight}, ${at}, 'morning', ${bf}, ${bf != null ? "scan" : null})
    on conflict (user_id, day) do update set
      weight_kg = coalesce(${weight}, weigh_ins.weight_kg),
      at_time   = coalesce(${at}, weigh_ins.at_time),
      bf_pct    = coalesce(${bf}, weigh_ins.bf_pct),
      bf_method = case when ${bf}::numeric is not null then 'scan' else weigh_ins.bf_method end`;

  return NextResponse.json({ ok: true, day, weight, bodyFat: bf });
}
