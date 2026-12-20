/**
 * Trusted devices and the unlock pattern.
 *
 * Getting in used to mean a username and password every time the app had
 * been away for ten minutes, typed on a phone, through an iOS autofill that
 * often didn't fire. Now it is two things you already have:
 *
 *  1. **This device.** Signing in with the password once enrols the phone (or
 *     laptop): it is given a long random secret in an http-only cookie. Only a
 *     hash of the secret is stored, so the database alone can't open anything.
 *  2. **Your pattern.** A shape drawn across a 3×3 grid of dots. Stored the
 *     same way as a password (PBKDF2, per-account salt).
 *
 * Both are needed: the pattern on another phone is useless, and the phone
 * without the pattern is useless. That is a genuine second factor, which the
 * old password-only door was not.
 *
 * Five wrong patterns in a row revoke the device outright — it has to be
 * re-enrolled with the password. A 4+ dot pattern has ~389,000 possibilities,
 * so five guesses is a 1-in-78,000 chance for someone holding your unlocked
 * phone, and they get exactly one go at it.
 */

import { sql } from "./db";
import { hashPassword, newSalt, passwordMatches } from "./auth";

export const DEVICE_COOKIE = "lane_device";
/** 400 days: the most a browser will honour. Re-set on every unlock, so it never lapses in use. */
export const DEVICE_MAX_AGE = 60 * 60 * 24 * 400;
export const MAX_FAILS = 5;

function randomHex(bytes: number): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** A short human label from the user agent, for the devices list. */
export function deviceLabel(ua: string | null): string {
  const u = ua ?? "";
  if (/iPhone/.test(u)) return "iPhone";
  if (/iPad/.test(u)) return "iPad";
  if (/Android/.test(u)) return "Android";
  if (/Macintosh/.test(u)) return "Mac";
  if (/Windows/.test(u)) return "Windows PC";
  return "Browser";
}

/** Enrol a device. Returns the cookie value. */
export async function enrolDevice(userId: number, label: string): Promise<string> {
  const id = randomHex(12);
  const secret = randomHex(32);
  await sql`
    insert into devices (id, user_id, secret_hash, label, last_seen)
    values (${id}, ${userId}, ${await sha256(secret)}, ${label}, now())`;
  return `${id}.${secret}`;
}

export type DeviceRow = { id: string; userId: number; label: string; fails: number };

/** The live device a cookie belongs to, or null if unknown, revoked or forged. */
export async function deviceFromCookie(value: string | undefined | null): Promise<DeviceRow | null> {
  if (!value) return null;
  const [id, secret] = value.split(".");
  if (!id || !secret || !/^[0-9a-f]{24}$/.test(id) || !/^[0-9a-f]{64}$/.test(secret)) return null;
  const rows = (await sql`
    select id, user_id, secret_hash, label, fails, revoked_at from devices where id = ${id}`) as any[];
  const r = rows[0];
  if (!r || r.revoked_at) return null;
  if ((await sha256(secret)) !== String(r.secret_hash)) return null;
  return { id: String(r.id), userId: Number(r.user_id), label: String(r.label), fails: Number(r.fails) };
}

/** A pattern is a sequence of distinct dot indices 0–8, at least 4 long. */
export function checkPattern(p: unknown): string | null {
  if (!Array.isArray(p)) return null;
  if (p.length < 4 || p.length > 9) return null;
  if (!p.every((x) => Number.isInteger(x) && x >= 0 && x <= 8)) return null;
  if (new Set(p).size !== p.length) return null;
  return p.join("-");
}

export async function hasPattern(userId: number): Promise<boolean> {
  const rows = (await sql`select pattern_hash from users where id = ${userId}`) as any[];
  return !!rows[0]?.pattern_hash;
}

export async function setPattern(userId: number, pattern: string): Promise<void> {
  const salt = newSalt();
  const hash = await hashPassword(`pattern:${pattern}`, salt);
  await sql`update users set pattern_hash = ${hash}, pattern_salt = ${salt} where id = ${userId}`;
}

export type UnlockResult =
  | { ok: true; userId: number }
  | { ok: false; revoked: boolean; left: number };

export async function tryUnlock(dev: DeviceRow, pattern: string): Promise<UnlockResult> {
  const rows = (await sql`select pattern_hash, pattern_salt from users where id = ${dev.userId}`) as any[];
  const u = rows[0];
  const good =
    !!u?.pattern_hash && (await passwordMatches(`pattern:${pattern}`, String(u.pattern_salt), String(u.pattern_hash)));
  if (good) {
    await sql`update devices set fails = 0, last_seen = now() where id = ${dev.id}`;
    await sql`update users set last_seen = now() where id = ${dev.userId}`;
    return { ok: true, userId: dev.userId };
  }
  const fails = dev.fails + 1;
  if (fails >= MAX_FAILS) {
    await sql`update devices set fails = ${fails}, revoked_at = now() where id = ${dev.id}`;
    return { ok: false, revoked: true, left: 0 };
  }
  await sql`update devices set fails = ${fails} where id = ${dev.id}`;
  return { ok: false, revoked: false, left: MAX_FAILS - fails };
}

export async function revokeDevice(userId: number, id: string): Promise<void> {
  await sql`update devices set revoked_at = now() where id = ${id} and user_id = ${userId}`;
}

export async function listDevices(userId: number) {
  const rows = (await sql`
    select id, label, created_at, last_seen from devices
     where user_id = ${userId} and revoked_at is null order by last_seen desc nulls last`) as any[];
  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    created: String(r.created_at),
    lastSeen: r.last_seen ? String(r.last_seen) : null,
  }));
}

export async function lockMinutes(userId: number): Promise<number> {
  const rows = (await sql`select lock_minutes from users where id = ${userId}`) as any[];
  return Number(rows[0]?.lock_minutes ?? 30);
}

/* ---------------- API tokens for the Shortcut ------------------------ */

export async function createApiToken(userId: number, label = "Shortcut"): Promise<string> {
  const token = `lane_${randomHex(24)}`;
  await sql`insert into api_tokens (user_id, token_hash, label) values (${userId}, ${await sha256(token)}, ${label})`;
  return token;
}

export async function userForToken(token: string | null): Promise<number | null> {
  if (!token || !/^lane_[0-9a-f]{48}$/.test(token)) return null;
  const rows = (await sql`select id, user_id from api_tokens where token_hash = ${await sha256(token)}`) as any[];
  if (!rows[0]) return null;
  await sql`update api_tokens set last_used = now() where id = ${rows[0].id}`;
  return Number(rows[0].user_id);
}

export async function listApiTokens(userId: number) {
  const rows = (await sql`select id, label, created_at, last_used from api_tokens where user_id = ${userId} order by id`) as any[];
  return rows.map((r) => ({ id: Number(r.id), label: String(r.label), created: String(r.created_at), lastUsed: r.last_used ? String(r.last_used) : null }));
}

export async function deleteApiToken(userId: number, id: number) {
  await sql`delete from api_tokens where id = ${id} and user_id = ${userId}`;
}
