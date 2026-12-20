/** Run: npx tsx bench/season.ts — checks lib/season.ts and lib/dates.ts against concrete calendars. */
import { addDays, daysBetween, eachDay, isoWeekKey, weekStart, weekdayOf } from "../lib/dates";
import { swimDay, swimRange, taperCompliance, weekVolumeCheck, taperStartDay, type Meet } from "../lib/season";

let fails = 0;
let n = 0;
function check(name: string, ok: boolean, detail = "") {
  n++;
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + detail}`);
}
function eq<T>(name: string, got: T, want: T) {
  check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
}

const A: Meet = { id: "a1", name: "County Champs", start: "2027-03-20", end: "2027-03-21", course: "LC", priority: "A" };
const ph = (d: string, m: Meet[]) => swimDay(d, m).phase;

// dates
eq("weekdayOf 2027-03-20 is sat", weekdayOf("2027-03-20"), "sat");
eq("weekStart of Sunday 2027-03-21", weekStart("2027-03-21"), "2027-03-15");
eq("addDays across month end", addDays("2027-02-27", 3), "2027-03-02");
eq("daysBetween across UK spring DST (2027-03-28)", daysBetween("2027-03-27", "2027-03-29"), 2);
eq("daysBetween across UK autumn DST (2027-10-31)", daysBetween("2027-10-30", "2027-11-01"), 2);
eq("eachDay inclusive count", eachDay("2027-03-26", "2027-03-30").length, 5);
eq("isoWeekKey 2027-01-01 belongs to 2026-W53", isoWeekKey("2027-01-01"), "2026-W53");

// A meet taper
eq("14 out is taper75", ph("2027-03-06", [A]), "taper75");
eq("15 out is build", ph("2027-03-05", [A]), "build");
eq("8 out is taper75", ph("2027-03-12", [A]), "taper75");
eq("7 out is taper75", ph("2027-03-13", [A]), "taper75");
eq("6 out is taper50", ph("2027-03-14", [A]), "taper50");
eq("3 out is taper50", ph("2027-03-17", [A]), "taper50");
eq("2 out is rest", ph("2027-03-18", [A]), "rest");
eq("1 out is rest, 0%", swimDay("2027-03-19", [A]).volumePct, 0);
eq("meet day 1", ph("2027-03-20", [A]), "meet");
eq("meet day 2", ph("2027-03-21", [A]), "meet");
eq("day after meet is recover 60%", [ph("2027-03-22", [A]), swimDay("2027-03-22", [A]).volumePct], ["recover", 60]);
eq("2nd day after is recover", ph("2027-03-23", [A]), "recover");
eq("3rd day after is build", ph("2027-03-24", [A]), "build");
eq("label for rest", swimDay("2027-03-18", [A]).label, "No swim — 2 days to County Champs");
eq("label for meet", swimDay("2027-03-20", [A]).label, "Race day — County Champs");
eq("label for taper75", swimDay("2027-03-10", [A]).label, "Taper · 75% volume");
eq("swimRange length", swimRange("2027-03-01", "2027-03-31", [A]).length, 31);

// B meet
const B: Meet = { id: "b1", name: "Open Meet", start: "2027-03-20", end: "2027-03-20", course: "SC", priority: "B" };
eq("B meet: no taper 10 out", ph("2027-03-10", [B]), "build");
eq("B meet: meet day still wins", ph("2027-03-20", [B]), "meet");
eq("B meet: no recovery after", ph("2027-03-21", [B]), "build");
const C: Meet = { ...B, id: "c1", priority: "C" };
eq("C meet day wins", ph("2027-03-20", [C]), "meet");

// full send with fullSendFrom 10 days out
const Bfs: Meet = { ...B, fullSend: true, fullSendFrom: "2027-03-10" };
eq("full send: day before the switch (11 out) is build", ph("2027-03-09", [Bfs]), "build");
eq("full send: switch day (10 out) is taper75", ph("2027-03-10", [Bfs]), "taper75");
eq("full send: 6 out is taper50", ph("2027-03-14", [Bfs]), "taper50");
eq("full send: taperStartDay", taperStartDay(Bfs), "2027-03-10");
eq("full send: recovery after", ph("2027-03-21", [Bfs]), "recover");
// before switch, still tapering toward another A meet
const A0: Meet = { id: "a0", name: "Early A", start: "2027-03-18", end: "2027-03-18", course: "SC", priority: "A" };
eq("before the switch a different A meet still tapers", ph("2027-03-09", [A0, Bfs]), "taper75");

// overlapping tapers: nearest wins
const A2: Meet = { id: "a2", name: "Nationals", start: "2027-04-10", end: "2027-04-14", course: "LC", priority: "A" };
eq("two A meets 3 weeks apart: 14 out of the second is taper75", ph("2027-03-27", [A, A2]), "taper75");
eq("two A meets: between them (recover over)", ph("2027-03-24", [A, A2]), "build");
eq("two A meets: 5 days after meet 1 is build", ph("2027-03-26", [A, A2]), "build");
const near: Meet = { id: "a3", name: "Quick Turn", start: "2027-03-30", end: "2027-03-30", course: "SC", priority: "A" };
eq("overlap: 4 days after meet 1, taper to nearer meet 3", swimDay("2027-03-24", [A, near]).meet?.id, "a3");
eq("overlap: rest beats recover", ph("2027-03-22", [A, { ...near, start: "2027-03-24", end: "2027-03-24" }]), "rest");

// DST: UK clocks change 2027-03-28 and 2027-10-31
const dstA: Meet = { id: "d", name: "Spring Open", start: "2027-04-03", end: "2027-04-03", course: "SC", priority: "A" };
eq("DST: 14 out spans clocks changing still taper75", ph("2027-03-20", [dstA]), "taper75");
eq("DST: 6 out is taper50 (clock-change day 03-28 = 6 out)", ph("2027-03-28", [dstA]), "taper50");
eq("DST: daysOut across spring change", swimDay("2027-03-27", [dstA]).daysOut, 7);
const autumn: Meet = { id: "e", name: "Winter Open", start: "2027-11-06", end: "2027-11-06", course: "SC", priority: "A" };
eq("DST autumn: 7 out", [ph("2027-10-30", [autumn]), swimDay("2027-10-30", [autumn]).daysOut], ["taper75", 7]);
eq("DST autumn: 14 out", ph("2027-10-23", [autumn]), "taper75");
eq("DST autumn: 15 out", ph("2027-10-22", [autumn]), "build");

// compliance: baseline 5000 m on swim build days in the 21 days before 2027-03-06
const log: { day: string; metres: number }[] = [];
for (const d of eachDay("2027-02-13", "2027-03-05")) log.push({ day: d, metres: weekdayOf(d) === "sun" ? 0 : 5000 });
log.push({ day: "2027-03-08", metres: 3750 }); // taper75 on target
log.push({ day: "2027-03-09", metres: 5000 }); // over
log.push({ day: "2027-03-10", metres: 1000 }); // under
log.push({ day: "2027-03-11", metres: 0 }); // not swum
log.push({ day: "2027-03-15", metres: 2500 }); // taper50 ok
log.push({ day: "2027-03-18", metres: 1500 }); // rest broken
log.push({ day: "2027-03-19", metres: 0 }); // rest ok
const comp = taperCompliance(log, [A]);
const st = (d: string) => comp.find((r) => r.day === d)!;
eq("compliance: build day is n/a", st("2027-03-01").status, "n/a");
eq("compliance: taper75 target 3750", st("2027-03-08").target, 3750);
eq("compliance: on target ok", st("2027-03-08").status, "ok");
eq("compliance: over", st("2027-03-09").status, "over");
eq("compliance: under", st("2027-03-10").status, "under");
eq("compliance: not swum is n/a", st("2027-03-11").status, "n/a");
eq("compliance: taper50 ok", st("2027-03-15").status, "ok");
eq("compliance: rest-broken", st("2027-03-18").status, "rest-broken");
eq("compliance: rest honoured", st("2027-03-19").status, "ok");
eq("compliance: baselineFrom override shifts the window", taperCompliance(log, [A], "2027-03-08").find((r) => r.day === "2027-03-08")!.target, 3750);

// weekly
const wk = weekVolumeCheck(log, [A]);
const w10 = wk.find((w) => w.weekStart === "2027-03-08")!;
check("weekly: week of 03-08 reported", !!w10);
eq("weekly: target = 75%×5 taper75 days(03-08..03-13)+ 50%×(03-14,03-15..)", Math.round(w10.target ?? -1), Math.round(5000 * (0.75 * 6 + 0.5 * 1)));
eq("weekly: actual sum", w10.actual, 3750 + 5000 + 1000);
eq("weekly: under flagged", w10.status, "under");
check("weekly: build-only week not reported", !wk.some((w) => w.weekStart === "2027-02-15"));

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
