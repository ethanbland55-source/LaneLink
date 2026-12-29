import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { usingDefaults } from "@/lib/auth";
import { accountById, changePassword, inviteCode, listAccounts, renameAccount, signIn, signUp } from "@/lib/accounts";
import { ensureSchema } from "@/lib/db";
import { isOwner } from "@/lib/owner";
import { currentUser } from "@/lib/session";
import {
  DEVICE_COOKIE,
  deviceFromCookie,
  deviceLabel,
  enrolDevice,
  hasPattern,
  listDevices,
  lockMinutes,
  revokeDevice,
} from "@/lib/devices";
import { clearDevice, clearSession, setDevice, setSession } from "@/lib/cookies";

export const dynamic = "force-dynamic";

/**
 * The door. Outside the middleware, so for a stranger it does exactly two
 * things: check a password (which also enrols this device), or make an account.
 */

export async function GET() {
  await ensureSchema();
  try {
    const id = await currentUser();
    if (id == null) return NextResponse.json({ me: null });
    const [me, all, pattern, lock, devices] = await Promise.all([
      accountById(id),
      listAccounts(),
      hasPattern(id),
      lockMinutes(id),
      listDevices(id),
    ]);
    const jar = await cookies();
    const here = await deviceFromCookie(jar.get(DEVICE_COOKIE)?.value);
    return NextResponse.json({
      me,
      others: Math.max(0, all.length - 1),
      hasPattern: pattern,
      lockMinutes: lock,
      devices: devices.map((d) => ({ ...d, current: d.id === here?.id })),
      weakSecret: usingDefaults(),
      owner: isOwner(id),
      invite: isOwner(id) ? await inviteCode() : null,
    });
  } catch {
    return NextResponse.json({ me: null });
  }
}

export async function POST(req: Request) {
  await ensureSchema();
  const body = (await req.json().catch(() => ({}))) as any;
  const label = deviceLabel(req.headers.get("user-agent"));

  let userId: number;
  if (body?.action === "signup") {
    const made = await signUp(body.user, body.password, body.display_name, body.invite);
    if ("error" in made) return NextResponse.json({ error: made.error }, { status: 400 });
    userId = made.account.id;
  } else {
    const account = await signIn(body?.user, body?.password);
    if (!account) return NextResponse.json({ error: "That's not right." }, { status: 401 });
    userId = account.id;
  }

  // Re-use this phone's existing device if it still has one, instead of piling up new ones.
  const jar = await cookies();
  const known = await deviceFromCookie(body?.device ?? jar.get(DEVICE_COOKIE)?.value).catch(() => null);
  const deviceKey = known && known.userId === userId ? String(body?.device ?? jar.get(DEVICE_COOKIE)?.value) : await enrolDevice(userId, label);
  const res = NextResponse.json({ ok: true, needsPattern: !(await hasPattern(userId)), device: deviceKey });
  await setSession(res, userId);
  setDevice(res, deviceKey);
  return res;
}

/** Change password, display name or lock delay. */
export async function PUT(req: Request) {
  await ensureSchema();
  const id = await currentUser();
  if (id == null) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as any;

  if (typeof body?.display_name === "string") await renameAccount(id, body.display_name);
  if (body?.lock_minutes != null) {
    const m = Math.max(0, Math.min(24 * 60, Math.round(Number(body.lock_minutes) || 0)));
    const { sql } = await import("@/lib/db");
    await sql`update users set lock_minutes = ${m} where id = ${id}`;
  }
  if (body?.new_invite === true && isOwner(id)) await inviteCode(true);
  if (typeof body?.revoke_device === "string") await revokeDevice(id, body.revoke_device);
  if (body?.password != null) {
    const done = await changePassword(id, body.current, body.password);
    if ("error" in done) return NextResponse.json({ error: done.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

/**
 * Lock (default): drop the session, keep the device — next open asks for the pattern.
 * `?forget=1`: also forget this device, so the next open needs the password.
 */
export async function DELETE(req: Request) {
  const forget = new URL(req.url).searchParams.get("forget") === "1";
  const res = NextResponse.json({ ok: true });
  clearSession(res);
  if (forget) {
    const jar = await cookies();
    const dev = await deviceFromCookie(jar.get(DEVICE_COOKIE)?.value).catch(() => null);
    if (dev) await revokeDevice(dev.userId, dev.id);
    clearDevice(res);
  }
  return res;
}
