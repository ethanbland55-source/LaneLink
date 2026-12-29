import { boundFor, macrosOf, round, sum, type DayPlan, type Food, type Macros, type Recipe } from "./day";

/**
 * The day came up short — a swim called off after the meals were eaten, say.
 * One of your own meals, scaled to what's missing. Only ever offered: nothing
 * goes on the day until it's tapped.
 */

/** The added meal's place on the day. No kind of day uses this slot by itself. */
export const EXTRA = "snack";
/** Less than this isn't worth another meal. */
export const WORTH_IT = 150;

export type TopUpMeal = { recipeId: number; name: string; items: { foodId: number; name: string; grams: number }[]; macros: Macros };
export type TopUp = { short: number; added: number | null; meals: TopUpMeal[] };

/** The whole meal turned up or down together, so it's still the same meal. Never above its own biggest portion. */
export function scaleTo(r: Recipe, foods: Map<number, Food>, kcal: number): TopUpMeal | null {
  const parts = r.items.flatMap((it) => {
    const f = foods.get(it.foodId);
    return f ? [{ f, b: boundFor(f, it), fixed: it.fixed != null && it.fixed > 0 }] : [];
  });
  if (!parts.length || parts.length !== r.items.length) return null;
  const at = (k: number) =>
    parts.map(({ f, b, fixed }) => {
      if (fixed) return b.min;
      const step = b.unit ?? (b.max < 60 ? 1 : 5);
      const g = Math.round((b.max * k) / step) * step;
      return Math.min(b.max, Math.max(b.unit ?? step, g));
    });
  const total = (g: number[]) => sum(parts.map((p, i) => macrosOf(p.f, g[i]))).kcal;
  let best = at(1);
  for (let k = 0.99; k >= 0.35; k -= 0.01) {
    const g = at(k);
    if (Math.abs(total(g) - kcal) < Math.abs(total(best) - kcal)) best = g;
  }
  if (total(best) > kcal * 1.2 + 20) return null; // even a small one is too much
  return { recipeId: r.id, name: r.name, items: parts.map((p, i) => ({ foodId: p.f.id, name: p.f.name, grams: Math.round(best[i]) })), macros: round(sum(parts.map((p, i) => macrosOf(p.f, best[i])))) };
}

export function topUp(plan: DayPlan, recipes: Recipe[], foodList: Food[]): TopUp | null {
  const extra = plan.slots.find((s) => s.key === EXTRA);
  const short = Math.round(plan.target.kcal - plan.totals.kcal + (extra?.macros.kcal ?? 0));
  if (short < WORTH_IT) return extra ? { short, added: extra.recipeId, meals: [] } : null;
  const foods = new Map(foodList.map((f) => [f.id, f]));
  const having = new Set(plan.slots.filter((s) => s.key !== EXTRA).map((s) => s.recipeId));
  const meals = recipes.flatMap((r) => {
    const m = scaleTo(r, foods, short);
    if (!m) return [];
    // Not something already on today; then the post-swim bowl; then a favourite; then whichever fills the gap best.
    const rank = (having.has(r.id) ? 100 : 0) + (r.slots.includes("post_swim") ? 0 : 10) + (r.favourite ? 0 : 5) + Math.abs(m.macros.kcal - short) / Math.max(1, short);
    return [{ m, rank }];
  });
  meals.sort((a, b) => a.rank - b.rank);
  return meals.length || extra ? { short, added: extra?.recipeId ?? null, meals: meals.map((x) => x.m) } : null;
}
