/** Run: npx tsx bench/gymplan.ts */
import { SEED_PROGRAMME, gymDay, gymMode, gymSeason, gymWeek, nextSession, recoveryNote, sessionGapHours, suggestLoad, type GymCtx, type Prescription } from "../lib/gymplan";
import type { Meet } from "../lib/season";

let fails = 0, n = 0;
function eq<T>(name: string, got: T, want: T) {
  n++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
}

const A: Meet = { id: "a1", name: "County Champs", start: "2027-03-20", end: "2027-03-21", course: "LC", priority: "A" };
const ctx: GymCtx = { meets: [A], overrides: [], waveAnchor: "2027-01-04" };

// programme shape
eq("S1 has 7 exercises", SEED_PROGRAMME.filter((e) => e.session === "S1").length, 7);
eq("S2 has 7 exercises", SEED_PROGRAMME.filter((e) => e.session === "S2").length, 7);
eq("S3 has 6 exercises", SEED_PROGRAMME.filter((e) => e.session === "S3").length, 6);
eq("jumps are unloaded plyo", SEED_PROGRAMME.filter((e) => e.kind === "plyo").every((e) => !e.loaded), true);

// rotation
eq("nextSession: empty history -> S1", nextSession([]), "S1");
eq("nextSession: after S1 -> S2", nextSession([{ day: "2027-01-05", session: "S1", completed: true }]), "S2");
eq("nextSession: after S3 wraps to S1", nextSession([{ day: "2027-01-05", session: "S3", completed: true }]), "S1");
eq("nextSession: incomplete ignored", nextSession([{ day: "2027-01-05", session: "S1", completed: true }, { day: "2027-01-07", session: "S2", completed: false }]), "S2");
eq("nextSession: uses latest day regardless of array order", nextSession([{ day: "2027-01-09", session: "S2", completed: true }, { day: "2027-01-05", session: "S1", completed: true }]), "S3");
eq("nextSession: manual wins", nextSession([], "S3"), "S3");

// taper decisions by date
const m = (d: string) => gymDay(d, ctx, "S1").mode;
eq("11 out (Tue 03-09) taper", m("2027-03-09"), "taper");
eq("9 out (Thu 03-11) taper", m("2027-03-11"), "taper");
eq("8 out (Fri 03-12) taper", m("2027-03-12"), "taper");
eq("7 out (Sat 03-13) taper", m("2027-03-13"), "taper");
eq("6 out (Sun 03-14) taper — last gym day", m("2027-03-14"), "taper");
eq("5 out (Mon 03-15) off", m("2027-03-15"), "off");
eq("Tue 03-16 off", m("2027-03-16"), "off");
eq("meet day off", m("2027-03-20"), "off");
eq("15 out build", m("2027-03-05"), "build");
eq("14 out still build", m("2027-03-06"), "build");
eq("13 out still build", m("2027-03-07"), "build");
eq("12 out taper starts", m("2027-03-08"), "taper");
eq("after the meet, build again", m("2027-03-22"), "build");
const tp = gymDay("2027-03-09", ctx, "S1").prescription;
eq("taper: every exercise 2 sets", tp.every((p) => p.sets === 2), true);
eq("taper: non-core 3 reps", tp.filter((p) => p.kind !== "core").every((p) => p.reps === 3), true);
eq("taper: loaded at 80%", tp.find((p) => p.exerciseId === "s1-tbdl")!.loadPct, 80);
eq("taper: core at idx0 reps", tp.find((p) => p.exerciseId === "s1-dead-bugs")!.reps, 10);
eq("taper cue", tp[0].cue, "80% — crisp and fast, leave reps in the tank");
eq("taper rest window", tp[0].rest, { min: 120, ideal: 150, max: 210 });
eq("off day has no prescription", gymDay("2027-03-16", ctx, "S2").prescription.length, 0);

// default session from history
eq("gymDay defaults to next session", gymDay("2027-02-02", { ...ctx, history: [{ day: "2027-01-30", session: "S2", completed: true }] }).session, "S3");

// strength block counting back from the taper week (taper starts Mon 03-08)
const sr = (ws: string) => gymWeek(ws, ctx).strengthReps;
eq("strength: week before taper week = 3", sr("2027-03-01"), 3);
eq("strength: 3 weeks before = 3", sr("2027-02-15"), 3);
eq("strength: 4 weeks before = 5", sr("2027-02-08"), 5);
eq("strength: 6 weeks before = 5", sr("2027-01-25"), 5);
eq("strength: 7 weeks before = 8", sr("2027-01-18"), 8);
eq("strength: no taper meet ahead = 8", gymWeek("2027-01-11", { ...ctx, meets: [] }).strengthReps, 8);

// week modes
eq("week of 03-01 is build (2 weeks out is not taper)", gymWeek("2027-03-01", ctx).mode, "build");
eq("week of 03-08 is taper", gymWeek("2027-03-08", ctx).mode, "taper");
eq("week of 03-15 is off (all days in no-gym window)", gymWeek("2027-03-15", ctx).mode, "off");
eq("week of 03-22 is build", gymWeek("2027-03-22", ctx).mode, "build");
eq("taper week source", gymWeek("2027-03-08", ctx).source, "taper");
eq("taper week runs Mon–Sun before a Saturday meet", [m("2027-03-09"), m("2027-03-13")], ["taper", "taper"]);

// wave
const pw = (ws: string, c: GymCtx = ctx) => gymWeek(ws, c).powerReps;
eq("wave: anchor week is 3", pw("2027-01-04"), 3);
eq("wave: 4 then 5 then 3", [pw("2027-01-11"), pw("2027-01-18"), pw("2027-01-25")], [4, 5, 3]);
eq("wave: cycle increments on 5->3", [gymWeek("2027-01-18", ctx).waveCycle, gymWeek("2027-01-25", ctx).waveCycle], [0, 1]);
eq("wave: before the anchor runs backwards (3 -> 5 week before)", [pw("2026-12-28"), gymWeek("2026-12-28", ctx).waveCycle], [5, -1]);
const dbl: GymCtx = { ...ctx, overrides: [{ weekStart: "2027-01-11", powerReps: 3, note: "double 3" }] };
eq("override double-3 shifts wave: 3,3,4,5,3", ["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"].map((w) => pw(w, dbl)), [3, 3, 4, 5, 3]);
eq("override: cycle count shifts a week later", [gymWeek("2027-01-25", dbl).waveCycle, gymWeek("2027-02-01", dbl).waveCycle], [0, 1]);
eq("override source", gymWeek("2027-01-11", dbl).source, "override");
eq("override strengthReps wins in build", gymWeek("2027-01-11", { ...ctx, overrides: [{ weekStart: "2027-01-13", strengthReps: 5 }] }).strengthReps, 5);
eq("override off in build week", gymWeek("2027-01-11", { ...ctx, overrides: [{ weekStart: "2027-01-11", off: true }] }).mode, "off");
eq("override cannot beat taper window", gymWeek("2027-03-08", { ...ctx, overrides: [{ weekStart: "2027-03-08", powerReps: 5, off: false, strengthReps: 8 }] }).mode, "taper");
eq("gymDay respects override off", gymDay("2027-01-12", { ...ctx, overrides: [{ weekStart: "2027-01-11", off: true }] }, "S1").mode, "off");

// prescriptions in build
const s1 = gymDay("2027-02-02", ctx, "S1").prescription; // week 02-01: strength 5, wave 4
eq("S1 build: 3 sets x 5 reps strength", [s1[0].sets, s1[0].reps], [3, 5]);
eq("S1 core follows strength block (5 -> idx1 = 8)", s1.find((p) => p.exerciseId === "s1-dead-bugs")!.reps, 8);
eq("S1 pallof has hold", s1.find((p) => p.exerciseId === "s1-pallof-press")!.holdSec, [2, 3]);
const s2 = gymDay("2027-02-02", ctx, "S2").prescription; // wave 4
eq("S2 build: power reps follow wave (4)", s2[0].reps, 4);
eq("S2 core follows wave (4 -> idx1 woodchops 4)", s2.find((p) => p.exerciseId === "s2-woodchops")!.reps, 4);
const s3 = gymDay("2027-02-09", ctx, "S3").prescription; // wave 5
eq("S3 S-tagged bench follows power wave (5)", s3.find((p) => p.exerciseId === "s3-bench-press")!.reps, 5);
eq("S3 hanging leg raise idx2 = 10", s3.find((p) => p.exerciseId === "s3-hanging-leg-raise")!.reps, 10);
eq("power cue", s2.find((p) => p.exerciseId === "s2-power-pullup")!.cue, "Move it fast — stop the set if speed drops");
eq("triples cue", gymDay("2027-02-16", ctx, "S1").prescription[0].cue, "Heavy triples, full reset between reps");

// season
eq("gymSeason covers weeks", gymSeason("2027-03-01", "2027-03-28", ctx).map((w) => w.mode), ["build", "taper", "off", "build"]);

// full send B meet: taper from 10 out, never earlier
const B: Meet = { id: "b", name: "Open", start: "2027-03-20", end: "2027-03-20", course: "SC", priority: "B", fullSend: true, fullSendFrom: "2027-03-10" };
eq("full send gym: 11 out build", gymMode("2027-03-09", [B]).mode, "build");
eq("full send gym: 10 out taper", gymMode("2027-03-10", [B]).mode, "taper");
eq("B meet without full send: no gym taper", gymMode("2027-03-12", [{ ...B, fullSend: false }]).mode, "build");

// DST
const dstA: Meet = { id: "d", name: "Spring", start: "2027-04-03", end: "2027-04-03", course: "SC", priority: "A" };
eq("DST: 14 build, 12..6 taper, 5 off across clock change", ["2027-03-20", "2027-03-22", "2027-03-28", "2027-03-29"].map((d) => gymMode(d, [dstA]).mode), ["build", "taper", "taper", "off"]);
eq("DST: 03-27 is 7 out across clock change", gymMode("2027-03-27", [dstA]).daysOut, 7);

// Thursday meet (Aquatics GB style): taper starts Sat 12 out, last gym Fri 6 out
const thu: Meet = { id: "t", name: "Champs", start: "2027-04-08", end: "2027-04-11", course: "LC", priority: "A" };
const tctx: GymCtx = { ...ctx, meets: [thu] };
eq("Thu meet: week before taper week is build, taper from Sat", [gymWeek("2027-03-22", tctx).mode, gymWeek("2027-03-22", tctx).change?.day], ["build", "2027-03-27"]);
eq("Thu meet: Mon/Wed/Fri of the next week are taper", ["2027-03-29", "2027-03-31", "2027-04-02"].map((d) => gymMode(d, [thu]).mode), ["taper", "taper", "taper"]);
eq("Thu meet: Sat 5 out onwards off", ["2027-04-03", "2027-04-07"].map((d) => gymMode(d, [thu]).mode), ["off", "off"]);
eq("Thu meet: taper week flags the switch to off", gymWeek("2027-03-29", tctx).change, { day: "2027-04-03", mode: "off" });

// suggestLoad
const prep = (id: string, reps: number, sets = 3): Prescription => gymDay("2027-02-02", ctx, id.startsWith("s1") ? "S1" : id.startsWith("s2") ? "S2" : "S3").prescription.map((p) => ({ ...p })).find((p) => p.exerciseId === id)!;
const wk = (d: string) => gymWeek(d, ctx);
const pBench = { ...prep("s3-bench-press", 4), reps: 4 };
eq("suggest: nothing logged", suggestLoad([], prep("s1-tbdl", 5), wk("2027-02-01")), { weightKg: null, why: "First time — pick a weight you could do 2 more reps with" });
eq("suggest: TBDL all sets done at same reps -> +5", suggestLoad([{ day: "2027-01-26", weightKg: 100, reps: 5, sets: 3 }], prep("s1-tbdl", 5), wk("2027-02-01")).weightKg, 105);
eq("suggest: bench strength S1-like upper +2.5 (machine row)", suggestLoad([{ day: "2027-01-26", weightKg: 60, reps: 5, sets: 3 }], prep("s1-machine-row", 5), wk("2027-02-01")).weightKg, 62.5);
eq("suggest: incomplete sets -> repeat", suggestLoad([{ day: "2027-01-26", weightKg: 100, reps: 5, sets: 2 }], prep("s1-tbdl", 5), wk("2027-02-01")).weightKg, 100);
eq("suggest: 8s -> 5s via Epley at reps+2 (80 kg x 8)", suggestLoad([{ day: "2027-01-12", weightKg: 80, reps: 8, sets: 3 }], prep("s1-tbdl", 5), wk("2027-02-01")).weightKg, 87.5);
eq("suggest: power same cycle keeps weight", suggestLoad([{ day: "2027-01-12", weightKg: 50, reps: 4, sets: 3, waveCycle: 0 }], { ...pBench }, wk("2027-01-11") /* cycle 0, but entry same week excluded -> use earlier */).weightKg, 50);
eq("suggest: power new cycle +2.5", suggestLoad([{ day: "2027-01-12", weightKg: 50, reps: 4, sets: 3, waveCycle: 0 }], pBench, { ...wk("2027-02-01"), waveCycle: 1 }).weightKg, 52.5);
eq("suggest: power new cycle by date gap (no cycle stored)", suggestLoad([{ day: "2027-01-12", weightKg: 50, reps: 4, sets: 3 }], pBench, wk("2027-02-01")).weightKg, 52.5);
eq("suggest: power new rep target keeps weight", suggestLoad([{ day: "2027-01-05", weightKg: 50, reps: 3, sets: 3 }], pBench, wk("2027-01-11")).weightKg, 50);
const taperWeek = wk("2027-03-08");
eq("suggest: taper = 80% of heaviest in last 21 days, rounded 2.5", suggestLoad([{ day: "2027-02-25", weightKg: 100, reps: 3, sets: 3 }, { day: "2027-03-04", weightKg: 102.5, reps: 3, sets: 3 }], prep("s1-tbdl", 3), taperWeek).weightKg, 82.5);
eq("suggest: taper ignores old heavier entries beyond 21 days", suggestLoad([{ day: "2027-01-10", weightKg: 200, reps: 3, sets: 3 }, { day: "2027-03-04", weightKg: 100, reps: 3, sets: 3 }], prep("s1-tbdl", 3), taperWeek).weightKg, 80);
eq("suggest: taper-logged entries do not drive build progression", suggestLoad([{ day: "2027-01-26", weightKg: 100, reps: 5, sets: 3 }, { day: "2027-03-10", weightKg: 80, reps: 3, sets: 2, taper: true }], prep("s1-tbdl", 5), wk("2027-03-22")).weightKg, 100 + 5 - 0);
eq("suggest: bodyweight jump with no history", suggestLoad([], prep("s2-vertical-jump", 4), wk("2027-02-01")).weightKg, null);
eq("suggest: off week", suggestLoad([], prep("s1-tbdl", 5), wk("2027-03-15")).why, "No gym this week");

// recovery helpers
eq("gap hours across UK DST is elapsed time", sessionGapHours("2027-03-27T20:00:00Z", "2027-03-28T20:00:00Z"), 24);
eq("gap hours 5.5", sessionGapHours("2027-03-30T10:00:00Z", "2027-03-30T15:30:00Z"), 5.5);
eq("recovery: gym->gym 20h flagged", recoveryNote(20, "strength", "gym")?.startsWith("Last gym 20 h ago"), true);
eq("recovery: gym->gym 24h fine", recoveryNote(24, "strength", "gym"), null);
eq("recovery: heavy -> hard swim 4h flagged", recoveryNote(4, "strength", "hard-swim")?.includes("Heavy lift 4 h"), true);
eq("recovery: heavy -> hard swim 7h fine", recoveryNote(7, "strength", "hard-swim"), null);
eq("recovery: power -> hard swim 2h fine (not heavy)", recoveryNote(2, "power", "hard-swim"), null);
eq("recovery: strength -> easy swim fine", recoveryNote(2, "strength", "easy-swim"), null);

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
