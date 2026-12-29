import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { ensureLibrary, listFoods, listRecipes, listSupps } from "@/lib/library";
import { ALL_SLOTS } from "@/lib/day";
import { profileFor } from "@/lib/foods";

export const dynamic = "force-dynamic";

const n = (v: unknown, lo = 0, hi = 5000) => {
  const x = Number(v);
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : null;
};

async function all(userId: number) {
  const [foods, recipes, supplements] = await Promise.all([listFoods(userId), listRecipes(userId), listSupps(userId)]);
  return { foods, recipes, supplements };
}

const UNITS = ["g", "mg", "mcg", "IU", "capsule", "scoop", "ml"];
const TIMINGS = ["anytime", "with_food", "pre_session", "post_session", "evening"];

export async function GET() {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  await ensureLibrary(who.id);
  return NextResponse.json(await all(who.id));
}

function cleanItems(raw: unknown) {
  return (Array.isArray(raw) ? raw : [])
    .map((i: any) => ({ foodId: Number(i?.foodId), min: n(i?.min), max: n(i?.max), fixed: n(i?.fixed) }))
    .filter((i) => Number.isInteger(i.foodId) && i.foodId > 0)
    .map((i) => ({ ...i, fixed: i.fixed || null, min: i.min || null, max: i.max || null }));
}

/** Create or update a food or a meal. `id` present = update. */
export async function POST(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const b = (await req.json().catch(() => ({}))) as any;

  if (b.type === "food") {
    const name = String(b.name ?? "").trim().slice(0, 60);
    if (!name) return NextResponse.json({ error: "Give it a name." }, { status: 400 });
    const blank = (v: unknown) => v == null || v === "";
    const macros = [b.protein_100, b.carbs_100, b.fat_100];
    if (blank(b.kcal_100) && macros.every(blank)) return NextResponse.json({ error: "Add the calories, protein, carbs and fat from the label." }, { status: 400 });
    if (macros.every(blank) && Number(b.kcal_100) > 0) return NextResponse.json({ error: "Add the protein, carbs and fat too — the plan needs them." }, { status: 400 });
    const m = { kcal_100: n(b.kcal_100, 0, 950) ?? 0, protein_100: n(b.protein_100, 0, 100) ?? 0, carbs_100: n(b.carbs_100, 0, 100) ?? 0, fat_100: n(b.fat_100, 0, 100) ?? 0 };
    if (!m.kcal_100) m.kcal_100 = Math.round(m.protein_100 * 4 + m.carbs_100 * 4 + m.fat_100 * 9);
    const prof = profileFor(name, m);
    const unit = n(b.unit_grams, 0, 2000) || null;
    const unitName = unit ? String(b.unit_name ?? "").slice(0, 20) || null : null;
    if (b.id) {
      await sql`update foods set name=${name}, kcal_100=${m.kcal_100}, protein_100=${m.protein_100}, carbs_100=${m.carbs_100}, fat_100=${m.fat_100},
        unit_grams=${unit}, unit_name=${unitName}, min_grams=${n(b.min_grams) || null}, max_grams=${n(b.max_grams) || null}, food_class=${prof.cls}
        where id=${Number(b.id)} and user_id=${who.id}`;
    } else {
      await sql`insert into foods (user_id, name, kcal_100, protein_100, carbs_100, fat_100, unit_grams, unit_name, min_grams, max_grams, food_class)
        values (${who.id}, ${name}, ${m.kcal_100}, ${m.protein_100}, ${m.carbs_100}, ${m.fat_100}, ${unit ?? prof.unitGrams}, ${unitName ?? prof.unitName},
                ${n(b.min_grams) || null}, ${n(b.max_grams) || null}, ${prof.cls})`;
    }
  } else if (b.type === "recipe") {
    // Slots are optional (a meal with none is only used when you pick it); so is the name.
    const slots = (Array.isArray(b.slots) ? b.slots : []).filter((s: string) => (ALL_SLOTS as string[]).includes(s));
    const items = cleanItems(b.items);
    if (!items.length) return NextResponse.json({ error: "Add at least one food." }, { status: 400 });
    let name = String(b.name ?? "").trim().slice(0, 60);
    if (!name) {
      const ids = items.map((i: any) => i.foodId);
      const fs = (await sql`select id, name from foods where user_id=${who.id} and id = any(${ids})`) as any[];
      name = ids.map((id: number) => fs.find((f) => f.id === id)?.name).filter(Boolean).join(", ").slice(0, 60) || "Meal";
    }
    if (b.id) {
      await sql`update recipes set name=${name}, slots=${slots}, items=${JSON.stringify(items)}::jsonb, favourite=${!!b.favourite}
        where id=${Number(b.id)} and user_id=${who.id}`;
    } else {
      await sql`insert into recipes (user_id, name, slots, items, favourite, sort_order)
        values (${who.id}, ${name}, ${slots}, ${JSON.stringify(items)}::jsonb, ${!!b.favourite},
                coalesce((select max(sort_order)+1 from recipes where user_id=${who.id}), 0))`;
    }
  } else if (b.type === "supp") {
    const name = String(b.name ?? "").trim().slice(0, 60);
    if (!name) return NextResponse.json({ error: "Give it a name." }, { status: 400 });
    const unit = UNITS.includes(b.unit) ? b.unit : "g";
    const timing = TIMINGS.includes(b.timing) ? b.timing : "anytime";
    const slot = (ALL_SLOTS as string[]).includes(b.slot) ? b.slot : null;
    const dose = n(b.dose, 0, 100000) ?? 0;
    const m = { kcal: n(b.kcal, 0, 2000) ?? 0, protein: n(b.protein, 0, 200) ?? 0, carbs: n(b.carbs, 0, 300) ?? 0, fat: n(b.fat, 0, 200) ?? 0 };
    if (b.id) {
      await sql`update supplements set name=${name}, dose=${dose}, unit=${unit}, timing=${timing}, slot=${slot}, training_only=${!!b.trainingOnly},
        kcal=${m.kcal}, protein=${m.protein}, carbs=${m.carbs}, fat=${m.fat} where id=${Number(b.id)} and user_id=${who.id}`;
    } else {
      await sql`insert into supplements (user_id, name, dose, unit, timing, slot, training_only, kcal, protein, carbs, fat, sort_order)
        values (${who.id}, ${name}, ${dose}, ${unit}, ${timing}, ${slot}, ${!!b.trainingOnly}, ${m.kcal}, ${m.protein}, ${m.carbs}, ${m.fat},
                coalesce((select max(sort_order)+1 from supplements where user_id=${who.id}), 0))`;
    }
  } else {
    return NextResponse.json({ error: "Unknown type" }, { status: 400 });
  }
  return NextResponse.json(await all(who.id));
}

export async function DELETE(req: Request) {
  await ensureSchema();
  const who = await requireUser();
  if ("res" in who) return who.res;
  const u = new URL(req.url).searchParams;
  const id = Number(u.get("id"));
  if (u.get("type") === "food") {
    const used = (await sql`select id, name from recipes where user_id=${who.id} and items @> ${JSON.stringify([{ foodId: id }])}::jsonb`) as any[];
    if (used.length) return NextResponse.json({ error: `Used in ${used.map((r) => r.name).join(", ")} — take it out of those first.` }, { status: 400 });
    await sql`delete from foods where id=${id} and user_id=${who.id}`;
  } else if (u.get("type") === "supp") {
    await sql`delete from supplements where id=${id} and user_id=${who.id}`;
  } else {
    await sql`delete from recipes where id=${id} and user_id=${who.id}`;
  }
  return NextResponse.json(await all(who.id));
}
