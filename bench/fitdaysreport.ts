import { readFileSync } from "node:fs";
import { parseReport } from "../lib/fitdaysreport";
let fail = 0;
const eq = (n: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const page = readFileSync(process.argv[2] ?? "bench/fixtures/fitdays-report.txt", "utf8") /* OCR text of a real report; kept out of git */;
const r = parseReport(page, {
  fatL: "0.4 kg\n53.1 %\nLow\n5.0 kg\n105.2 %\nStandard\n1.8 kg\n94.2 %\nStandard",
  fatR: "0.4 kg\n53.8 %\nLow\n1.8 kg\n94.5 %\nStandard",
  musL: "3.9 kg\n113.3 %\nStandard\n29.4 kg\n106.5 %\nStandard\n11.1 kg\n115.4 %\nExcellent",
  musR: "3.9kg\n113.4 %\nStandard\n11.1 kg\n115.5 %\nExcellent",
});
eq("when", [r.day, r.time], ["2026-12-21", "12:01"]);
eq("values", r.values, {
  weight_kg: 78.1, bf_pct: 13.4, bone_kg: 4.5, protein_pct: 17.3, water_pct: 63.4, muscle_kg: 63, skeletal_pct: 49.5,
  visceral_fat: 2, bmr_kcal: 1830, subq_fat_pct: 9.6, body_age: 18,
  seg_la_fat_kg: 0.4, seg_tr_fat_kg: 5, seg_ll_fat_kg: 1.8, seg_ra_fat_kg: 0.4, seg_rl_fat_kg: 1.8,
  seg_la_muscle_kg: 3.9, seg_tr_muscle_kg: 29.4, seg_ll_muscle_kg: 11.1, seg_ra_muscle_kg: 3.9, seg_rl_muscle_kg: 11.1,
});
eq("impedance", r.impedance, { khz20: [270, 274.3, 24.5, 263.8, 268.4], khz100: [234.1, 236.7, 21.5, 226.5, 230.1] });
console.log(fail ? `${fail} failed` : "fitdaysreport: all pass");
