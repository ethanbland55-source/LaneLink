/**
 * Your food library: foods (macros per 100 g) and meals built from them.
 *
 * A meal is just a list of foods — no weights. The day engine decides the
 * grams each day from what the day needs. An item can optionally carry a
 * min/max (e.g. "honey 10–25 g") or a fixed amount ("1 scoop"), and that's it.
 *
 * The first time an account opens the new app, its old meals (which had fixed
 * grams) are converted: each distinct ingredient becomes a food, and each meal
 * becomes a recipe whose items keep the old portion limits as their range.
 */

import { sql } from "./db";
import { profileFor } from "./foods";
import type { Food, Recipe, RecipeItem, Slot } from "./day";
import { ALL_SLOTS } from "./day";

const num = (v: unknown) => (v == null ? null : Number(v));

export function toFood(r: any): Food {
  return {
    id: Number(r.id),
    name: String(r.name),
    kcal_100: Number(r.kcal_100) || 0,
    protein_100: Number(r.protein_100) || 0,
    carbs_100: Number(r.carbs_100) || 0,
    fat_100: Number(r.fat_100) || 0,
    unit_grams: num(r.unit_grams),
    unit_name: r.unit_name ?? null,
    min_grams: num(r.min_grams),
    max_grams: num(r.max_grams),
    food_class: r.food_class ?? null,
  };
}

export function toRecipe(r: any): Recipe {
  const items = (Array.isArray(r.items) ? r.items : []) as any[];
  return {
    id: Number(r.id),
    name: String(r.name),
    slots: ((r.slots ?? []) as string[]).filter((s): s is Slot => (ALL_SLOTS as string[]).includes(s)),
    favourite: !!r.favourite,
    items: items
      .map((i) => ({ foodId: Number(i.foodId), min: num(i.min), max: num(i.max), fixed: num(i.fixed) }))
      .filter((i) => Number.isFinite(i.foodId)),
  };
}

function slotForOldMeal(name: string): Slot[] {
  const n = name.toLowerCase();
  if (n.includes("break")) return ["breakfast"];
  if (n.includes("lunch")) return ["lunch"];
  if (n.includes("dinner") || n.includes("tea") || n.includes("supper")) return ["dinner"];
  if (n.includes("pre") && n.includes("swim")) return ["pre_swim"];
  if (n.includes("post") && n.includes("swim")) return ["post_swim"];
  if (n.includes("gym")) return ["post_gym"];
  if (n.includes("bed") || n.includes("evening")) return ["evening"];
  return ["snack"];
}

/** Convert old meals → foods + recipes, once per account. Safe to call on every request. */
export async function ensureLibrary(userId: number): Promise<void> {
  const have = (await sql`select 1 from foods where user_id = ${userId} limit 1`) as any[];
  if (have.length) return;
  const haveR = (await sql`select 1 from recipes where user_id = ${userId} limit 1`) as any[];
  if (haveR.length) return;

  const meals = (await sql`select id, name, sort_order from meals where user_id = ${userId} order by sort_order, id`) as any[];
  const ings = (await sql`
    select meal_id, name, grams, kcal_100, protein_100, carbs_100, fat_100, min_grams, max_grams, food_class
      from ingredients where user_id = ${userId} order by meal_id, sort_order, id`) as any[];
  if (!meals.length) return;

  const foodIds = new Map<string, number>();
  for (const i of ings) {
    const key = String(i.name).trim().toLowerCase().replace(/yohurt/, "yoghurt");
    if (foodIds.has(key)) continue;
    const prof = profileFor(String(i.name), i);
    const rows = (await sql`
      insert into foods (user_id, name, kcal_100, protein_100, carbs_100, fat_100, unit_grams, unit_name, food_class)
      values (${userId}, ${String(i.name).replace(/Yohurt/, "Yoghurt")}, ${i.kcal_100}, ${i.protein_100}, ${i.carbs_100}, ${i.fat_100},
              ${prof.unitGrams}, ${prof.unitName}, ${i.food_class ?? prof.cls})
      returning id`) as any[];
    foodIds.set(key, Number(rows[0].id));
  }

  for (const [order, m] of meals.entries()) {
    const items: RecipeItem[] = ings
      .filter((i) => Number(i.meal_id) === Number(m.id))
      .map((i) => {
        const key = String(i.name).trim().toLowerCase().replace(/yohurt/, "yoghurt");
        const min = num(i.min_grams), max = num(i.max_grams);
        // A range that was a single value was a fixed amount.
        return min != null && max != null && min === max
          ? { foodId: foodIds.get(key)!, fixed: min }
          : { foodId: foodIds.get(key)!, min, max };
      });
    await sql`
      insert into recipes (user_id, name, slots, items, favourite, sort_order)
      values (${userId}, ${String(m.name)}, ${slotForOldMeal(String(m.name))}, ${JSON.stringify(items)}::jsonb, true, ${order})`;
  }
}

export async function listFoods(userId: number): Promise<Food[]> {
  const rows = (await sql`select * from foods where user_id = ${userId} order by lower(name)`) as any[];
  return rows.map(toFood);
}

export async function listRecipes(userId: number): Promise<Recipe[]> {
  const rows = (await sql`select * from recipes where user_id = ${userId} order by sort_order, id`) as any[];
  return rows.map(toRecipe);
}

/* ---------------- Supplements ---------------------------------------- */

export type Supp = {
  id: number;
  name: string;
  dose: number;
  unit: string;
  timing: "anytime" | "with_food" | "pre_session" | "post_session" | "evening";
  slot: Slot | null;
  trainingOnly: boolean;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
};

export function toSupp(r: any): Supp {
  const timing = ["anytime", "with_food", "pre_session", "post_session", "evening"].includes(r.timing) ? r.timing : "anytime";
  return {
    id: Number(r.id),
    name: String(r.name),
    dose: Number(r.dose) || 0,
    unit: String(r.unit ?? "g"),
    timing,
    slot: (ALL_SLOTS as string[]).includes(r.slot) ? (r.slot as Slot) : null,
    trainingOnly: !!r.training_only,
    kcal: Number(r.kcal) || 0,
    protein: Number(r.protein) || 0,
    carbs: Number(r.carbs) || 0,
    fat: Number(r.fat) || 0,
  };
}

export async function listSupps(userId: number): Promise<Supp[]> {
  const rows = (await sql`select * from supplements where user_id = ${userId} order by sort_order, id`) as any[];
  return rows.map(toSupp);
}
