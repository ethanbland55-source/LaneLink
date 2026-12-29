/**
 * Foods that have to suit each other on the plate.
 *
 * The solver used to size every food on its own, so a high-protein, low-carb
 * day could put two tins of tuna with too little mayo, or a jar's worth of
 * peanut butter on half a bagel. Each rule here is a comfortable range of one
 * food per gram of another in the same meal. Inside it nothing happens; outside
 * it the pull grows, so the day's macros come from somewhere more pleasant
 * first. It is a pull, not a wall: macros still win when there's no other way.
 *
 * From what Ethan has said he likes: 3–4 g of honey per rice cake at least,
 * enough pasta and mayo that tuna isn't dry, more rice with chicken, enough
 * granola in the yoghurt, and honey that takes the edge off without being sickly.
 */
type Rule = { a: RegExp; b: RegExp; lo: number; /** Left out when more is only ever nicer. */ hi?: number; /** Times the usual pull. */ firm?: number };

/** Grams of `a` per gram of `b`. Pasta and rice are in cooked grams. */
const RULES: Rule[] = [
  { a: /honey/i, b: /rice cake/i, lo: 0.43, hi: 0.8, firm: 10 },
  { a: /mayo/i, b: /tuna/i, lo: 0.2, hi: 0.35, firm: 4 },
  { a: /pasta|spaghetti|penne|fusilli/i, b: /tuna/i, lo: 1.1 },
  { a: /peanut butter|almond butter/i, b: /bagel|bread|toast/i, lo: 0.3, hi: 0.48, firm: 4 },
  { a: /gran?ola|grenola/i, b: /yogh?urt/i, lo: 0.18, hi: 0.3 },
  { a: /honey/i, b: /yogh?urt/i, lo: 0.025, hi: 0.06 },
  { a: /\brice\b(?! cake)/i, b: /chicken|turkey/i, lo: 1.1 },
];

type F = { name: string; kcal_100: number };
/** Grams on the plate per gram weighed: pasta and rice listed dry swell when cooked. */
const plate = (f: F) => (/pasta|spaghetti|penne|fusilli|\brice\b(?! cake)/i.test(f.name) && f.kcal_100 > 250 ? 2.6 : 1);

export type Pair = { a: number; b: number; lo: number; hi: number; size: number; pull: number };

/** Every pair that applies, as indexes into the solver's foods. `soft` leaves out how strongly Ethan feels about some of them. */
export function pairsIn(vars: { slot: number; food: F; b: { typical: number } }[], soft = false): Pair[] {
  const out: Pair[] = [];
  vars.forEach((x, a) =>
    vars.forEach((y, b) => {
      if (a === b || x.slot !== y.slot) return;
      const r = RULES.find((q) => q.a.test(x.food.name) && q.b.test(y.food.name));
      if (!r) return;
      const k = plate(y.food) / plate(x.food);
      const lo = r.lo * k, hi = (r.hi ?? Infinity) * k;
      out.push({ a, b, lo, hi, size: Math.max(1, (r.hi ? (lo + hi) / 2 : lo * 1.3) * y.b.typical), pull: PULL * (soft ? 1 : r.firm ?? 1) });
    })
  );
  return out;
}

export const PULL = 5;

/** How far outside its range a pair is, as a share of a normal portion. Negative = too little of `a`. */
export function off(p: Pair, g: number[]): number {
  const lo = p.lo * g[p.b], hi = p.hi * g[p.b];
  return g[p.a] < lo ? (g[p.a] - lo) / p.size : g[p.a] > hi ? (g[p.a] - hi) / p.size : 0;
}

export const pairCost = (pairs: Pair[], g: number[]) => pairs.reduce((n, p) => n + p.pull * off(p, g) ** 2, 0);

/** Half the slope of the cost as food `i` changes. */
export function pairSlope(pairs: Pair[], g: number[], i: number): number {
  let s = 0;
  for (const p of pairs) {
    if (p.a !== i && p.b !== i) continue;
    const o = off(p, g);
    if (o) s += (p.pull * o * (p.a === i ? 1 : -(o < 0 ? p.lo : p.hi))) / p.size;
  }
  return s;
}
