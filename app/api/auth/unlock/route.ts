import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ensureSchema, sql } from "@/lib/db";
import { DEVICE_COOKIE, MAX_FAILS, checkPattern, deviceFromCookie, hasPattern, tryUnlock } from "@/lib/devices";
import { clearDevice, setDevice, setSession } from "@/lib/cookies";

export const dynamic = "force-dynamic";

/** What the lock screen needs to know before you draw: is this a known device, and whose. */
export async function GET() {
  await ensureSchema();
  const jar = await cookies();
  const dev = await deviceFromCookie(jar.get(DEVICE_COOKIE)?.value);
  if (!dev) return NextResponse.json({ device: false });
  const rows = (await sql`select display_name from users where id = ${dev.userId}`) as any[];
  return NextResponse.json({
    device: true,
    name: String(rows[0]?.display_name ?? "").split(/\s+/)[0],
    hasPattern: await hasPattern(dev.userId),
    left: MAX_FAILS - dev.fails,
  });
}

export async function POST(req: Request) {
  await ensureSchema();
  const jar = await cookies();
  const raw = jar.get(DEVICE_COOKIE)?.value;
  const dev = await deviceFromCookie(raw);
  if (!dev) {
    const res = NextResponse.json({ error: "This device isn't trusted any more.", revoked: true }, { status: 401 });
    clearDevice(res);
    return res;
  }
  const body = (await req.json().catch(() => ({}))) as any;
  const pattern = checkPattern(body?.pattern);
  if (!pattern) return NextResponse.json({ error: "Join at least 4 dots." }, { status: 400 });

  const r = await tryUnlock(dev, pattern);
  if (r.ok) {
    const res = NextResponse.json({ ok: true, device: raw });
    await setSession(res, r.userId);
    setDevice(res, raw!); // refresh the 400-day clock
    return res;
  }
  const res = NextResponse.json(
    { error: r.revoked ? "Too many tries — sign in with your password." : "Not that one.", revoked: r.revoked, left: r.left },
    { status: 401 }
  );
  if (r.revoked) clearDevice(res);
  return res;
}

/**
 * Put the device cookie back from the page's own backup copy. iOS can drop
 * cookies (private tabs, in-app browsers, storage clean-ups) while the page's
 * storage survives; without this every open would need the password again.
 */
export async function PUT(req: Request) {
  await ensureSchema();
  const body = (await req.json().catch(() => ({}))) as any;
  const dev = await deviceFromCookie(typeof body?.device === "string" ? body.device : null);
  if (!dev) return NextResponse.json({ ok: false }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  setDevice(res, body.device);
  return res;
}
