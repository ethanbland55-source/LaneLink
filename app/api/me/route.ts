import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { readProfile } from "@/lib/lane";
import { createApiToken, deleteApiToken, listApiTokens } from "@/lib/devices";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const [p, tokens] = await Promise.all([readProfile(who.id), listApiTokens(who.id)]);
  return NextResponse.json({ profile: p, tokens });
}

export async function PUT(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  const id = who.id;
  await sql`insert into profile (id) values (${id}) on conflict (id) do nothing`;
  if (b.sex === "male" || b.sex === "female") await sql`update profile set sex=${b.sex} where id=${id}`;
  if (typeof b.dob === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.dob)) await sql`update profile set dob=${b.dob} where id=${id}`;
  if (Number(b.heightCm) > 100 && Number(b.heightCm) < 250) await sql`update profile set height_cm=${Number(b.heightCm)} where id=${id}`;
  if (Number(b.weightKg) > 30 && Number(b.weightKg) < 250) await sql`update profile set weight_kg=${Number(b.weightKg)} where id=${id}`;
  if (Number(b.neat) >= 1.1 && Number(b.neat) <= 1.8) await sql`update profile set base_activity=${Number(b.neat)} where id=${id}`;
  if (["perform", "balanced", "lean"].includes(b.focus)) await sql`update profile set focus=${b.focus} where id=${id}`;
  if (typeof b.focusAuto === "boolean") await sql`update profile set focus_auto=${b.focusAuto} where id=${id}`;
  if (b.bfTarget === null || (Number(b.bfTarget) >= 4 && Number(b.bfTarget) <= 35))
    await sql`update profile set bf_target_pct=${b.bfTarget === null ? null : Number(b.bfTarget)} where id=${id}`;
  if (typeof b.waveAnchor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.waveAnchor)) await sql`update profile set wave_anchor=${b.waveAnchor} where id=${id}`;
  if (b.resetSteer === true) await sql`update profile set lane_steer=0, lane_steer_on=null where id=${id}`;

  let token: string | null = null;
  if (b.newToken === true) token = await createApiToken(id);
  if (Number(b.deleteToken) > 0) await deleteApiToken(id, Number(b.deleteToken));

  const [p, tokens] = await Promise.all([readProfile(id), listApiTokens(id)]);
  return NextResponse.json({ profile: p, tokens, token });
}
