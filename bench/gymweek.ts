/** Run: npx tsx bench/gymweek.ts */
import { bestMax, blockOn, cleanBlock, cleanWeek, isLight, itemsOn, liftsBody, partsText, setTargets, timetabled, type Block, type Part } from "../lib/gymweek";
import { gymDay, gymWeek, OWNER_PLAN, suggestLoad, type GymCtx } from "../lib/gymplan";
import { carryLoad, cleanPlan, cleanTaper, customDay, customWeek, DEFAULT_TAPER, type CustomCtx } from "../lib/gymcustom";
import { swimPlanned, weekVolumeCheck, type Meet } from "../lib/season";

let fails = 0, n = 0;
const eq = (name: string, got: unknown, want: unknown) => { n++; const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fails++; console.log("FAIL", name, "got", JSON.stringify(got), "want", JSON.stringify(want)); } };

const A: Meet = { id: "1", name: "Champs", start: "2027-04-08", end: "2027-04-11", course: "LC", priority: "A" };
const wk = (raw: any) => { const r = cleanWeek(raw); if ("error" in r) throw new Error(r.error); return r.plan; };
const race = wk({ strength: [{ sets: 2, reps: 3, load: "1rm", value: 45 }, { sets: 1, reps: 3, load: "rpe", value: 8 }], power: [{ sets: 3, reps: 3, load: "pct", value: 80 }], focus: "Race Prep", effort: "8" });
const last = wk({ strength: [{ sets: 2, reps: 3, load: "1rm", value: 50 }], power: [{ sets: 3, reps: 3, load: "pct", value: 80 }] });
const ctx: GymCtx = { meets: [A], waveAnchor: "2027-01-04", overrides: [{ weekStart: "2027-03-15", strengthReps: 3, powerReps: 3, plan: race }, { weekStart: "2027-03-29", strengthReps: 3, powerReps: 3, plan: last }, { weekStart: "2027-04-05", off: true, plan: wk({}) }] };

eq("reads as written", partsText(race.strength), "2×3 @ 45% 1RM + 1×3 @ RPE 8");
eq("light week", [isLight(race.strength), isLight(race.power), isLight([{ sets: 3, reps: 5, load: "normal", value: null }])], [true, true, false]);
const d = gymDay("2027-03-15", ctx, "S1");
eq("strength session: sets as written", d.prescription.filter((p) => p.kind !== "core").every((p) => p.sets === 3 && p.parts?.length === 2), true);
eq("counts as easing off", d.mode, "taper");
eq("core keeps its own reps", d.prescription.filter((p) => p.kind === "core").map((p) => [p.sets, p.reps]), [[3, 6], [3, 6]]);
eq("power session follows the power line", gymDay("2027-03-15", ctx, "S2").prescription[0].parts, race.power);
eq("written week beats the 5-day stop", gymDay("2027-04-03", ctx, "S3").mode, "taper");
eq("without it, the usual stop", gymDay("2027-04-03", { ...ctx, overrides: [] }, "S3").mode, "off");
eq("written week beats the automatic 2×3", gymDay("2027-03-29", ctx, "S1").prescription[0].parts, last.strength);
eq("off week", gymDay("2027-04-12", { ...ctx, overrides: [{ weekStart: "2027-04-12", off: true }] }, "S1").mode, "off");
eq("calendar lines", gymWeek("2027-03-15", ctx).lines, ["S 2×3 45%+", "P 3×3 80%"]);
eq("untouched week has no lines of its own", gymWeek("2027-01-04", ctx).lines, undefined);
const late: Meet = { id: "2", name: "Late", start: "2027-03-20", end: "2027-03-20", course: "LC", priority: "B", fullSend: true, fullSendFrom: "2027-03-14" };
eq("full send beats a written week", gymDay("2027-03-16", { ...ctx, meets: [A, late] }, "S1").mode, "off");
eq("race day: no gym", gymDay("2027-03-20", { ...ctx, meets: [A, { ...late, fullSend: false }] }, "S1").mode, "off");
const s3 = { sessions: OWNER_PLAN.sessions.map((s) => (s.id === "S3" ? { ...s, track: "strength" as const, trackFrom: "2027-01-04" } : s)) };
const wk1: GymCtx = { ...ctx, plan: s3, overrides: [{ weekStart: "2027-01-04", strengthReps: 5, powerReps: 4, plan: wk({ strength: [{ sets: 3, reps: 5 }], power: [{ sets: 3, reps: 4 }] }) }] };
eq("line changes from its start day", [gymDay("2027-01-02", wk1, "S3").track, gymDay("2027-01-09", wk1, "S3").track, gymDay("2027-01-09", wk1, "S3").prescription[1].reps], ["power", "strength", 5]);
const same = cleanPlan(JSON.parse(JSON.stringify(OWNER_PLAN)), "2027-01-01", () => "x1x", true);
if ("error" in same) throw new Error(same.error);
for (const id of ["S1", "S2", "S3"]) for (const day of ["2027-01-05", "2027-03-15", "2027-03-22", "2027-03-29"]) eq(`saving the built-in plan changes nothing: ${id} ${day}`, gymDay(day, { ...ctx, plan: same.plan }, id), gymDay(day, ctx, id));
const added = cleanPlan({ sessions: [...OWNER_PLAN.sessions, { name: "Extra", track: "power", exercises: [{ name: "Row", sets: 3 }] }] }, "2027-01-01", () => Math.random().toString(36).slice(2, 10), true);
eq("a session he adds is S4", "plan" in added && added.plan.sessions[3].id, "S4");

// a taper set up week by week, for meet week and the two before it
const tw = cleanTaper({ on: true, from: 12, stop: 5, sets: 2, reps: 3, pct: 80, weeks: [{ off: true }, { strength: last.strength, power: last.power }, { strength: race.strength, power: [], volume: 70 }] });
if ("error" in tw) throw new Error(tw.error);
const T: GymCtx = { ...ctx, overrides: [], taper: tw.taper };
eq("taper weeks: each week as set", ["2027-03-21", "2027-03-22", "2027-03-28", "2027-03-29", "2027-04-04", "2027-04-05", "2027-04-12"].map((x) => { const g = gymDay(x, T, "S1"); return g.mode + (g.prescription[0]?.parts ? partsText(g.prescription[0].parts) : ""); }), ["build", "taper2×3 @ 45% 1RM + 1×3 @ RPE 8", "taper2×3 @ 45% 1RM + 1×3 @ RPE 8", "taper2×3 @ 50% 1RM", "taper2×3 @ 50% 1RM", "off", "build"]);
eq("a line left as normal trains as normal", [gymDay("2027-03-22", T, "S2").mode, gymDay("2027-03-22", T, "S2").prescription[0].loadPct], ["build", 100]);
eq("a week written on the calendar still wins", gymDay("2027-03-29", { ...T, overrides: [{ weekStart: "2027-03-29", plan: race }] }, "S1").prescription[0].parts, race.strength);
eq("switched off, no taper", gymDay("2027-04-05", { ...T, taper: { ...tw.taper, on: false } }, "S1").mode, "build");
eq("strength block counts back from the first week", ["2027-03-15", "2027-02-22"].map((x) => gymWeek(x, T).strengthReps), [3, 5]);
eq("its swimming", ["2027-03-22", "2027-03-29"].map((x) => swimPlanned(x, [A], { weeks: [], blocks: [], taper: tw.taper }).volumePct), [70, 75]);
eq("the same for a plan of their own", customWeek("2027-04-05", { plan: OWNER_PLAN, taper: tw.taper, meets: [A], overrides: [] }).mode, "off");
eq("a full send gets it too", gymDay("2027-03-16", { ...T, meets: [A, late] }, "S1").mode, "off");
eq("bad taper week refused", "error" in cleanTaper({ from: 12, stop: 5, sets: 2, pct: 80, weeks: [{ strength: [{ sets: 2 }] }] }), true);

// a starting weight typed for one of his own
const typed = { ...OWNER_PLAN.sessions[2].exercises[5], startKg: 30 }, rxT = gymDay("2026-12-30", { ...ctx, overrides: [] }, "S3").prescription[5];
eq("starting weight is used until there's history", [{ e: typed, h: [] }, { e: { ...typed, startKg: null }, h: [] }].map((x) => suggestLoad(x.h, rxT, { ...gymWeek("2026-12-30", ctx), mode: "build" }, { e: x.e, track: "power", pct: 80 }).weightKg), [30, null]);

// a carry: 10, 15, 20 m a week apart, whatever the week's reps are
const carry = { ...OWNER_PLAN.sessions[2].exercises[5], id: "s3-carry", metres: true, coreReps: [10, 15, 20] as [number, number, number] };
const C3: GymCtx = { ...ctx, overrides: ["2027-01-04", "2027-01-11"].map((weekStart) => ({ weekStart, powerReps: 5 as const })), waveAnchor: "2026-12-14", plan: { sessions: OWNER_PLAN.sessions.map((s) => (s.id === "S3" ? { ...s, exercises: [carry] } : s)) } };
eq("carry goes 10, 15, 20 and round again", ["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"].map((x) => gymDay(x, C3, "S3").prescription[0].reps), [10, 15, 20, 10, 15]);
const did = (reps: number, sets = 3) => [{ day: "2026-12-26", weightKg: 30, reps, sets }];
eq("same weight further, heavier when it drops back", [carryLoad(did(10), 20, 3, 2.5), carryLoad(did(20), 20, 3, 2.5), carryLoad(did(20), 10, 3, 2.5), carryLoad(did(20, 2), 10, 3, 2.5)].map((x) => x!.weightKg), [30, 30, 32.5, 30]);

// weights
eq("max from the best recent set", Math.round(bestMax([{ day: "2027-01-01", weightKg: 100, reps: 3 }, { day: "2027-01-05", weightKg: 200, reps: 3, taper: true }], "2027-01-10")!), 117);
const t = (parts: Part[], o = {}) => setTargets(parts, { normal: () => 100, working: 100, max: 120, step: 2.5, ...o }).map((x) => x.kg);
eq("% of max then RPE 8", t(race.strength), [55, 55, 102.5]);
eq("% of normal", t(race.power), [80, 80, 80]);
eq("RPE 7 is lighter than RPE 9", t([{ sets: 1, reps: 3, load: "rpe", value: 7 }])[0]! < t([{ sets: 1, reps: 3, load: "rpe", value: 9 }])[0]!, true);
eq("pull-up below bodyweight: nothing added", t([{ sets: 1, reps: 3, load: "1rm", value: 40 }], { max: 110, bodyKg: 74 }), [null]);
eq("pull-up top set: only the plate", t([{ sets: 1, reps: 3, load: "rpe", value: 8 }], { max: 110, bodyKg: 74 }), [20]);
eq("never lifted", t(race.strength, { max: null }), [null, null, null]);
eq("lifts you", ["Pull-up Underhand", "Power Pull Up", "Dips", "Bench Press", "Power Press Up", "Lat pulldown"].map(liftsBody), [true, true, true, false, false, false]);

// blocks
const swim = (label: string, half: "am" | "pm" = "pm") => ({ type: "swim" as const, half, label, session: null }), gym = (session: string) => ({ type: "gym" as const, half: "am" as const, label: "", session });
const B: Block = { id: 1, name: "Block 1", start: "2027-01-04", end: "2027-01-17", days: [[swim("Speed"), gym("S1")], [swim("Aerobic")], [swim("Power")], [gym("S2"), swim("Speed")], [swim("Aerobic")], [gym("S3"), swim("Speed")], []] };
const ids = ["S1", "S2", "S3"], done = (...x: [string, string][]) => x.map(([day, session]) => ({ day, session }));
eq("morning first", itemsOn("2027-01-04", [B])!.map((x) => x.type), ["gym", "swim"]);
eq("outside the block", [itemsOn("2027-01-18", [B]), timetabled("2027-01-02", [B], [], ids)], [null, null]);
eq("Monday", timetabled("2027-01-04", [B], done(["2027-01-02", "S2"]), ids), "S1");
eq("Tuesday looks ahead", timetabled("2027-01-05", [B], done(["2027-01-04", "S1"]), ids), "S2");
eq("missed Thursday, Friday offers it", timetabled("2027-01-08", [B], done(["2027-01-04", "S1"]), ids), "S2");
eq("Saturday sticks to Saturday's", timetabled("2027-01-09", [B], done(["2027-01-04", "S1"]), ids), "S3");
eq("all done, next Monday", timetabled("2027-01-10", [B], done(["2027-01-04", "S1"], ["2027-01-07", "S2"], ["2027-01-09", "S3"]), ids), "S1");
eq("a deleted session is skipped", timetabled("2027-01-04", [B], [], ["S2"]), "S2");
eq("newer block wins an overlap", blockOn("2027-01-12", [B, { ...B, id: 2, start: "2027-01-11" }])!.id, 2);
eq("bad blocks", [cleanBlock({ name: "" }), cleanBlock({ name: "x", start: "2027-01-05", end: "2027-01-04" })].every((x) => "error" in x), true);
eq("bad weeks", [cleanWeek({ strength: [{ sets: 3 }] }), cleanWeek({ power: [{ sets: 3, reps: 3, load: "pct" }] }), cleanWeek({ strength: [{ sets: 1, reps: 3, load: "rpe", value: 11 }] }), cleanWeek({ volume: 900 })].every((x) => "error" in x), true);

// swimming
const v = (day: string, volume: number | null, blocks: Block[] = []) => { const s = swimPlanned(day, [A], { weeks: [{ weekStart: "2027-04-05", plan: wk({ volume }) }, { weekStart: "2027-03-29", plan: wk({ volume }) }], blocks }); return [s.phase, s.volumePct]; };
eq("nothing written: the usual taper", [v("2027-03-29", null), v("2027-04-06", null), v("2027-04-08", null)], [["taper75", 75], ["rest", 0], ["meet", 100]]);
eq("written volume wins", v("2027-03-29", 60), ["taper50", 60]);
eq("still no swim two days out", v("2027-04-06", 60), ["rest", 0]);
eq("unless the timetable has one", v("2027-04-06", 40, [{ ...B, start: "2027-04-05", end: "2027-04-07" }]), ["taper50", 40]);
eq("race day never changes", v("2027-04-08", 40), ["meet", 100]);
const logs = Array.from({ length: 28 }, (_, i) => ({ day: `2027-02-${String(i + 1).padStart(2, "0")}`, metres: 3000 }));
eq("an easier week is measured", weekVolumeCheck(logs, [], undefined, { weeks: [{ weekStart: "2027-02-22", plan: wk({ volume: 50 }) }], blocks: [] }).map((x) => [x.weekStart, x.target, x.status]), [["2027-02-22", 10500, "over"]]);

// a plan of their own
const plan = cleanPlan({ sessions: [{ name: "Upper", cycle: { type: "cycle", weeks: [{ reps: 3 }, { reps: 4 }] }, exercises: [{ name: "Bench", sets: 4 }, { name: "Curl", sets: 3, reps: 12 }] }, { name: "Jumps", exercises: [{ name: "Jump", kind: "plyo", sets: 3, reps: 5 }] }] }, "2027-03-15", (() => { let i = 0; return () => `id${i++}`; })());
if ("error" in plan) throw new Error(plan.error);
const c: CustomCtx = { plan: plan.plan, taper: DEFAULT_TAPER, meets: [A], overrides: ctx.overrides };
eq("cycle lifts follow the week, fixed reps stay", customDay("2027-03-15", c, plan.plan.sessions[0].id).prescription.map((p) => [p.sets, p.reps, !!p.parts]), [[3, 3, true], [3, 12, false]]);
eq("a jumps session follows power", customDay("2027-03-15", c, plan.plan.sessions[1].id).prescription[0].parts, race.power);
eq("their calendar says it", customWeek("2027-03-15", c).lines, ["S 2×3 45%+", "P 3×3 80%"]);
eq("other weeks as before", customWeek("2027-03-22", c).lines, ["Upper ×4"]);

console.log(`${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
