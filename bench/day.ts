/** The day engine against Ethan's real foods and body. Prints each day and checks the essentials. */
import { planDay, type Food, type Recipe, type DayKind, type Session, type Focus } from "../lib/day";

let fails = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
  if (!ok) fails++;
};

const F = (id: number, name: string, k: number, p: number, c: number, f: number, extra: Partial<Food> = {}): Food => ({
  id, name, kcal_100: k, protein_100: p, carbs_100: c, fat_100: f, unit_grams: null, unit_name: null, min_grams: null, max_grams: null, food_class: null, ...extra,
});
const foods: Food[] = [
  F(1, "Rice Cakes", 394, 8.5, 82.3, 2.8, { min_grams: 20, max_grams: 80 }),
  F(2, "Banana", 89, 1.1, 22.8, 0.3, { unit_grams: 105, unit_name: "banana" }),
  F(3, "Honey", 325, 0, 81.2, 0, { min_grams: 10, max_grams: 50 }),
  F(4, "Milk", 50, 3.6, 4.8, 1.8),
  F(5, "Protein Powder", 394, 72, 11.5, 6.1, { min_grams: 20, max_grams: 40 }),
  F(6, "Pasta", 157, 5.8, 32, 0.5),
  F(7, "Tuna", 109, 24.9, 0, 1, { min_grams: 112, max_grams: 224 }),
  F(8, "Mayonnaise", 696, 1.1, 1.7, 76, { min_grams: 10, max_grams: 40 }),
  F(9, "Sweetcorn", 77, 2.6, 11.5, 1.7),
  F(10, "Dates", 265, 2.4, 58.7, 0.6, { min_grams: 30, max_grams: 90 }),
  F(11, "Greek Yoghurt", 60, 6.1, 7.7, 0.4),
  F(12, "Protein Granola", 461, 17.9, 55, 17.3, { min_grams: 40, max_grams: 120 }),
  F(13, "Bagel", 263, 9.2, 50.9, 1.8, { unit_grams: 85, unit_name: "bagel" }),
  F(14, "Peanut Butter", 652, 25.4, 17.3, 52.1, { min_grams: 10, max_grams: 30 }),
  F(15, "Chicken Breast", 106, 24, 0, 1.1),
  F(16, "White Rice", 369, 8.1, 83.7, 0.5),
];
const R = (id: number, name: string, slots: Recipe["slots"], ids: number[]): Recipe => ({ id, name, slots, favourite: false, items: ids.map((foodId) => ({ foodId })) });
const recipes: Recipe[] = [
  R(1, "Rice cakes, banana & shake", ["breakfast"], [1, 2, 3, 4, 5]),
  R(2, "Tuna pasta", ["lunch"], [6, 7, 8, 9]),
  R(3, "Dates", ["pre_swim"], [10]),
  R(4, "Yoghurt & granola", ["post_swim"], [11, 12, 3]),
  R(5, "Bagel & PB", ["post_gym"], [13, 14]),
  R(6, "Chicken & rice", ["dinner"], [15, 16, 9]),
];
const body = { weightKg: 76.3, heightCm: 182.9, age: 21, sex: "male" as const, bfPct: 12.1, neat: 1.3 };
const swim = (at: string | null = "17:00"): Session => ({ type: "swim", slot: "pm", at, minutes: 90, metres: null, load: null, logged: false });
const gym = (at: string | null = "15:00"): Session => ({ type: "gym", at, minutes: 60, session: "S1", logged: false });

const cases: [DayKind, Session[], Focus][] = [
  ["rest", [], "balanced"],
  ["swim", [swim()], "balanced"],
  ["swim_gym", [gym(), swim()], "balanced"],
  ["double", [{ ...swim("06:00"), slot: "am" } as Session, swim("17:00")], "balanced"],
  ["rest", [], "lean"],
  ["swim", [swim()], "lean"],
  ["swim", [swim()], "perform"],
];
for (const [kind, sessions, focus] of cases) {
  const p = planDay({ body, focus, steer: 0, kind, sessions, foods, recipes, choices: {} });
  console.log(`\n== ${kind} / ${focus}: target ${p.target.kcal} kcal P${p.target.protein} C${p.target.carbs} F${p.target.fat}  (maint ${p.energy.maintenance}, ${p.perKg.carbs} g/kg carbs, ${p.perKg.proteinPerFfm} g/kg FFM protein)`);
  for (const s of p.slots) console.log(`   ${s.label.padEnd(10)} ${String(s.at ?? "").padEnd(5)} ${s.recipeName ?? "—"}: ${s.items.map((i) => `${i.name} ${i.units ? i.units + "×" : i.grams + "g"}`).join(", ")}  [${s.macros.kcal} kcal P${s.macros.protein} C${s.macros.carbs} F${s.macros.fat}]`);
  console.log(`   TOTAL ${p.totals.kcal} kcal P${p.totals.protein} C${p.totals.carbs} F${p.totals.fat}`);
  p.notes.forEach((n) => console.log("   note:", n));
  const d = p.totals, t = p.target;
  check(`${kind}/${focus} kcal within 6%`, Math.abs(d.kcal - t.kcal) / t.kcal < 0.06, `${d.kcal} vs ${t.kcal}`);
  check(`${kind}/${focus} protein within 12 g`, Math.abs(d.protein - t.protein) <= 12, `${d.protein} vs ${t.protein}`);
  check(`${kind}/${focus} carbs within 10%`, Math.abs(d.carbs - t.carbs) / t.carbs < 0.1, `${d.carbs} vs ${t.carbs}`);
}

// Focus ordering on a rest day: lean < balanced < perform.
const k = (focus: Focus, kind: DayKind, s: Session[]) => planDay({ body, focus, steer: 0, kind, sessions: s, foods, recipes, choices: {} }).target.kcal;
check("rest: lean < balanced < perform", k("lean", "rest", []) < k("balanced", "rest", []) && k("balanced", "rest", []) < k("perform", "rest", []));
check("swim day > rest day", k("balanced", "swim", [swim()]) > k("balanced", "rest", []) + 500);
// Protect fuel: lean focus in taper behaves like perform.
const prot = planDay({ body, focus: "lean", steer: -0.05, kind: "swim", sessions: [swim()], foods, recipes, choices: {}, protectFuel: true });
check("taper protects fuel", prot.target.kcal >= k("perform", "swim", [swim()]) - 5, `${prot.target.kcal}`);
// Treat replaces dinner and the day still lands near target.
const tr = planDay({ body, focus: "balanced", steer: 0, kind: "swim", sessions: [swim()], foods, recipes, choices: {}, treat: { slot: "dinner", label: "Pizza", kcal: 1100, protein: 45, carbs: 120, fat: 45 } });
check("treat dinner kept", tr.slots.find((s) => s.slot === "dinner")?.recipeName === "Pizza");
check("treat day within 10%", Math.abs(tr.totals.kcal - tr.target.kcal) / tr.target.kcal < 0.1, `${tr.totals.kcal} vs ${tr.target.kcal}`);
// Ticked meals keep their grams whatever the day becomes, and the rest makes up the difference.
const plan = (kind: DayKind, sessions: Session[], eaten = {}) => planDay({ body, focus: "lean", steer: 0, kind, sessions, foods, recipes, choices: {}, eaten });
const asEaten = (p: ReturnType<typeof plan>, key: string) => {
  const s = p.slots.find((x) => x.key === key)!;
  return { [key]: { recipeId: s.recipeId, name: s.recipeName, items: s.items.map((i) => ({ foodId: i.foodId, grams: i.grams })) } };
};
const grams = (p: ReturnType<typeof plan>, key: string) => JSON.stringify(p.slots.find((x) => x.key === key)?.items.map((i) => [i.name, i.grams, i.units]));
const gymDay = plan("gym", [gym()]);
const had = { ...asEaten(gymDay, "breakfast"), ...asEaten(gymDay, "post_gym") };
const same = plan("gym", [gym()], had);
check("ticking changes nothing", ["breakfast", "lunch", "post_gym", "dinner"].every((x) => grams(same, x) === grams(gymDay, x)));
for (const [kind, ses] of [["rest", []], ["swim_gym", [gym(), swim()]], ["double", [{ ...swim("06:00"), slot: "am" } as Session, swim()]]] as [DayKind, Session[]][]) {
  const p = plan(kind, ses, had);
  check(`gym -> ${kind}: eaten meals unchanged`, grams(p, "breakfast") === grams(gymDay, "breakfast") && grams(p, "post_gym") === grams(gymDay, "post_gym"));
  check(`gym -> ${kind}: day still within 8%`, Math.abs(p.totals.kcal - p.target.kcal) / p.target.kcal < 0.08, `${p.totals.kcal} vs ${p.target.kcal}`);
}
// Changed to rest after breakfast, then ticking lunch leaves dinner where it was.
const rest1 = plan("rest", [], asEaten(gymDay, "breakfast"));
const rest2 = plan("rest", [], { ...asEaten(gymDay, "breakfast"), ...asEaten(rest1, "lunch") });
check("ticking after a change moves nothing either", grams(rest1, "dinner") === grams(rest2, "dinner") && grams(rest2, "breakfast") === grams(gymDay, "breakfast"));
const dbl = plan("double", [{ ...swim("06:00"), slot: "am" } as Session, swim()]);
check("a double's two post-swims tick separately", dbl.slots.filter((s) => s.slot === "post_swim").map((s) => s.key).join() === "post_swim,post_swim#1");
// Foods eaten together stay in proportion, on his real portion limits.
const lim = (id: number, name: string, slot: Recipe["slots"][number], items: Recipe["items"]): Recipe => ({ id, name, slots: [slot], favourite: true, items });
const real: Recipe[] = [
  lim(1, "Breakfast", "breakfast", [{ foodId: 1, min: 49, max: 77 }, { foodId: 2, fixed: 105 }, { foodId: 3, min: 21, max: 50 }, { foodId: 4, fixed: 250 }, { foodId: 5, min: 30, max: 33 }]),
  lim(2, "Lunch", "lunch", [{ foodId: 6, min: 80, max: 150 }, { foodId: 7, min: 112, max: 150 }, { foodId: 8, min: 25, max: 50 }, { foodId: 9, min: 60, max: 100 }]),
  lim(3, "Pre Swim", "pre_swim", [{ foodId: 10, min: 45, max: 80 }]),
  lim(4, "Post Swim", "post_swim", [{ foodId: 11, min: 390, max: 450 }, { foodId: 12, min: 75, max: 115 }, { foodId: 3, min: 10, max: 26 }]),
  lim(5, "Post Gym", "post_gym", [{ foodId: 13, fixed: 43 }, { foodId: 14, min: 15, max: 28 }]),
  lim(6, "Dinner", "dinner", [{ foodId: 15, min: 190, max: 300 }, { foodId: 16, min: 70, max: 170 }, { foodId: 9, min: 60, max: 100 }]),
];
const tins = foods.map((f) => (f.id === 7 ? { ...f, unit_grams: 112, unit_name: "tin" } : f.id === 6 ? F(6, "Pasta", 340, 12.7, 67.9, 0.9) : f.id === 1 ? { ...f, unit_grams: 7, unit_name: "cake" } : f));
const realDay = (kind: DayKind, sessions: Session[], steer: number, eaten = {}) => planDay({ body, focus: "lean", steer, kind, sessions, foods: tins, recipes: real, choices: {}, eaten });
for (const [kind, ses] of [["gym", [gym()]], ["swim", [swim()]], ["swim_gym", [gym(), swim()]], ["rest", []]] as [DayKind, Session[]][])
  for (const steer of [-0.05, 0, 0.05]) {
    const p = realDay(kind, ses, steer);
    const g = (slot: string, id: number) => p.slots.find((s) => s.slot === slot)?.items.find((i) => i.foodId === id)?.grams ?? 0;
    const bad = [
      g("breakfast", 3) / (g("breakfast", 1) / 7) < 2.8 && "honey per rice cake",
      g("lunch", 8) / g("lunch", 7) < 0.17 && "dry tuna",
      g("lunch", 8) / g("lunch", 7) > 0.45 && "too much mayo",
      g("post_gym", 14) / 43 > 0.56 && g("post_gym", 14) > 0 && "too much peanut butter",
    ].filter(Boolean);
    check(`${kind} ${steer}: plates in proportion`, !bad.length, bad.join(", "));
    if (kind !== "rest") check(`${kind} ${steer}: macros still hit`, Math.abs(p.totals.protein - p.target.protein) <= 10 && Math.abs(p.totals.carbs - p.target.carbs) <= 15 && Math.abs(p.totals.fat - p.target.fat) <= 10, JSON.stringify([p.totals, p.target]));
  }
const hold = { lunch: { recipeId: 2, name: "Lunch", held: true, items: [{ foodId: 6, grams: 190 }, { foodId: 7, grams: 224 }, { foodId: 8, grams: 40 }, { foodId: 9, grams: 75 }] } };
const hd = realDay("gym", [gym()], 0, hold).slots.find((s) => s.slot === "lunch")!;
check("tuna can be weighed between tins", realDay("gym", [gym()], 0).slots.find((s) => s.slot === "lunch")!.items.some((i) => i.foodId === 7 && i.grams > 112 && i.grams <= 150 && i.units == null));
check("a held meal keeps its grams and isn't eaten", !hd.eaten && hd.items.map((i) => i.grams).join() === "190,224,40,75");
const part = realDay("gym", [gym()], 0, { lunch: { ...hold.lunch, items: hold.lunch.items.map((i) => (i.foodId === 7 ? { ...i, grams: 150 } : i)) } }).slots.find((s) => s.slot === "lunch")!;
check("part of a tin shows as grams", part.items[1].units == null && hd.items[1].units === 2);
process.exit(fails ? 1 : 0);
