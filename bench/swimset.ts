// Run: npx tsx bench/swimset.ts   — plain checks, exits 1 on any failure.
import { parseSet, formatSet, toSheetRows, toTSV, expand } from "../lib/swimset";
import type { ParsedSet, SetItem } from "../lib/swimset";

let fails = 0;
let n = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  n++;
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || detail === undefined ? "" : "  -> " + JSON.stringify(detail)}`);
}
const near = (a: number, b: number, tol = 0.06): boolean => Math.abs(a - b) <= tol;
const first = (text: string): SetItem => {
  const e = expand(parseSet(text));
  if (!e.length) throw new Error(`no item in ${text}`);
  return e[0].item;
};
const dist = (text: string): number => parseSet(text).totals.distance;

const EX1 = `WU: 400 free, 4x50 kick @1:00
Pre-main
8 x 50 drill/swim by 25 @ 1:00
Main: 3 x (4 x 100 FC @1:30 desc 1-4, 200 easy)
8x50 sprint @1:00 max
200 pull
CD 200 choice`;
const EX2 = `Warm up
600 mix
6x100 IM @1:45
Main set
10 x 200 free @2:50 threshold
4 x 25 fly fast r:30
Swim down 300`;
const EX3 = `2x
  4x50 back @55 hold race pace
  100 easy`;
const EX4 = `1500 free steady
3 rounds:
 200 pull paddles
 100 kick`;

// ---- Example 1. WU 400+200=600, pre 400, main 3*(400+200)=1800 + 400 + 200, CD 200 => 3600
const p1 = parseSet(EX1);
check("ex1 total 3600", p1.totals.distance === 3600, p1.totals.distance);
check("ex1 section labels", p1.sections.map((s) => s.label).join("|") === "Warm-up|Pre-set|Main set|Cool-down", p1.sections.map((s) => s.label));
check("ex1 kinds (kick 200, drill 400, pull 200, swim 2800)", p1.totals.byKind.kick === 200 && p1.totals.byKind.drill === 400 && p1.totals.byKind.pull === 200 && p1.totals.byKind.swim === 2800, p1.totals.byKind);
check("ex1 strokes (choice 200, free 3400)", p1.totals.byStroke.choice === 200 && p1.totals.byStroke.free === 3400, p1.totals.byStroke);
// zones: Z1 600(WU)+600(200 easy x3)+200(CD)=1400; Z2 400(pre)+200(pull)=600; Z3 1200 (desc); Z5 400
check("ex1 zones", JSON.stringify(p1.totals.byZone) === JSON.stringify({ 1: 1400, 2: 600, 3: 1200, 4: 0, 5: 400 }), p1.totals.byZone);
check("ex1 hardMetres 1600 and load 94", p1.totals.hardMetres === 1600 && p1.totals.load === 94, [p1.totals.hardMetres, p1.totals.load]);
// time: 340+240+480+1590+480+147+170 = 3447 s = 57.5 min
check("ex1 estMinutes 57.5", near(p1.totals.estMinutes, 57.5), p1.totals.estMinutes);
check("ex1 no warnings", p1.warnings.length === 0, p1.warnings);

// ---- Example 2: 600+600+2000+100+300 = 3600
const p2 = parseSet(EX2);
check("ex2 total 3600", p2.totals.distance === 3600, p2.totals.distance);
check("ex2 mixed 600, im 600, fly 100, free 2300", p2.totals.byStroke.mixed === 600 && p2.totals.byStroke.im === 600 && p2.totals.byStroke.fly === 100 && p2.totals.byStroke.free === 2300, p2.totals.byStroke);
// load: Z1 1500*1/100=15 + Z3 2000*3/100=60 + Z4 100*5/100=5 = 80
check("ex2 load 80", p2.totals.load === 80, p2.totals.load);
// time: 510+630+1700+(72.8+120)+255 = 3287.8 s = 54.8 min
check("ex2 estMinutes 54.8", near(p2.totals.estMinutes, 54.8), p2.totals.estMinutes);
check("ex2 rest and zone on '4 x 25 fly fast r:30'", (() => { const i = expand(p2).find((e) => e.item.stroke === "fly"); return !!i && i.item.restSec === 30 && i.item.zone === 4 && !i.item.zoneInferred; })());

// ---- Example 3: 2*(200+100) = 600 ; load 400*5/100 + 200*1/100 = 22 ; time (220*2)+(170)=610 s = 10.2
const p3 = parseSet(EX3);
check("ex3 indented repeat total 600", p3.totals.distance === 600, p3.totals.distance);
check("ex3 load 22, est 10.2", p3.totals.load === 22 && near(p3.totals.estMinutes, 10.2), [p3.totals.load, p3.totals.estMinutes]);
check("ex3 first item back @55 note 'hold'", (() => { const i = first(EX3); return i.stroke === "back" && i.intervalSec === 55 && i.zone === 4 && i.note === "hold"; })(), first(EX3));

// ---- Example 4: 1500 + 3*(200+100) = 2400 ; time 1125 + 3*(147+101.25) = 1869.75 s = 31.2
const p4 = parseSet(EX4);
check("ex4 rounds total 2400", p4.totals.distance === 2400, p4.totals.distance);
check("ex4 unlabeled leading lines -> 'Set', pull paddles", p4.sections[0].label === "Set" && expand(p4).some((e) => e.item.kind === "pull" && e.item.equipment[0] === "paddles"));
check("ex4 estMinutes 31.2", near(p4.totals.estMinutes, 31.2), p4.totals.estMinutes);

// ---- Single-line examples
const odd = first("16x25 (odd fly, even free) @30");
check("odd/even: 400 m, mixed, @30, note kept", dist("16x25 (odd fly, even free) @30") === 400 && odd.stroke === "mixed" && odd.intervalSec === 30 && odd.note === "odd fly, even free", odd);
const ba = first("5x100 @1:20 best avg");
check("best avg: 500 m, zone 4, @80, note", dist("5x100 @1:20 best avg") === 500 && ba.zone === 4 && !ba.zoneInferred && ba.intervalSec === 80 && ba.note === "best avg", ba);
check("400 IM", first("400 IM").stroke === "im" && dist("400 IM") === 400);
check("200 back/breast -> mixed", first("200 back/breast").stroke === "mixed");
check("unicode ×, *, plain x", dist("4 × 50") === 200 && dist("4*50") === 200 && dist("4x50") === 200 && dist("4 X 50") === 200);
check("distance units", dist("200m") === 200 && dist("1k") === 1000 && dist("1km") === 1000 && dist("1.5k") === 1500 && dist("50s") === 50 && dist("50y") === 50 && dist("4x50m") === 200);
check("bullets - • * and markdown bold", dist("- 4x50\n• 100\n* 200 easy\n**Main set**\n- 100") === 600, dist("- 4x50\n• 100\n* 200 easy\n**Main set**\n- 100"));

// ---- Inference
const strokes: Array<[string, string]> = [["fs", "free"], ["fc", "free"], ["fr", "free"], ["freestyle", "free"], ["crawl", "free"], ["bk", "back"], ["bc", "back"], ["backstroke", "back"], ["br", "breast"], ["bs", "breast"], ["breaststroke", "breast"], ["butterfly", "fly"], ["bf", "fly"], ["medley", "im"], ["ch", "choice"], ["any", "choice"], ["mix", "mixed"]];
check("stroke aliases", strokes.every(([w, s]) => first(`100 ${w}`).stroke === s), strokes.filter(([w, s]) => first(`100 ${w}`).stroke !== s));
check("default stroke free", first("100").stroke === "free");
check("kinds", first("100 k").kind === "kick" && first("100 pb").kind === "pull" && first("100 dr").kind === "drill" && first("100 fly kick").kind === "kick" && first("100 fly kick").stroke === "fly" && first("100").kind === "swim");
check("pull buoy + fins equipment", (() => { const a = first("100 pull buoy"); const b = first("100 kick fins"); return a.kind === "pull" && a.equipment[0] === "pull buoy" && b.equipment[0] === "fins"; })());
const zones: Array<[string, number]> = [["sprint", 5], ["max", 5], ["all out", 5], ["race pace", 4], ["fast", 4], ["broken", 4], ["threshold", 3], ["T-pace", 3], ["hard", 3], ["strong", 3], ["steady", 2], ["aerobic", 2], ["A2", 2], ["mod", 2], ["easy", 1], ["ez", 1], ["loose", 1]];
check("zone keywords", zones.every(([w, z]) => first(`Main\n100 free ${w}`).zone === z), zones.filter(([w, z]) => first(`Main\n100 free ${w}`).zone !== z));
check("highest zone keyword wins", first("100 easy sprint").zone === 5);
check("section default zones + inferred flag", (() => {
  const z = (txt: string): [number, boolean] => { const i = first(txt); return [i.zone, i.zoneInferred]; };
  return JSON.stringify([z("WU\n100"), z("CD\n100"), z("Kick set\n100"), z("Pre set\n100"), z("Main\n100"), z("Sprint set\n100"), z("Recovery\n100")]) ===
    JSON.stringify([[1, true], [1, true], [2, true], [2, true], [2, true], [5, true], [1, true]]);
})());
check("intervals: @ 1.30, @1'30, on 1:30, 1:30 TO, @55", ["4x50 @ 1.30", "4x50 @1'30", "4x50 on 1:30", "4x50 1:30 TO"].every((t) => first(t).intervalSec === 90) && first("4x50 @55").intervalSec === 55);
check("rest: r:20, r20, rest 20, 20s rest, :20 rest", ["4x50 r:20", "4x50 r20", "4x50 rest 20", "4x50 20s rest", "4x50 :20 rest"].every((t) => first(t).restSec === 20), ["4x50 r:20", "4x50 r20", "4x50 rest 20", "4x50 20s rest", "4x50 :20 rest"].map((t) => first(t).restSec));

// ---- Repeats
const nest = parseSet("2 x (3 x (2 x 50, 100), 200)");
check("nested inline repeat total 1600 and multiplied reps 12", nest.totals.distance === 1600 && expand(nest)[0].reps === 12, [nest.totals.distance, expand(nest)[0].reps]);
check("3 x (4 x 100) expands to 12 reps", expand(parseSet("3 x (4 x 100 free, 200 easy)"))[0].reps === 12);
check("'x2' and '2 x' headers", dist("x2\n  100\n  50") === 300 && dist("2 x\n  100") === 200);
check("deeper indent nests", dist("2x\n  3x\n    50\n  100") === 500, dist("2x\n  3x\n    50\n  100"));
check("header with nothing under it -> warning, no crash", (() => { const p = parseSet("100\n\n2x"); return p.warnings.length === 1 && p.totals.distance === 100; })());

// ---- Rest, and rounds without indenting (typed on a phone)
const aer = `WU 400 Free/Back

6x50 Drill Alt Back/Free

200 Steady Free @10s Rest
150 Steady Free @10s Rest
100 Steady Free @10s Rest
50 Steady Free @10s Rest

3 Mins Rest

200 Steady Free @10s Rest
150 Steady Free @10s Rest
100 Steady Free @10s Rest
50 Steady Free @10s Rest

3 Mins Rest

200 Steady Back @10s Rest 3 UW Kick Off Every Wall
150 Steady Back @10s Rest 3 UW Kick Off Every Wall
100 Steady Back @10s Rest 3 UW Kick Off Every Wall
50 Steady Back @10s Rest 3 UW Kick Off Every Wall

3 Mins Rest

100 Back @10s Rest
75 Back @10s Rest
50 Back @10s Rest
25 Back All 10m UW Phase Minimum`;
const pa = parseSet(aer);
check("aerobic set: 2450 m, no kick, no warnings", pa.totals.distance === 2450 && pa.totals.byKind.kick === 0 && pa.warnings.length === 0, [pa.totals, pa.warnings]);
check("aerobic set: about 44 min", pa.totals.estMinutes > 42 && pa.totals.estMinutes < 47, pa.totals.estMinutes);
check("aerobic set: only the 400 is warm-up", pa.totals.byZone[1] === 400, pa.totals.byZone);
check("wall kicks stay as a note", (() => { const i = expand(pa).find((e) => /UW Kick/.test(e.item.note))?.item; return i?.stroke === "back" && i.kind === "swim" && i.restSec === 10; })());
const mins = (t: string): number => parseSet(t).totals.estMinutes;
check("aerobic 200: 2:30 free, 2:45 back (plus 10 s)", near(mins("200 steady free @10s rest"), 2.7) && near(mins("200 steady back @10s rest"), 2.9), [mins("200 steady free @10s rest"), mins("200 steady back @10s rest")]);
const rests: Array<[string, number]> = [["200 @10s rest", 10], ["200 @ 10 sec rest", 10], ["200 @10 rest", 10], ["200 @10s", 10], ["200 @10", 10], ["200 with 15 seconds rest", 15], ["200 free, 20s rest", 20], ["200 1 min rest", 60], ["200 1:30 rest", 90], ["200 1 min 30 rest", 90], ["200 free 10s RI", 10]];
check("ways of writing rest", rests.every(([t, s]) => { const i = first(t); return i.restSec === s && i.intervalSec === null && dist(t) === 200; }), rests.filter(([t, s]) => first(t).restSec !== s || dist(t) !== 200).map(([t]) => [t, first(t)]));
check("interval and rest together", (() => { const i = first("4x50 @1:30 rest 20"); const j = first("4x100 @1:30 20s rest"); return i.intervalSec === 90 && i.restSec === 20 && j.intervalSec === 90 && j.restSec === 20; })());
check("a number after the rest is not the rest", ["200 @10s Rest 3 UW Kick Off Every Wall", "200 @10 rest 3 UW kicks", "200 @10s rest 15m UW each wall"].every((t) => first(t).restSec === 10) && first("4x50 @90s rest 20").restSec === 20 && first("4x50 @90s rest 20").intervalSec === 90);
check("quick but real intervals stay", first("8x25 @20").intervalSec === 20 && first("8x50 @35").intervalSec === 35 && first("10x100 @1:10").intervalSec === 70);
check("rest lines add time, not metres", ["3 mins rest", "3:00 rest", "rest 3 mins", "3.00 RestAfter Set", "180s rest"].every((r) => dist(`200\n${r}`) === 200 && near(mins(`200\n${r}`), 5.5)), ["3 mins rest", "3:00 rest", "rest 3 mins", "3.00 RestAfter Set", "180s rest"].map((r) => [dist(`200\n${r}`), mins(`200\n${r}`)]));
const block = "200 free\n100 back";
const ways = [`2 rounds\n${block}`, `2 rounds:\n${block}`, `2 rounds of\n${block}`, `2 x\n${block}`, `2 sets\n\n${block}`, `${block}\n2 rounds`, `${block}\nx2`, `${block}\n\n2 rounds of that`, `${block}\nrepeat x2`, "2 rounds: 200 free, 100 back", "2 rounds of 200 free, 100 back"];
check("ways of writing rounds", ways.every((w) => dist(`${w}\n\n50 easy`) === 650 && parseSet(w).warnings.length === 0), ways.map((w) => dist(`${w}\n\n50 easy`)));
check("rounds cover one block only", dist(`400\n\n2 rounds\n${block}\n\n3 mins rest\n\n3 rounds\n50\nCD 100`) === 1250, dist(`400\n\n2 rounds\n${block}\n\n3 mins rest\n\n3 rounds\n50\nCD 100`));
check("rest inside rounds is repeated", near(mins("2 rounds\n200 free\n1 min rest"), 7), mins("2 rounds\n200 free\n1 min rest"));

// ---- Robustness
check("a line whose metres can't be read warns", (() => { const p = parseSet("Coach says 8 lots of 50\n400 free"); return p.warnings.length === 1 && p.totals.distance === 400; })());
const junk = parseSet("Coach says keep it smooth\n400 free\nSomething with no numbers");
check("remarks kept as notes, no warning", junk.totals.distance === 400 && junk.warnings.length === 0 && junk.sections[0].nodes.filter((x) => x.type === "note").length === 2, junk.warnings);
check("garbage never throws", ["@@@ (((( )))) x x x 12:", "((", ")))", "x", "0 x 0", "99999 x 99999", "\t\t\n  \n-", "4x50 (", "1:30 TO", "3 x ()"].every((t) => { try { parseSet(t); return true; } catch { return false; } }));
const empty = parseSet("");
check("empty input -> zero totals, no sections", empty.totals.distance === 0 && empty.totals.estMinutes === 0 && empty.totals.load === 0 && empty.sections.length === 0 && empty.warnings.length === 0);
check("whitespace-only input -> zero", dist("  \n\n \t ") === 0);
check("custom label title-cased", parseSet("aerobic block:\n400 free").sections[0].label === "Aerobic Block");

// ---- Round trip
const cases = [EX1, EX2, EX3, EX4, "16x25 (odd fly, even free) @30", "5x100 @1:20 best avg", "2 x (3 x (2 x 50, 100), 200)", "Sprint set\n8x25 r:20\nCoach says smooth\n4x50 pull buoy @1:00 fast", "aerobic block:\n10x100 kick fins steady r:15", aer, `WU 400\n\n2 rounds\n${block}\n1 min rest\n\n3 mins rest\n\n200 easy`];
cases.forEach((c, i) => {
  const a = parseSet(c);
  const f = formatSet(a);
  const b = parseSet(f);
  check(`round trip #${i + 1} keeps totals`, JSON.stringify(a.totals) === JSON.stringify(b.totals), { f, a: a.totals, b: b.totals });
});
check("formatSet shape", formatSet(p1).includes("Main set\n3 × (4 × 100 free @1:30 — desc 1-4, 200 free easy)") && formatSet(p1).endsWith("Total 3,600 m"), formatSet(p1));
check("formatSet is idempotent", formatSet(parseSet(formatSet(p1))) === formatSet(p1));

// ---- Sheets
const rows = toSheetRows(p1, { date: "2026-12-20", session: "AM squad" });
check("sheet header + 8 leaves + blank + total = 11 rows", rows.length === 11 && rows[0].join(",") === "Date,Session,Section,Reps,Distance (m),Stroke,Type,Interval,Zone,Metres,Notes", rows.length);
check("sheet column count constant (11)", rows.every((r) => r.length === 11));
const main = rows.find((r) => r[4] === "100" && r[2] === "Main set");
check("3 x (4 x 100) row: reps 12, metres 1200, interval 1:30", !!main && main[3] === "12" && main[9] === "1200" && main[7] === "1:30", main);
check("sheet total row", rows[rows.length - 1][2] === "Total" && rows[rows.length - 1][9] === "3600" && rows[rows.length - 2].every((c) => c === ""));
const nasty = parseSet("4x50 free (hold\ttab\nline)");
const nastyTsv = toTSV(nasty, { date: "a\tb", session: "c\nd" });
check("TSV cells contain no tabs/newlines", nastyTsv.split("\n").every((l) => l.split("\t").length === 11) && toSheetRows(nasty, { date: "a\tb", session: "c\nd" }).flat().every((c) => !/[\t\n\r]/.test(c)), nastyTsv);
check("TSV line count and empty-set sheet", toTSV(p1).split("\n").length === 11 && toSheetRows(empty).length === 3);

console.log(`\n${n - fails}/${n} checks passed`);
if (fails) process.exit(1);
