/** Run: npx tsx bench/swimocr.ts */
import { tidySet } from "../lib/swimocr";
import { layout, unstack, type Piece } from "../lib/ocrcore";
import { formatSet, parseSet } from "../lib/swimset";
let fails = 0, n = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  n++;
  if (got !== want) { fails++; console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};
const t: [string, string][] = [
  ["4xl00 free a1:30", "4 x 100 free @1:30"],
  ["8 x 5O sprin+ @l:0O", "8 x 50 sprint @1:00"],
  ["Wain", "Main"], ["2OO easy", "200 easy"], ["400free", "400 free"], ["wu400 free1:30", "wu 400 free1:30"],
  ["10 × 100 1M @1;40", "10 x 100 IM @1:40"], ["10 x 100 IW a1:40", "10 x 100 IM @1:40"],
  ["8 x 25 fly sprint @o:45", "8 x 25 fly sprint @0:45"],
  ["3×(4x100a1:30desc,200easy)", "3 x (4 x 100 @1:30 desc, 200 easy)"],
  ["5 x 200 +hreshold@2:50", "5 x 200 threshold @2:50"],
  ["10 x1001M @1:40", "10 x 100 IM @1:40"], ["4 x 50 IM 01:40", "4 x 50 IM @1:40"], ["Warm uP", "Warm up"],
  // left alone
  ["4 x 50 rest 01:30", "4 x 50 rest 01:30"], ["4 x 50 on 01:30", "4 x 50 on 01:30"], ["WU 100 IM", "WU 100 IM"],
  ["6 x 100 pull r:20", "6 x 100 pull r:20"], ["8 x 50s kick", "8 x 50s kick"], ["200m choice", "200m choice"],
  ["3 rounds:\n  4 x 50 free", "3 rounds:\n  4 x 50 free"], ["Push and Turn from wall", "Push and Turn from wall"],
  ["4 x 100 Free Decend @1:45", "4 x 100 Free Decend @1:45"], ["Coach Dai", "Coach Dai"], ["3 x 50 Turn and 25m LIFO", "3 x 50 Turn and 25m LIFO"],
  ["WU 400 free, 4 x 50 on 1:10", "WU 400 free, 4 x 50 on 1:10"],
  ["100 back in 1:10", "100 back in 1:10"], ["4 x 50 fly 0:45", "4 x 50 fly 0:45"], ["1k free", "1k free"], ["2x", "2x"],
];
for (const [a, b] of t) eq(a, tidySet(a), b);
for (const [, b] of t) eq(`stable: ${b}`, tidySet(b), b);
// Whatever the app itself writes must come through a clean read unchanged in distance.
const own = formatSet(parseSet("WU 400 free\nMain 3 x (4 x 100 @1:30 desc, 200 easy)\n8 x 50 sprint @1:00\nCD 200"));
eq("own format keeps distance", parseSet(tidySet(own)).totals.distance, 2800);
const pc = (text: string, x: number, y: number, w: number, a = 0): Piece => ({ text, conf: 1, cx: x + w / 2, cy: y, w, h: 30, a });
eq("layout joins a line and keeps indents", layout([pc("@1:00", 300, 101, 80), pc("3 rounds:", 10, 50, 140), pc("4 x 50", 60, 100, 100)]), "3 rounds:\n  4 x 50 @1:00");
// A tilted sheet with columns: the time column has slid up level with the row above.
const tilt = -0.03, at = (text: string, x: number, row: number, w: number) => pc(text, x, 100 + row * 36 + tilt * (x + w / 2), w, w > 150 ? tilt : 0.05);
eq("columns on a tilted sheet", layout([
  at("Warm Up", 0, 0, 120), at("1000 / 00:20", 740, 0, 160),
  at("8", 10, 1, 14), at("x", 100, 1, 14), at("25", 190, 1, 30), at("Drill IM Order", 280, 1, 200), at("00:40", 930, 1, 70),
  at("2", 10, 2, 14), at("x", 100, 2, 14), at("200", 190, 2, 44), at("Freestyle Middle 100 Fast", 280, 2, 320), at("03:40", 930, 2, 70),
  at("8 x 50M", 10, 3, 95), at("IM", 190, 3, 30), at("25 Fly / 25 Back Strong", 280, 3, 280), at("01:05", 930, 3, 70),
]), "Warm Up 1000 / 00:20\n8 x 25 Drill IM Order 00:40\n2 x 200 Freestyle Middle 100 Fast 03:40\n8 x 50M IM 25 Fly / 25 Back Strong 01:05");
{
  const b = (cx: number, cy: number, w: number, h: number) => ({ cx, cy, w, h, a: 0 });
  const got = unstack([b(300, 100, 200, 40), b(300, 140, 200, 40), b(300, 180, 200, 40), b(20, 140, 36, 120)]);
  eq("stacked digits split into rows", got.slice(3).map((q) => q.cy).join(), "100,140,180");
}
{
  // A page curling away: rows run level on the left and climb steeply on the right, a full row by the time column.
  const y = (x: number, r: number) => 100 + r * 34 - 34 * (x / 950) ** 2;
  const put = (text: string, x: number, r: number, w: number): Piece => ({ ...pc(text, x, y(x + w / 2, r), w), slope: (-68 * (x + w / 2)) / 950 ** 2 });
  eq("columns on a curled sheet", layout([
    put("Round Three", 0, 0, 170), put("1000", 880, 0, 70), put("Breast to Free turns", 5, 1, 250),
    put("10 x 50M", 5, 2, 120), put("IM", 190, 2, 40), put("25 Breast / 25 Free Strong", 260, 2, 340), put("01:05", 880, 2, 80),
    put("250M Mixed Free / Back", 5, 3, 330), put("05:15", 880, 3, 80), put("2.00 Rest after set", 5, 4, 230),
  ]), "Round Three 1000\nBreast to Free turns\n10 x 50M IM 25 Breast / 25 Free Strong 01:05\n250M Mixed Free / Back 05:15\n2.00 Rest after set");
}
eq("glued stroke code", tidySet("2x25FCSCull25 BK"), "2 x 25 FC Scull 25 BK");
eq("heading total dropped", tidySet("Warm Up 1000/00:20"), "Warm Up");
eq("glued time", tidySet("1 x 200 Freestyle, Good technique; Every 4th 25 Backstroke03:40"), "1 x 200 Freestyle, Good technique; Every 4th 25 Backstroke @3:40");
{
  const p = parseSet("1 x 200 Freestyle, Good technique @3:40\n8 x 50M IM 25 Fly/25 Back Strong @1:05\nRound Two 950\n2:00 Rest After Set");
  eq("remarks add no metres", p.totals.distance, 600);
  eq("no false warnings", p.warnings.length, 0);
  eq("comma keeps interval", p.totals.estMinutes, 14.3); // 3:40 + 8 x 1:05 + the 2:00 rest
  eq("breakdown kept, re-parses the same", JSON.stringify(parseSet(formatSet(p)).totals), JSON.stringify(p.totals));
}
console.log(`${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
