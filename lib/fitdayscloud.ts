/**
 * Fitdays cloud link.
 *
 * The scale talks Bluetooth to the Fitdays app, the app uploads every
 * measurement to Fitdays' servers, and those servers keep the whole analysis —
 * body fat, muscle, water, visceral, BMR and the per-limb segments. So instead
 * of the phone, Lane signs in to the same account the Fitdays app uses and
 * reads the records from there.
 *
 * This is Fitdays' private app API (the "Fitdays2" app's v2 endpoints, as
 * documented by the open-source fitdays-mcp-go project). It isn't published,
 * so it can change; everything here is defensive and every raw record is kept
 * so a format change never loses data.
 *
 * Only the two password digests Fitdays' own login sends are stored (MD5-based,
 * which is what the app itself transmits), encrypted with AUTH_SECRET.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { sql } from "./db";
import { DERIVED, fill, learn } from "./derive";

const APP = "Fitdays2";
const APP_VER = "2.0.3";

export type Region = "eu" | "us" | "cn";
const BASE: Record<Region, string> = {
  eu: "https://eu-api.fitdays.com",
  us: "https://us-api.fitdays.com",
  cn: "https://cn-api.fitdays.com",
};

const md5U = (s: string) => createHash("md5").update(s, "utf8").digest("hex").toUpperCase();
export const passwordDigests = (pw: string) => ({ passwordHash: md5U(md5U(pw)), passwordHashV1: md5U(md5U(pw + "hx")) });

/* ---------------- secret box -------------------------------------- */

function key() {
  return createHash("sha256").update("fitdays:" + (process.env.AUTH_SECRET || "meal-hub-unset-secret")).digest();
}
function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}
function open(box: string) {
  const [iv, tag, enc] = box.split(".").map((s) => Buffer.from(s, "base64"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

/* ---------------- HTTP --------------------------------------------- */

type Env = { code?: unknown; msg?: string; message?: string; data?: any };

async function call(region: Region, path: string, body: unknown, clientId: string, token?: string | null) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Wl-App": APP,
    "X-Wl-App-Ver": APP_VER,
    "X-Wl-App-Package": "cn.fitdays.fitdays",
    "X-Wl-Device-Os": "android",
    "X-Wl-Device-Model": "AndroidSDKbuiltforarm64-6.0",
    "X-Wl-Country": region === "cn" ? "CN" : "US",
    "X-Wl-Language": region === "cn" ? "zh" : "en",
    "X-Wl-Timezone": "UTC",
    "X-Wl-Client-Id": clientId,
    "User-Agent": `Fitdays/${APP_VER}`,
  };
  if (token) headers["X-Access-Token"] = token;
  const res = await fetch(BASE[region] + path, { method: "POST", headers, body: JSON.stringify(body), cache: "no-store" });
  const j = (await res.json().catch(() => null)) as Env | null;
  if (!j) throw new FitdaysError(`Fitdays answered ${res.status}`);
  const code = Number(j.code);
  if (code !== 0 && code !== 200) throw new FitdaysError(explain(code, j.msg || j.message), code);
  return j.data ?? {};
}

function explain(code: number, msg?: string) {
  if (code === 20001) return "No Fitdays account with that email.";
  if (msg && /^[\x20-\x7E]+$/.test(msg)) return msg;
  if (msg && /密码/.test(msg)) return "Wrong Fitdays password.";
  return `Fitdays turned the sign-in down (${code}).`;
}

export class FitdaysError extends Error {
  constructor(msg: string, public code?: number) {
    super(msg);
  }
}

const str = (...v: unknown[]) => v.find((x) => typeof x === "string" && x) as string | undefined;

async function login(region: Region, identifier: string, digests: { passwordHash: string; passwordHashV1: string }, clientId: string) {
  const data = await call(region, "/api/app/account/login", { type: 1, credentials: { identifier, ...digests } }, clientId);
  const access = data.accessInfo ?? data.access ?? data;
  const token = str(access.accessToken, access.access_token, access.token, data.accessToken, data.token);
  if (!token) throw new FitdaysError("Signed in but Fitdays sent no token");
  return token;
}

function rows(data: any): any[] {
  for (const k of ["list", "records", "items", "data"]) if (Array.isArray(data?.[k])) return data[k];
  return Array.isArray(data) ? data : [];
}

async function records(region: Region, clientId: string, token: string, maxPages = 4): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await call(
      region,
      "/api/app/module/weight/measureRecord/getList",
      { where: {}, orderBy: { dataAt: "desc" }, page: { current: page, size: 200 } },
      clientId,
      token,
    );
    const r = rows(data);
    out.push(...r);
    const pages = Number(data?.page?.pages ?? data?.page?.totalPages ?? 0);
    if (r.length < 200 || (pages && page >= pages)) break;
  }
  // Second pass for the full analysis (composition + segments) by record id.
  const ids = out.map((r) => r.recordId ?? r.dataId ?? r.id).filter((x) => x != null);
  if (ids.length) {
    try {
      const det = rows(
        await call(region, "/api/app/module/weight/measureRecord/getList", { where: { recordIds: ids }, orderBy: { dataAt: "desc" }, page: { current: 1, size: 10000 } }, clientId, token),
      );
      const byId = new Map(det.map((d) => [String(d.recordId ?? d.dataId ?? d.id), d]));
      return out.map((r) => ({ ...r, ...(byId.get(String(r.recordId ?? r.dataId ?? r.id)) ?? {}) }));
    } catch {
      /* fall back to list rows */
    }
  }
  return out;
}

async function analysis(region: Region, clientId: string, token: string, recordId: string): Promise<any | false | null> {
  try {
    const d = await call(region, "/api/app/module/weight/measureRecord/analysis", { recordId }, clientId, token);
    if (d?.rawData && typeof d.rawData === "object") return d.rawData;
    return d?.status === 0 ? null : false; // 0 = still being worked out: try again next sync
  } catch {
    return false;
  }
}

/* ---------------- mapping ------------------------------------------ */

const isNum = (v: unknown) => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v)));

function pick(row: any, keys: string[]): number | null {
  const comp = row.bodyComposition ?? row.bodyCompositionInfo ?? row.body_composition ?? {};
  for (const src of [row, comp]) for (const k of keys) if (isNum(src?.[k]) && Number(src[k]) !== 0) return Number(src[k]);
  return null;
}

function when(row: any): Date | null {
  for (const k of ["measureTime", "measure_time", "measuredTime", "dataAt", "data_at", "createdAt", "time"]) {
    const v = row[k];
    if (v == null || v === "") continue;
    if (isNum(v)) {
      const n = Number(v);
      return new Date(n > 1e12 ? n : n * 1000);
    }
    const d = new Date(String(v));
    if (!isNaN(+d)) return d;
  }
  return null;
}

/** Find every numeric leaf under segment-ish objects, flattened as path → value. */
function segLeaves(row: any): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (o: any, path: string, depth: number) => {
    if (!o || typeof o !== "object" || depth > 4) return;
    for (const [k, v] of Object.entries(o)) {
      const p = path ? `${path}.${k}` : k;
      if (isNum(v)) out[p.toLowerCase()] = Number(v);
      else walk(v, p, depth + 1);
    }
  };
  const comp = row.bodyComposition ?? row.bodyCompositionInfo ?? row.body_composition ?? {};
  for (const src of [row, comp])
    for (const k of ["segment", "segments", "segmentInfo", "bodySegment", "bodySegments", "segmental"]) if (src?.[k]) walk(src[k], "", 0);
  return out;
}

const PART: Record<"la" | "ra" | "tr" | "ll" | "rl", RegExp> = {
  la: /(left|l)[._ ]?(arm|hand|upper)|arm[._ ]?(left|l)\b|leftarm/,
  ra: /(right|r)[._ ]?(arm|hand|upper)|arm[._ ]?(right|r)\b|rightarm/,
  tr: /trunk|torso|body(?!fat)/,
  ll: /(left|l)[._ ]?(leg|foot|lower)|leg[._ ]?(left|l)\b|leftleg/,
  rl: /(right|r)[._ ]?(leg|foot|lower)|leg[._ ]?(right|r)\b|rightleg/,
};

function segment(leaves: Record<string, number>, part: keyof typeof PART, kind: "muscle" | "fat"): number | null {
  const want = kind === "muscle" ? /muscle|mus\b|lean/ : /fat/;
  const pct = /percent|pct|rate|ratio|%/;
  for (const [k, v] of Object.entries(leaves)) {
    if (!PART[part].test(k.replace(/\s/g, "")) || !want.test(k) || pct.test(k)) continue;
    if (kind === "muscle" && /fat/.test(k)) continue;
    if (v > 0 && v < 80) return Math.round(v * 100) / 100;
  }
  return null;
}

export type Reading = {
  recordId: string;
  at: Date;
  weight: number | null;
  fields: Record<string, number | null>;
  weightOnly: boolean;
};

export function toReading(row: any): Reading | null {
  const at = when(row);
  const id = row.recordId ?? row.dataId ?? row.id;
  if (!at || id == null) return null;
  let weight = pick(row, ["weight", "weightKg", "weight_kg"]);
  if (weight == null) {
    const g = pick(row, ["weightG", "weight_g"]);
    if (g != null) weight = g / 1000;
  }
  if (weight != null && weight > 300) weight = weight / 100; // some backends send 7630 for 76.30
  if (weight != null) weight = Math.round(weight * 10) / 10;
  const bf = pick(row, ["bodyFat", "bodyFatPercent", "bodyFatPct", "pbf", "bfr"]);
  const muscleKg = pick(row, ["muscleMass", "muscleMassKg", "muscleKg"]);
  const musclePct = pick(row, ["muscle", "musclePercent", "musclePct", "rom"]);
  const leaves = segLeaves(row);
  const f: Record<string, number | null> = {
    bf_pct: bf,
    muscle_kg: muscleKg ?? (musclePct != null && weight ? Math.round(weight * musclePct) / 100 : null),
    water_pct: pick(row, ["water", "bodyWaterPercent", "waterPercent", "moisturePercent", "vwc"]),
    bone_kg: pick(row, ["boneMass", "boneMassKg", "bone", "bm"]),
    visceral_fat: pick(row, ["visceralFat", "visceralFatLevel", "uvi"]),
    subq_fat_pct: pick(row, ["subcutaneousFat", "subcutaneousFatPercent", "subcutaneousFatPct"]),
    skeletal_pct: pick(row, ["skeletalMuscle", "skeletalMusclePercent", "smmPercent", "smPercent"]),
    protein_pct: pick(row, ["protein", "proteinPercent", "proteinPct", "pp"]),
    bmr_kcal: pick(row, ["bmr", "BMR"]),
    body_age: pick(row, ["physicalAge", "bodyAge", "bodyage"]),
  };
  for (const p of ["la", "ra", "tr", "ll", "rl"] as const) {
    f[`seg_${p}_muscle_kg`] = segment(leaves, p, "muscle");
    f[`seg_${p}_fat_kg`] = segment(leaves, p, "fat");
  }
  // The per-reading analysis (fetched separately, kept on the raw row as _analysis).
  const an = row._analysis;
  if (an && typeof an === "object") {
    const comp: any[] = Array.isArray(an.composition) ? an.composition : [];
    const c = (re: RegExp) => comp.find((x) => re.test(String(x?.name ?? "")));
    const num = (v: unknown) => (isNum(v) ? Number(v) : null);
    const fat = c(/body\s*fat/i), mus = c(/^muscle/i), skel = c(/skeletal/i), wat = c(/water/i), pro = c(/protein/i), min = c(/mineral|bone/i);
    f.bf_pct ??= num(fat?.percent);
    f.muscle_kg ??= num(mus?.valueKg);
    if (f.skeletal_pct == null && num(skel?.valueKg) != null && weight) f.skeletal_pct = Math.round((num(skel.valueKg)! / weight) * 1000) / 10;
    f.water_pct ??= num(wat?.percent);
    f.protein_pct ??= num(pro?.percent);
    f.bone_kg ??= num(min?.valueKg) ?? num(an.healthDimensions?.bone?.value);
    f.body_age ??= num(an.healthDimensions?.bodyAge?.value);
    f.bf_pct ??= num(an.healthDimensions?.bodyFat?.value);
  }
  const weightOnly = !!row.isWeightOnly || (f.bf_pct == null && pick(row, ["impedance", "imps", "adc"]) == null);
  return { recordId: String(id), at, weight, fields: f, weightOnly };
}

/** Which person on the Fitdays account is you: the one named like you, else the account owner. */
async function whoAmI(region: Region, clientId: string, token: string, userId: number): Promise<string | null> {
  const d = await call(region, "/api/app/account/user/getList", { where: {}, page: { current: 1, size: 20 } }, clientId, token);
  const people = rows(d);
  const me = ((await sql`select display_name, username from users where id=${userId}`) as any[])[0];
  const first = (s: unknown) => String(s ?? "").trim().split(/\s+/)[0].toLowerCase();
  const pick =
    people.find((p) => first(p.nickname) && (first(p.nickname) === first(me?.display_name) || first(p.nickname) === first(me?.username))) ??
    people.find((p) => p.isAdmin === 1) ??
    people[0];
  return pick?.accountUserId != null ? String(pick.accountUserId) : null;
}

/* ---------------- link + sync ------------------------------------- */

export async function linkFitdays(userId: number, identifier: string, password: string) {
  const digests = passwordDigests(password);
  const clientId = createHash("md5").update(randomUUID()).digest("hex");
  // Accounts live on one regional server; try each until one knows the email.
  let region: Region = "eu";
  let token = "";
  for (const r of ["eu", "us", "cn"] as Region[]) {
    try {
      token = await login(r, identifier, digests, clientId);
      region = r;
      break;
    } catch (e) {
      if (!(e instanceof FitdaysError) || e.code !== 20001 || r === "cn") throw e;
    }
  }
  await sql`
    insert into fitdays_link (user_id, region, identifier, secret_enc, client_id, token, last_error)
    values (${userId}, ${region}, ${identifier}, ${seal(JSON.stringify(digests))}, ${clientId}, ${token}, null)
    on conflict (user_id) do update set region=${region}, identifier=${identifier}, secret_enc=${seal(JSON.stringify(digests))},
      client_id=${clientId}, token=${token}, last_error=null, account_user_id=null`;
  return syncFitdays(userId, { force: true, history: true });
}

export async function unlinkFitdays(userId: number) {
  await sql`delete from fitdays_link where user_id=${userId}`;
}

export async function fitdaysStatus(userId: number) {
  const r = ((await sql`select identifier, region, last_sync, last_error from fitdays_link where user_id=${userId}`) as any[])[0];
  if (!r) return null;
  const n = ((await sql`select count(*)::int n from fitdays_records where user_id=${userId}`) as any[])[0].n;
  return { identifier: r.identifier as string, region: r.region as Region, lastSync: r.last_sync as string | null, error: r.last_error as string | null, records: n as number };
}

function londonDayTime(d: Date) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const g = (t: string) => f.find((p) => p.type === t)!.value;
  return { day: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour") === "24" ? "00" : g("hour")}:${g("minute")}` };
}

const COLS = [
  "bf_pct", "muscle_kg", "water_pct", "bone_kg", "visceral_fat", "subq_fat_pct", "skeletal_pct", "protein_pct", "bmr_kcal", "body_age",
  "seg_la_muscle_kg", "seg_la_fat_kg", "seg_ra_muscle_kg", "seg_ra_fat_kg", "seg_tr_muscle_kg", "seg_tr_fat_kg",
  "seg_ll_muscle_kg", "seg_ll_fat_kg", "seg_rl_muscle_kg", "seg_rl_fat_kg",
] as const;

/**
 * Pull new measurements. Cheap to call on every app open: it skips unless the
 * last sync is older than 10 minutes (or forced). One weigh-in per day is kept —
 * the first of the day, so the trend compares like with like; later ones only
 * fill in fields the first didn't have.
 */
export async function syncFitdays(userId: number, opts: { force?: boolean; history?: boolean } = {}) {
  const link = ((await sql`select * from fitdays_link where user_id=${userId}`) as any[])[0];
  if (!link) return { linked: false as const };
  if (!opts.force && link.last_sync && Date.now() - +new Date(link.last_sync) < 10 * 60_000) return { linked: true as const, added: 0, skipped: true };

  const region = link.region as Region;
  let token: string | null = link.token;
  let raw: any[];
  try {
    try {
      if (!token) throw new FitdaysError("no token", 401);
      raw = await records(region, link.client_id, token, opts.history ? 10 : 1);
    } catch (e) {
      // Token expired → sign in again with the stored digests.
      const digests = JSON.parse(open(link.secret_enc));
      token = await login(region, link.identifier, digests, link.client_id);
      await sql`update fitdays_link set token=${token} where user_id=${userId}`;
      raw = await records(region, link.client_id, token, opts.history ? 10 : 1);
    }
  } catch (e: any) {
    await sql`update fitdays_link set last_error=${String(e?.message ?? e).slice(0, 200)}, last_sync=now() where user_id=${userId}`;
    return { linked: true as const, error: String(e?.message ?? e) };
  }

  // Only your readings: an account can hold family members too.
  let mine: string | null = link.account_user_id ?? null;
  if (!mine) {
    mine = await whoAmI(region, link.client_id, token!, userId).catch(() => null);
    if (mine) await sql`update fitdays_link set account_user_id=${mine} where user_id=${userId}`;
  }
  if (mine) {
    raw = raw.filter((r) => String(r.accountUserId ?? r.account_user_id ?? r.suid ?? mine) === mine);
    await sql`delete from fitdays_records where user_id=${userId} and coalesce(raw->>'accountUserId', ${mine}) <> ${mine}`;
  }

  // Store new records.
  const touched = new Set<string>();
  for (const r of raw) {
    const x = toReading(r);
    if (!x) continue;
    const ins = (await sql`insert into fitdays_records (user_id, record_id, measured_at, raw) values (${userId}, ${x.recordId}, ${x.at.toISOString()}, ${JSON.stringify(r)})
              on conflict do nothing returning record_id`) as any[];
    if (ins.length) touched.add(x.recordId);
  }
  // Fetch the analysis for any record that doesn't have it yet (newest first, capped per sync).
  const need = (await sql`select record_id, raw from fitdays_records where user_id=${userId} and not (raw ? '_analysis')
                          order by measured_at desc limit 60`) as any[];
  for (const n of need) {
    const a = await analysis(region, link.client_id, token!, n.record_id);
    if (a === null) continue;
    await sql`update fitdays_records set raw = raw || ${JSON.stringify({ _analysis: a })}::jsonb where user_id=${userId} and record_id=${n.record_id}`;
    touched.add(n.record_id);
  }

  // Readings to (re)apply: anything new or newly analysed.
  const rows = (await sql`select record_id, raw from fitdays_records where user_id=${userId} order by measured_at`) as any[];
  const all = rows.map((r) => toReading(r.raw)).filter(Boolean) as Reading[];
  const freshIds = touched;
  // Ignore readings far from your usual weight (someone else on the scale).
  const ws = all.map((x) => x.weight).filter((w): w is number => w != null).sort((a, b) => a - b);
  const median = ws.length ? ws[Math.floor(ws.length / 2)] : null;
  const yours = (x: Reading) => x.weight != null && x.weight >= 30 && (median == null || Math.abs(x.weight - median) / median <= 0.12);

  let added = 0;
  for (const x of all) {
    if (!freshIds.has(x.recordId) || !yours(x)) continue;
    const { day, time } = londonDayTime(x.at);
    const v = x.fields;
    const scan = !x.weightOnly && v.bf_pct != null;
    const existing = ((await sql`select at_time from weigh_ins where user_id=${userId} and day=${day}`) as any[])[0];
    const first = !existing || !existing.at_time || time < existing.at_time;
    // Earliest reading of the day owns weight/time; any reading can fill blanks.
    await sql`
      insert into weigh_ins (user_id, day, weight_kg, at_time, tag, bf_pct, bf_method, muscle_kg, water_pct, bone_kg, visceral_fat, subq_fat_pct,
        skeletal_pct, protein_pct, bmr_kcal, body_age, seg_la_muscle_kg, seg_la_fat_kg, seg_ra_muscle_kg, seg_ra_fat_kg, seg_tr_muscle_kg,
        seg_tr_fat_kg, seg_ll_muscle_kg, seg_ll_fat_kg, seg_rl_muscle_kg, seg_rl_fat_kg)
      values (${userId}, ${day}, ${x.weight}, ${time}, 'morning', ${v.bf_pct}, ${scan ? "scan" : null}, ${v.muscle_kg}, ${v.water_pct}, ${v.bone_kg},
        ${v.visceral_fat}, ${v.subq_fat_pct}, ${v.skeletal_pct}, ${v.protein_pct}, ${v.bmr_kcal}, ${v.body_age}, ${v.seg_la_muscle_kg}, ${v.seg_la_fat_kg},
        ${v.seg_ra_muscle_kg}, ${v.seg_ra_fat_kg}, ${v.seg_tr_muscle_kg}, ${v.seg_tr_fat_kg}, ${v.seg_ll_muscle_kg}, ${v.seg_ll_fat_kg},
        ${v.seg_rl_muscle_kg}, ${v.seg_rl_fat_kg})
      on conflict (user_id, day) do update set
        weight_kg = case when ${first} then excluded.weight_kg else weigh_ins.weight_kg end,
        at_time   = case when ${first} then excluded.at_time else weigh_ins.at_time end,
        bf_pct    = case when ${first} and excluded.bf_pct is not null then excluded.bf_pct else coalesce(weigh_ins.bf_pct, excluded.bf_pct) end,
        bf_method = coalesce(weigh_ins.bf_method, excluded.bf_method),
        muscle_kg = coalesce(case when ${first} then excluded.muscle_kg end, weigh_ins.muscle_kg, excluded.muscle_kg),
        water_pct = coalesce(case when ${first} then excluded.water_pct end, weigh_ins.water_pct, excluded.water_pct),
        bone_kg = coalesce(case when ${first} then excluded.bone_kg end, weigh_ins.bone_kg, excluded.bone_kg),
        visceral_fat = coalesce(case when ${first} then excluded.visceral_fat end, weigh_ins.visceral_fat, excluded.visceral_fat),
        subq_fat_pct = coalesce(case when ${first} then excluded.subq_fat_pct end, weigh_ins.subq_fat_pct, excluded.subq_fat_pct),
        skeletal_pct = coalesce(case when ${first} then excluded.skeletal_pct end, weigh_ins.skeletal_pct, excluded.skeletal_pct),
        protein_pct = coalesce(case when ${first} then excluded.protein_pct end, weigh_ins.protein_pct, excluded.protein_pct),
        bmr_kcal = coalesce(case when ${first} then excluded.bmr_kcal end, weigh_ins.bmr_kcal, excluded.bmr_kcal),
        body_age = coalesce(case when ${first} then excluded.body_age end, weigh_ins.body_age, excluded.body_age),
        seg_la_muscle_kg = coalesce(case when ${first} then excluded.seg_la_muscle_kg end, weigh_ins.seg_la_muscle_kg, excluded.seg_la_muscle_kg),
        seg_la_fat_kg = coalesce(case when ${first} then excluded.seg_la_fat_kg end, weigh_ins.seg_la_fat_kg, excluded.seg_la_fat_kg),
        seg_ra_muscle_kg = coalesce(case when ${first} then excluded.seg_ra_muscle_kg end, weigh_ins.seg_ra_muscle_kg, excluded.seg_ra_muscle_kg),
        seg_ra_fat_kg = coalesce(case when ${first} then excluded.seg_ra_fat_kg end, weigh_ins.seg_ra_fat_kg, excluded.seg_ra_fat_kg),
        seg_tr_muscle_kg = coalesce(case when ${first} then excluded.seg_tr_muscle_kg end, weigh_ins.seg_tr_muscle_kg, excluded.seg_tr_muscle_kg),
        seg_tr_fat_kg = coalesce(case when ${first} then excluded.seg_tr_fat_kg end, weigh_ins.seg_tr_fat_kg, excluded.seg_tr_fat_kg),
        seg_ll_muscle_kg = coalesce(case when ${first} then excluded.seg_ll_muscle_kg end, weigh_ins.seg_ll_muscle_kg, excluded.seg_ll_muscle_kg),
        seg_ll_fat_kg = coalesce(case when ${first} then excluded.seg_ll_fat_kg end, weigh_ins.seg_ll_fat_kg, excluded.seg_ll_fat_kg),
        seg_rl_muscle_kg = coalesce(case when ${first} then excluded.seg_rl_muscle_kg end, weigh_ins.seg_rl_muscle_kg, excluded.seg_rl_muscle_kg),
        seg_rl_fat_kg = coalesce(case when ${first} then excluded.seg_rl_fat_kg end, weigh_ins.seg_rl_fat_kg, excluded.seg_rl_fat_kg)`;
    added++;
  }
  if (added) await deriveMissing(userId);
  await sql`update fitdays_link set last_sync=now(), last_error=null where user_id=${userId}`;
  void COLS;
  return { linked: true as const, added };
}

/**
 * Work out BMR, subcutaneous/visceral fat and the segments for readings that
 * don't have them, from a model learned on your real full scans.
 */
export async function deriveMissing(userId: number) {
  const rows = ((await sql`select * from weigh_ins where user_id=${userId}`) as any[]).map((r) => {
    const o: any = { day: r.day, derived: (r.derived as string[]) ?? [] };
    for (const k of ["weight_kg", "bf_pct", "muscle_kg", ...DERIVED]) o[k] = r[k] == null ? null : Number(r[k]);
    return o;
  });
  // Learn only from measured values.
  const real = rows.map((r) => {
    const c = { ...r };
    for (const k of r.derived) c[k] = null;
    return c;
  });
  const model = learn(real);
  // Re-work every derived value with the latest model, so each new real scan
  // makes all the worked-out ones more accurate.
  for (const [i, r] of rows.entries()) {
    const add = fill(model, real[i]);
    const keys = Object.keys(add);
    if (!keys.length) continue;
    const v = (k: string) => (add as any)[k] ?? r[k];
    await sql`update weigh_ins set
      bmr_kcal=${v("bmr_kcal")}, subq_fat_pct=${v("subq_fat_pct")}, visceral_fat=${v("visceral_fat")},
      seg_la_muscle_kg=${v("seg_la_muscle_kg")}, seg_la_fat_kg=${v("seg_la_fat_kg")}, seg_ra_muscle_kg=${v("seg_ra_muscle_kg")}, seg_ra_fat_kg=${v("seg_ra_fat_kg")},
      seg_tr_muscle_kg=${v("seg_tr_muscle_kg")}, seg_tr_fat_kg=${v("seg_tr_fat_kg")}, seg_ll_muscle_kg=${v("seg_ll_muscle_kg")}, seg_ll_fat_kg=${v("seg_ll_fat_kg")},
      seg_rl_muscle_kg=${v("seg_rl_muscle_kg")}, seg_rl_fat_kg=${v("seg_rl_fat_kg")},
      derived = (select array(select distinct unnest(derived || ${keys}::text[])))
      where user_id=${userId} and day=${r.day}`;
  }
}
