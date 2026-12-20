import { NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { FitdaysError, fitdaysStatus, linkFitdays, syncFitdays, unlinkFitdays } from "@/lib/fitdayscloud";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  return NextResponse.json({ link: await fitdaysStatus(who.id) });
}

/** { email, password, region } links the account; { sync: true } pulls now (throttled unless force). */
export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  try {
    if (b.email) {
      const r = await linkFitdays(who.id, String(b.email).trim(), String(b.password ?? ""));
      return NextResponse.json({ ...r, link: await fitdaysStatus(who.id) });
    }
    const r = await syncFitdays(who.id, { force: !!b.force, history: !!b.history });
    return NextResponse.json(r);
  } catch (e) {
    const msg = e instanceof FitdaysError ? e.message : "Couldn't reach Fitdays.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE() {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  await unlinkFitdays(who.id);
  return NextResponse.json({ ok: true });
}
