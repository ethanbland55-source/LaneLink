import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_MAX_AGE, issueSession } from "./auth";
import { DEVICE_COOKIE, DEVICE_MAX_AGE } from "./devices";

const secure = process.env.NODE_ENV === "production";

/**
 * The session is a persistent cookie now (it used to vanish with the app).
 * An iOS home-screen app that gets killed in the background would otherwise
 * drop you back to a full password; the lock in the client and the signed
 * twelve-hour expiry are what keep it short-lived.
 */
export async function setSession(res: NextResponse, userId: number) {
  res.cookies.set(SESSION_COOKIE, await issueSession(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export function clearSession(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
}

export function setDevice(res: NextResponse, value: string) {
  res.cookies.set(DEVICE_COOKIE, value, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: DEVICE_MAX_AGE });
}

export function clearDevice(res: NextResponse) {
  res.cookies.set(DEVICE_COOKIE, "", { path: "/", maxAge: 0 });
}
