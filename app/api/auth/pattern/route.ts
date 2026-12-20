import { NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { checkPattern, setPattern } from "@/lib/devices";

export const dynamic = "force-dynamic";

/** Set or change the unlock pattern. Needs a live session (you're already in). */
export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const body = (await req.json().catch(() => ({}))) as any;
  const pattern = checkPattern(body?.pattern);
  if (!pattern) return NextResponse.json({ error: "Join at least 4 dots, each once." }, { status: 400 });
  await setPattern(who.id, pattern);
  return NextResponse.json({ ok: true });
}
