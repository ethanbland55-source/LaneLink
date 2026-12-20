import { toReading, passwordDigests } from "../lib/fitdayscloud";
let fail = 0;
const ok = (c: boolean, m: string) => { if (!c) { fail++; console.log("FAIL", m); } };

const d = passwordDigests("abc");
ok(/^[0-9A-F]{32}$/.test(d.passwordHash) && d.passwordHash !== d.passwordHashV1, "digests");

const r = toReading({
  recordId: 991, dataAt: 1766217720000, weight: 76.3,
  bodyComposition: { bodyFat: 12.1, muscleMass: 62.6, water: 64.5, boneMass: 4.5, visceralFat: 2, subcutaneousFat: 8.7, skeletalMuscle: 50.3, protein: 17.6, bmr: 1819, physicalAge: 18, impedance: 512,
    segment: { leftArmMuscle: 3.9, leftArmFat: 0.3, rightArmMuscle: 3.9, rightArmFat: 0.3, trunkMuscle: 29.2, trunkFat: 4.2, leftLegMuscle: 11.0, leftLegFat: 1.6, rightLegMuscle: 11.0, rightLegFat: 1.6, leftArmFatPercent: 9 } },
})!;
ok(r.weight === 76.3, "weight");
ok(r.fields.bf_pct === 12.1 && r.fields.muscle_kg === 62.6 && r.fields.bmr_kcal === 1819, "comp");
ok(r.fields.seg_la_muscle_kg === 3.9 && r.fields.seg_la_fat_kg === 0.3, "left arm " + r.fields.seg_la_fat_kg);
ok(r.fields.seg_tr_muscle_kg === 29.2 && r.fields.seg_rl_fat_kg === 1.6, "trunk/right leg");
ok(!r.weightOnly, "scan");
ok(r.at.toISOString().startsWith("2025-12-20"), "ms epoch");

const w = toReading({ id: "x", measureTime: "2026-12-20T07:41:00Z", weight: 76.0 })!;
ok(w.weightOnly && w.fields.bf_pct == null, "weight only");

const n = toReading({ dataId: 5, dataAt: 1766217720, weight: 7630, bodyFat: 12 })!;
ok(n.weight === 76.3, "scaled weight " + n.weight);

console.log(fail ? `${fail} failed` : "fitdayscloud: all pass");
