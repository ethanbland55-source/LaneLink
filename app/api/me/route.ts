import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { ageOn, growing, readProfile, todayKey } from "@/lib/lane";
import { isOwner } from "@/lib/owner";
import { createApiToken, deleteApiToken, listApiTokens } from "@/lib/devices";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const [p, tokens] = await Promise.all([readProfile(who.id), listApiTokens(who.id)]);
  return NextResponse.json({ profile: p, tokens, owner: isOwner(who.id) });
}

/** The first-time prompts, each shown once. */
const PROMPTS = ["tour", "hidden", "noGym", "swim", "gym", "plan", "season", "meals", "body"];

export async function PUT(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  const id = who.id;
  await sql`insert into profile (id) values (${id}) on conflict (id) do nothing`;
  if (b.setup === true && !isOwner(id)) {
    // Everything the calories are worked out from. All of it, or none.
    const today = todayKey();
    const born = typeof b.dob === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.dob) && !Number.isNaN(Date.parse(b.dob)) ? b.dob : null;
    const age = born ? ageOn(born, today) : 0;
    const error =
      b.sex !== "male" && b.sex !== "female" ? "Pick one, so the maths is right."
      : !born || age < 10 || age > 100 ? "Check your date of birth."
      : !(Number(b.heightCm) > 100 && Number(b.heightCm) < 250) ? "Check your height, in cm."
      : !(Number(b.weightKg) > 30 && Number(b.weightKg) < 250) ? "Check your weight, in kg."
      : null;
    if (error) return NextResponse.json({ error }, { status: 400 });
  }
  if (b.sex === "male" || b.sex === "female") await sql`update profile set sex=${b.sex} where id=${id}`;
  if (typeof b.dob === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.dob)) await sql`update profile set dob=${b.dob} where id=${id}`;
  if (Number(b.heightCm) > 100 && Number(b.heightCm) < 250) await sql`update profile set height_cm=${Number(b.heightCm)} where id=${id}`;
  if (Number(b.weightKg) > 30 && Number(b.weightKg) < 250) await sql`update profile set weight_kg=${Number(b.weightKg)} where id=${id}`;
  if (Number(b.neat) >= 1.1 && Number(b.neat) <= 1.8) await sql`update profile set base_activity=${Number(b.neat)} where id=${id}`;
  if (["perform", "balanced", "lean"].includes(b.focus) && !growing(id, await readProfile(id), todayKey())) await sql`update profile set focus=${b.focus} where id=${id}`;
  if (typeof b.focusAuto === "boolean") await sql`update profile set focus_auto=${b.focusAuto} where id=${id}`;
  if (b.bfTarget === null || (Number(b.bfTarget) >= 4 && Number(b.bfTarget) <= 35))
    await sql`update profile set bf_target_pct=${b.bfTarget === null ? null : Number(b.bfTarget)} where id=${id}`;
  if (typeof b.waveAnchor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.waveAnchor)) await sql`update profile set wave_anchor=${b.waveAnchor} where id=${id}`;
  if (b.resetSteer === true) await sql`update profile set lane_steer=0, lane_steer_on=null where id=${id}`;

  if (b.setup === true && !isOwner(id)) await sql`update profile set setup_done=true where id=${id}`;
  if (b.guide && typeof b.guide === "object") {
    const g = Object.fromEntries(PROMPTS.filter((k) => typeof b.guide[k] === "boolean").map((k) => [k, b.guide[k]]));
    await sql`update profile set guide = guide || ${JSON.stringify(g)}::jsonb where id=${id}`;
  }

  let token: string | null = null;
  if (b.newToken === true) token = await createApiToken(id);
  if (Number(b.deleteToken) > 0) await deleteApiToken(id, Number(b.deleteToken));

  const [p, tokens] = await Promise.all([readProfile(id), listApiTokens(id)]);
  return NextResponse.json({ profile: p, tokens, token });
}
