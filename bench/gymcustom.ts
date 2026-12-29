/** Run: npx tsx bench/gymcustom.ts */
import { cleanPlan, cleanTaper, customDay, customMode, customWeek, DEFAULT_TAPER, nextCustom, stepOn, suggestCustom, weekNow, type CustomCtx, type GymPlan } from "../lib/gymcustom";
import type { Meet } from "../lib/season";
let fails = 0, n = 0;
function eq<T>(name: string, got: T, want: T) {
  n++;
  if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
}
const today = "2027-01-06"; // a Wednesday
let k = 0;
const make = () => `id${++k}xx`;
const lift = { name: "Squat", kind: "strength", sets: 3, reps: null, startKg: 100, stepKg: 5 };
const raw = { sessions: [
  { name: "Legs", cycle: { type: "cycle", now: 2, weeks: [{ reps: 3, pct: 100 }, { reps: "4", pct: "100" }, { reps: 5, pct: 100 }, { reps: 5, pct: 80 }] }, exercises: [lift, { name: "Plank", kind: "core", sets: 3, reps: 10, bodyweight: true }] },
  { name: "Heavy", cycle: { type: "build", weeksEach: 3, steps: [{ reps: 8 }, { reps: 5 }, { reps: 3 }] }, exercises: [lift] },
  { name: "Arms", cycle: { type: "same" }, exercises: [{ name: "Curl", sets: 3, reps: 10, stepKg: 1 }] },
] };
const r = cleanPlan(raw, today, make);
if ("error" in r) throw new Error(r.error);
const plan: GymPlan = r.plan, [legs, heavy, arms] = plan.sessions;
const A: Meet = { id: "a", name: "Counties", start: "2027-03-20", end: "2027-03-21", course: "LC", priority: "A" };
const ctx = (o: Partial<CustomCtx> = {}): CustomCtx => ({ plan, taper: DEFAULT_TAPER, meets: [], overrides: [], history: [], ...o });

// cycles
eq("this week is the week they said", [weekNow(legs, today), stepOn(legs, today, ctx())!.step.reps], [2, 4]);
eq("moves on each Monday and goes round", ["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"].map((d) => stepOn(legs, d, ctx())!.step.reps), [5, 5, 3, 4]);
eq("before the start still works", stepOn(legs, "2026-12-28", ctx())!.index, 0);
eq("re-saving the same week keeps the start", (() => { const later = "2027-02-03"; const x = cleanPlan({ sessions: [{ ...legs, cycle: { ...legs.cycle, now: weekNow(legs, later) } }] }, later, make); return "plan" in x && JSON.stringify(x.plan.sessions[0]) === JSON.stringify(legs); })(), true);
// build: easing off starts 12 days out, Mon 8 March
const b = (d: string, c = ctx({ meets: [A] })) => stepOn(heavy, d, c)!.step.reps;
eq("builds to the meet", ["2027-03-01", "2027-02-15", "2027-02-08", "2027-01-25", "2027-01-18", "2027-01-04"].map((d) => b(d)), [3, 3, 5, 5, 8, 8]);
eq("no meet: first step", b(today, ctx()), 8);
// taper
const mode = (d: string, t = DEFAULT_TAPER) => customMode(d, ctx({ meets: [A], taper: t }));
eq("taper on: eases, stops, comes back", ["2027-03-07", "2027-03-08", "2027-03-14", "2027-03-15", "2027-03-20", "2027-03-22"].map((d) => mode(d)), ["build", "taper", "taper", "off", "off", "build"]);
eq("taper off: only the meet itself", ["2027-03-08", "2027-03-19", "2027-03-20"].map((d) => mode(d, { ...DEFAULT_TAPER, on: false })), ["build", "build", "off"]);
eq("own dates", ["2027-02-27", "2027-02-28", "2027-03-18", "2027-03-19"].map((d) => mode(d, { ...DEFAULT_TAPER, from: 20, stop: 1 })), ["build", "taper", "taper", "off"]);
eq("a B meet isn't tapered for", customMode("2027-03-10", ctx({ meets: [{ ...A, priority: "B" }] })), "build");
const td = customDay("2027-03-10", ctx({ meets: [A] }), legs.id);
eq("taper session: fewer sets, normal reps, lighter", td.prescription.map((x) => [x.sets, x.reps, x.loadPct]), [[2, td.prescription[0].reps, 80], [2, 10, 100]]);
eq("taper reps can be set", customDay("2027-03-10", ctx({ meets: [A], taper: { ...DEFAULT_TAPER, reps: 2, sets: 1, pct: 70 } }), legs.id).prescription[0], { ...td.prescription[0], sets: 1, reps: 2, loadPct: 70 });
eq("week switched off", customMode(today, ctx({ overrides: [{ weekStart: "2027-01-04", off: true }] })), "off");
eq("calendar row", customWeek(today, ctx()).lines, ["Legs ×4", "Heavy ×8"]);
// order
eq("first, next, round again, and a deleted session", [nextCustom(plan, []), nextCustom(plan, [{ day: today, session: legs.id, completed: true }]), nextCustom(plan, [{ day: today, session: arms.id, completed: true }]), nextCustom(plan, [{ day: today, session: "gone", completed: true }])], [legs.id, heavy.id, legs.id, legs.id]);
eq("no plan doesn't crash", customDay(today, ctx({ plan: { sessions: [] } })).session, "");
// weights
const kg = (s: typeof legs, h: any[], day = today, c = ctx()) => suggestCustom(h, s.exercises[0], customDay(day, c, s.id).prescription[0], s, day, c).weightKg;
eq("starting weight", kg(legs, []), 100);
eq("starting weight on a lighter week", kg(legs, [], "2027-01-18"), 80);
eq("same cycle: stays", kg(legs, [{ day: "2027-01-05", weightKg: 100, reps: 4, sets: 3 }]), 100);
eq("next time round: heavier", kg(legs, [{ day: "2027-01-05", weightKg: 100, reps: 4, sets: 3 }], "2027-02-03"), 105);
eq("next time round, missed reps: repeat", kg(legs, [{ day: "2027-01-05", weightKg: 100, reps: 3, sets: 3 }], "2027-02-03"), 100);
eq("lighter week is off the full weight", kg(legs, [{ day: "2027-01-12", weightKg: 100, reps: 5, sets: 3 }], "2027-01-19"), 80);
eq("a lighter week doesn't drag the next one down", kg(legs, [{ day: "2027-01-12", weightKg: 100, reps: 5, sets: 3 }, { day: "2027-01-19", weightKg: 80, reps: 5, sets: 3 }], "2027-02-09"), 105);
eq("same every week: up by their step", kg(arms, [{ day: "2027-01-04", weightKg: 12, reps: 10, sets: 3 }]), 13);
eq("same every week, missed: repeat", kg(arms, [{ day: "2027-01-04", weightKg: 12, reps: 9, sets: 3 }]), 12);
eq("taper: 80% of recent best", kg(heavy, [{ day: "2027-03-03", weightKg: 120, reps: 3, sets: 3 }], "2027-03-10", ctx({ meets: [A] })), 95);
// messages
const bad = (s: any) => { const x = cleanPlan({ sessions: [s] }, today, make); return "error" in x ? x.error : "ok"; };
eq("no name", bad({ exercises: [lift] }), "Give the session a name.");
eq("no exercises", bad({ name: "Legs" }), "Add at least one exercise to Legs.");
eq("no reps", bad({ name: "Legs", exercises: [lift] }), "How many reps of Squat?");
eq("no sets", bad({ name: "Legs", exercises: [{ name: "Squat", reps: 5 }] }), "How many sets of Squat?");
eq("empty cycle week", bad({ name: "Legs", cycle: { type: "cycle", weeks: [{ reps: "" }] }, exercises: [lift] }), "Fill in the reps for each week of Legs.");
eq("clashing ids are replaced", (() => { const x = cleanPlan({ sessions: [{ id: "aaa", name: "1", exercises: [{ ...lift, id: "aaa", reps: 5 }] }] }, today, make); return "plan" in x && x.plan.sessions[0].id !== x.plan.sessions[0].exercises[0].id; })(), true);
eq("rubbish doesn't crash", [cleanPlan(null, today, make), cleanPlan({ sessions: [null] }, today, make)].map((x) => "error" in x), [false, true]);
eq("taper checks", [{ from: 5, stop: 5, sets: 2, pct: 80 }, { from: 0, sets: 2, pct: 80 }, { from: 9, stop: 2, sets: 2, pct: 5 }, { from: 9, stop: 0, sets: 2, pct: 80, reps: "" }].map((t) => "error" in cleanTaper(t)), [true, true, true, false]);
console.log(`${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
