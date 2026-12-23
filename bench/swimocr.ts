/** Run: npx tsx bench/swimocr.ts */
import { tidySet } from "../lib/swimocr";
import { layout, type Piece } from "../lib/ocrcore";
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
console.log(`${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
