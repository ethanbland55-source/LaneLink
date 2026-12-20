import { parseExportText, parseWhen } from "../lib/fitdaysexport";
let fail = 0;
const eq = (n: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const T = "Time\tWeight\tBMI\tBody Fat\tFat Mass\tMuscle Rate\tMuscle Mass\tSkeletal Muscle\tBone Mass\tProtein\tProtein Mass\tBody Water\tWater Weight\tSubcutaneous Fat\tVisceral Fat\tBody Age\tWHR\tBMR\tFat-free Body Weight\tIdeal Body Weight\tObesity Level\tBody Type\n" +
  "Dec.7,2026 11:21\t75.7kg\t22.6\t12.2%\t9.2kg\t81.8%\t61.9kg\t50.2%\t4.4kg\t17.5%\t13.2kg\t64.3%\t48.7kg\t8.8%\t2.0\t18\t0.84\t1804kcal\t66.3kg\t73.7kg\t--\t--\n" +
  "Sep.13,2026 20:00\t79.5kg\t23.7\t14.9%\t11.8kg\t79.3%\t63.0kg\t48.7%\t4.5kg\t17.0%\t13.5kg\t62.3%\t49.5kg\t10.7%\t3.0\t19\t0.94\t1830kcal\t67.5kg\t73.7kg\t--\t--\n";
const r = parseExportText(T);
eq("rows", r.length, 2);
eq("dec 7", r[0], { day: "2026-12-07", time: "11:21", fields: { weight_kg: 75.7, bf_pct: 12.2, muscle_kg: 61.9, skeletal_pct: 50.2, bone_kg: 4.4, protein_pct: 17.5, water_pct: 64.3, subq_fat_pct: 8.8, visceral_fat: 2, body_age: 18, bmr_kcal: 1804 } });
eq("sep visceral", r[1].fields.visceral_fat, 3);
eq("pipe table", parseExportText(T.replace(/\t/g, " | "))[0].fields.bmr_kcal, 1804);
eq("iso date", parseWhen("2026-12-07 07:05"), { day: "2026-12-07", time: "07:05" });
console.log(fail ? `${fail} failed` : "fitdaysexport: all pass");
