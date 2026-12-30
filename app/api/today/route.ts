import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { buildToday, readDayRow, skeleton, todayKey, type StoredSession } from "@/lib/lane";
import { isOwner } from "@/lib/owner";
import { EXTRA } from "@/lib/topup";
import { DAY_KINDS, ALL_SLOTS, type DayKind } from "@/lib/day";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

export async function GET(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const q = new URL(req.url).searchParams.get("day");
  const day = q && DAY.test(q) ? q : todayKey();
  return NextResponse.json(await buildToday(who.id, day));
}

/**
 * Set the day: its kind, session times, pinned meals, meal times, or a treat.
 * Any field left out keeps its current value.
 */
export async function PUT(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;
  const day = typeof b.day === "string" && DAY.test(b.day) ? b.day : todayKey();
  const cur = await readDayRow(who.id, day);

  let kind: DayKind = cur.kind;
  let sessions: StoredSession[] = cur.sessions;
  if (b.kind && DAY_KINDS.some((k) => k.id === b.kind)) {
    kind = b.kind;
    sessions = skeleton(kind, cur.sessions);
  }
  if (Array.isArray(b.sessions)) {
    sessions = (b.sessions as any[]).flatMap((s): StoredSession[] => {
      const at = typeof s?.at === "string" && TIME.test(s.at) ? s.at : null;
      if (s?.type === "swim") return [{ type: "swim", slot: s.slot === "am" ? "am" : "pm", at }];
      if (s?.type === "gym") return [{ type: "gym", ...(s.slot === "am" || s.slot === "pm" ? { slot: s.slot } : {}), at }];
      return [];
    });
  }
  const choices = { ...cur.choices };
  if (b.choices && typeof b.choices === "object") {
    for (const [k, v] of Object.entries(b.choices)) {
      if (!(ALL_SLOTS as string[]).includes(k)) continue;
      if (v == null) delete (choices as any)[k];
      else (choices as any)[k] = Number(v);
    }
  }
  const times = { ...cur.times };
  if (b.times && typeof b.times === "object") {
    for (const [k, v] of Object.entries(b.times)) {
      if (!(ALL_SLOTS as string[]).includes(k.replace(/#1$/, ""))) continue;
      if (typeof v === "string" && TIME.test(v)) (times as any)[k] = v;
      else delete (times as any)[k];
    }
  }
  let treat = cur.treat;
  if ("treat" in b) {
    const t = b.treat;
    treat =
      t && typeof t === "object"
        ? {
            slot: (ALL_SLOTS as string[]).includes(t.slot) || t.slot === "extra" ? t.slot : "extra",
            label: String(t.label || "Treat").slice(0, 60),
            kcal: Math.max(0, Math.min(6000, Number(t.kcal) || 0)),
            protein: Math.max(0, Number(t.protein) || 0),
            carbs: Math.max(0, Number(t.carbs) || 0),
            fat: Math.max(0, Number(t.fat) || 0),
            whole: !!t.whole,
          }
        : null;
    // Unknown macros: estimate a typical takeaway split (≈15% P / 45% C / 40% F).
    if (treat && treat.kcal && !treat.protein && !treat.carbs && !treat.fat) {
      treat.protein = Math.round((treat.kcal * 0.15) / 4);
      treat.carbs = Math.round((treat.kcal * 0.45) / 4);
      treat.fat = Math.round((treat.kcal * 0.4) / 9);
    }
  }

  await sql`
    insert into day_plans (user_id, day, kind, sessions, choices, times, treat, updated_at)
    values (${who.id}, ${day}, ${kind}, ${JSON.stringify(sessions)}::jsonb, ${JSON.stringify(choices)}::jsonb,
            ${JSON.stringify(times)}::jsonb, ${treat ? JSON.stringify(treat) : null}::jsonb, now())
    on conflict (user_id, day) do update set
      kind = excluded.kind, sessions = excluded.sessions, choices = excluded.choices,
      times = excluded.times, treat = excluded.treat, updated_at = now()`;

  // Picking a different meal for a slot means the ticked one isn't what you had.
  for (const slot of Object.keys(b.choices ?? {})) {
    await sql`update day_plans set eaten = eaten - ${slot}::text - ${slot + "#1"}::text where user_id = ${who.id} and day = ${day}`;
  }
  // The added meal was sized for the old day; if it hasn't been eaten, a new kind of day starts without it.
  if (kind !== cur.kind) {
    await sql`update day_plans set eaten = eaten - ${EXTRA}::text, times = times - ${EXTRA}::text
               where user_id = ${who.id} and day = ${day} and eaten->${EXTRA}::text->>'held' = 'true'`;
  }
  // Another of his meals on top, sized to what's missing. The grams then stay put, like a ticked meal's.
  if ("extra" in b && isOwner(who.id)) {
    const m = b.extra == null ? null : (await buildToday(who.id, day)).topUp?.meals.find((x) => x.recipeId === Number(b.extra));
    if (b.extra == null) {
      await sql`update day_plans set eaten = eaten - ${EXTRA}::text, times = times - ${EXTRA}::text where user_id = ${who.id} and day = ${day}`;
    } else if (m) {
      const had = { [EXTRA]: { at: null, held: true, recipeId: m.recipeId, name: m.name, items: m.items.map((i) => ({ foodId: i.foodId, grams: i.grams })) } };
      await sql`update day_plans set eaten = eaten || ${JSON.stringify(had)}::jsonb, times = times - ${EXTRA}::text where user_id = ${who.id} and day = ${day}`;
    }
  }
  // Ticked: keep the meal exactly as shown. Each tick touches only its own key.
  if (b.eaten && typeof b.eaten.key === "string") {
    const key: string = b.eaten.key;
    if (!b.eaten.on) {
      // The time goes too if the tick put it there.
      const auto = !!times[key] && times[key] === cur.eaten[key]?.at;
      // An added meal stays on the day when it's unticked: only the tick comes off.
      if (key === EXTRA && cur.eaten[key]) {
        const back = { [key]: { ...cur.eaten[key], at: null, held: true } };
        await sql`update day_plans set eaten = eaten || ${JSON.stringify(back)}::jsonb, times = case when ${auto}::boolean then times - ${key}::text else times end
                   where user_id = ${who.id} and day = ${day}`;
      } else await sql`update day_plans set eaten = eaten - ${key}::text, times = case when ${auto}::boolean then times - ${key}::text else times end
                 where user_id = ${who.id} and day = ${day}`;
    } else {
      const s = (await buildToday(who.id, day)).plan?.slots.find((x) => x.key === key);
      if (s && !s.eaten) {
        const at = typeof b.eaten.at === "string" && TIME.test(b.eaten.at) && !times[key] ? b.eaten.at : null;
        const had = { [key]: { at, recipeId: s.recipeId, name: s.recipeName, items: s.items.map((i) => ({ foodId: i.foodId, grams: i.grams })) } };
        await sql`update day_plans set eaten = eaten || ${JSON.stringify(had)}::jsonb, times = times || ${JSON.stringify(at ? { [key]: at } : {})}::jsonb where user_id = ${who.id} and day = ${day}`;
      }
    }
  }
  return NextResponse.json(await buildToday(who.id, day));
}
