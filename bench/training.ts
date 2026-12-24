/**
 * Does what you log reach the plate? Pure checks: no database.
 *   npx tsx bench/training.ts
 */
import { kindWith, matchSwims, type SwimRow } from "../lib/lane";
import { trendLine, type WeighIn } from "../lib/trend";

let bad = 0;
let n = 0;
const ok = (what: string, pass: boolean, got?: unknown) => {
  n++;
  if (!pass) {
    bad++;
    console.log("FAIL", what, got ?? "");
  }
};
const swim = (id: number, slot: "am" | "pm") => ({ id, slot, distance: 1000 * id }) as SwimRow;
const ids = (x: SwimRow[][]) => JSON.stringify(x.map((l) => l.map((s) => s.id)));

// What really happened only ever adds to the day.
const kinds = [
  ["rest", 1, false, "swim"],
  ["rest", 2, false, "double"],
  ["rest", 0, true, "gym"],
  ["swim", 1, false, "swim"],
  ["swim", 2, false, "double"],
  ["swim", 1, true, "swim_gym"],
  ["swim_gym", 2, false, "double_gym"],
  ["gym", 1, false, "swim_gym"],
  ["double", 1, false, "double"],
  ["double", 0, true, "double_gym"],
  ["gala", 2, true, "gala"],
  ["swim_gym", 0, false, "swim_gym"],
] as const;
for (const [from, swims, gym, to] of kinds) ok(`${from} + ${swims} swims, gym ${gym}`, kindWith(from, swims, gym) === to, kindWith(from, swims, gym));

// Every logged swim is fuelled, once.
ok("one planned, logged in the other half", ids(matchSwims(["pm"], [swim(1, "am")])) === "[[1]]");
ok("one planned, two logged", ids(matchSwims(["pm"], [swim(1, "am"), swim(2, "pm")])) === "[[1,2]]");
ok("double, one each", ids(matchSwims(["am", "pm"], [swim(1, "am"), swim(2, "pm")])) === "[[1],[2]]");
ok("double, only pm logged", ids(matchSwims(["am", "pm"], [swim(2, "pm")])) === "[[],[2]]");
ok("double, both saved as pm", ids(matchSwims(["am", "pm"], [swim(1, "pm"), swim(2, "pm")])) === "[[1],[2]]");
ok("double, both saved as am", ids(matchSwims(["am", "pm"], [swim(1, "am"), swim(2, "am")])) === "[[1],[2]]");

// The trend: calm day to day, honest after a gap.
const w = (day: string, kg: number): WeighIn => ({ day, weight_kg: kg, tag: "morning", at_time: "06:00" });
const steady = ["01", "02", "03", "04", "05", "06", "07"].map((d) => w(`2026-01-${d}`, 76));
const end = (e: WeighIn[]) => trendLine(e).at(-1)!.trend;
ok("one heavy day barely moves it", Math.abs(end([...steady, w("2026-01-08", 77)]) - 76.12) < 0.001, end([...steady, w("2026-01-08", 77)]));
ok("two weeks away, then heavier: moves half way", Math.abs(end([...steady, w("2026-01-21", 77)]) - 76.5) < 0.001, end([...steady, w("2026-01-21", 77)]));
ok("a typo after a gap is still capped", end([...steady, w("2026-01-21", 87)]) <= 76.76, end([...steady, w("2026-01-21", 87)]));
const daily: WeighIn[] = [];
const third: WeighIn[] = [];
for (let i = 0; i < 28; i++) {
  const x = w(`2026-02-${String(i + 1).padStart(2, "0")}`, 76 + i * 0.05);
  daily.push(x);
  if (i % 3 === 0) third.push(x);
}
ok("weighing every third day keeps up like daily", Math.abs(end(daily) - end(third)) < 0.2, [end(daily), end(third)]);

console.log(`${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
