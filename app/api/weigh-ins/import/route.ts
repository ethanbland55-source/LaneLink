import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { deriveMissing } from "@/lib/fitdayscloud";
import type { ExportRow } from "@/lib/fitdaysexport";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const KEYS = ["weight_kg", "bf_pct", "muscle_kg", "skeletal_pct", "bone_kg", "protein_pct", "water_pct", "subq_fat_pct", "visceral_fat", "body_age", "bmr_kcal"] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Real values from a Fitdays export. Per day, the reading matching the saved
 * weigh-in time is used (else the first of the day); its values replace
 * anything Lane had worked out, then the worked-out ones are re-learned.
 */
export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as { rows?: ExportRow[] };
  const rows = (b.rows ?? []).filter((r) => r && DAY.test(r.day) && r.fields && Number(r.fields.weight_kg) > 30).slice(0, 2000);
  const byDay = new Map<string, ExportRow[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);

  let updated = 0, added = 0;
  for (const [day, list] of byDay) {
    const cur = ((await sql`select at_time, derived from weigh_ins where user_id=${who.id} and day=${day}`) as any[])[0];
    list.sort((a, c) => (a.time ?? "99") < (c.time ?? "99") ? -1 : 1);
    const r = list.find((x) => cur?.at_time && x.time === cur.at_time) ?? list[0];
    const f: Record<string, number | null> = {};
    for (const k of KEYS) f[k] = Number.isFinite(Number(r.fields[k])) && Number(r.fields[k]) > 0 ? Number(r.fields[k]) : null;
    const set = KEYS.filter((k) => f[k] != null) as string[];
    const derived = ((cur?.derived as string[]) ?? []).filter((k) => !set.includes(k));
    if (!cur) {
      await sql`insert into weigh_ins (user_id, day, weight_kg, at_time, tag, bf_pct, bf_method, muscle_kg, skeletal_pct, bone_kg, protein_pct, water_pct,
          subq_fat_pct, visceral_fat, body_age, bmr_kcal)
        values (${who.id}, ${day}, ${f.weight_kg}, ${r.time}, 'morning', ${f.bf_pct}, ${f.bf_pct != null ? "scan" : null}, ${f.muscle_kg}, ${f.skeletal_pct},
          ${f.bone_kg}, ${f.protein_pct}, ${f.water_pct}, ${f.subq_fat_pct}, ${f.visceral_fat}, ${f.body_age}, ${f.bmr_kcal})`;
      added++;
    } else {
      await sql`update weigh_ins set
          weight_kg = coalesce(${f.weight_kg}, weight_kg), at_time = coalesce(at_time, ${r.time}),
          bf_pct = coalesce(${f.bf_pct}, bf_pct), bf_method = case when ${f.bf_pct}::numeric is not null then 'scan' else bf_method end,
          muscle_kg = coalesce(${f.muscle_kg}, muscle_kg), skeletal_pct = coalesce(${f.skeletal_pct}, skeletal_pct),
          bone_kg = coalesce(${f.bone_kg}, bone_kg), protein_pct = coalesce(${f.protein_pct}, protein_pct), water_pct = coalesce(${f.water_pct}, water_pct),
          subq_fat_pct = coalesce(${f.subq_fat_pct}, subq_fat_pct), visceral_fat = coalesce(${f.visceral_fat}, visceral_fat),
          body_age = coalesce(${f.body_age}, body_age), bmr_kcal = coalesce(${f.bmr_kcal}, bmr_kcal),
          derived = ${derived}::text[]
        where user_id=${who.id} and day=${day}`;
      updated++;
    }
  }
  await deriveMissing(who.id);
  return NextResponse.json({ ok: true, days: byDay.size, updated, added });
}
