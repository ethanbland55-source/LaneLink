/** Run: npx tsx bench/rest.ts */
import { restFor, restState, restAfterSet, REST_STRENGTH_5 } from "../lib/rest";
let fails = 0, n = 0;
function eq<T>(name: string, got: T, want: T) {
  n++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
}
const w = (min: number, ideal: number, max: number) => ({ min, ideal, max });
eq("strength 3", restFor({ kind: "strength", reps: 3 }), w(180, 210, 300));
eq("strength 5", restFor({ kind: "strength", reps: 5 }), w(150, 180, 240));
eq("strength 8", restFor({ kind: "strength", reps: 8 }), w(120, 150, 180));
eq("strength 4 uses the 5 window", restFor({ kind: "strength", reps: 4 }), w(150, 180, 240));
eq("strength 6-7 uses the 8 window", restFor({ kind: "strength", reps: 6 }), w(120, 150, 180));
eq("strength 12 generic fallback", restFor({ kind: "strength", reps: 12 }), w(90, 120, 150));
eq("loaded power", restFor({ kind: "power", reps: 3 }), w(150, 180, 240));
eq("plyo", restFor({ kind: "plyo", reps: 3 }), w(90, 120, 180));
eq("core", restFor({ kind: "core", reps: 10 }), w(45, 60, 90));
eq("taper strength", restFor({ kind: "strength", reps: 3, taper: true }), w(120, 150, 210));
eq("taper plyo", restFor({ kind: "plyo", reps: 3, taper: true }), w(120, 150, 210));
eq("taper power", restFor({ kind: "power", reps: 3, taper: true }), w(120, 150, 210));
eq("taper core stays core", restFor({ kind: "core", reps: 10, taper: true }), w(45, 60, 90));
eq("loadPct does not change windows", restFor({ kind: "strength", reps: 3, loadPct: 80 }), w(180, 210, 300));
const win = w(180, 210, 300);
eq("state 0 s short", restState(0, win), "short");
eq("state 179 short", restState(179, win), "short");
eq("state 180 ready (min inclusive)", restState(180, win), "ready");
eq("state 300 ready (max inclusive)", restState(300, win), "ready");
eq("state 301 long", restState(301, win), "long");
eq("result is a copy, not shared", (() => { const a = restFor({ kind: "core", reps: 5 }); a.min = 1; return restFor({ kind: "core", reps: 5 }).min; })(), 45);

// Per-set rest
{
  const a = restAfterSet(REST_STRENGTH_5, { setNo: 1, sets: 4, workoutFrac: 0 });
  const b = restAfterSet(REST_STRENGTH_5, { setNo: 3, sets: 4, workoutFrac: 0.6 });
  const c = restAfterSet(REST_STRENGTH_5, { setNo: 2, sets: 4, workoutFrac: 0.3, reps: 3, target: 5 });
  const d = restAfterSet(REST_STRENGTH_5, { setNo: 3, sets: 4, workoutFrac: 1, reps: 0, target: 5, weightKg: 200, suggestKg: 100 });
  console.log(`per-set: set1 ${a.ideal}s, last ${b.ideal}s, 2 short ${c.ideal}s, worst ${d.ideal}s`);
  if (!(a.ideal < 180 && b.ideal > 180 && c.ideal > restAfterSet(REST_STRENGTH_5, { setNo: 2, sets: 4, workoutFrac: 0.3 }).ideal && d.ideal === 245)) { console.log("FAIL per-set rest"); fails++; }
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
