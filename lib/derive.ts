/**
 * Filling in what Fitdays works out on the phone and never uploads: BMR,
 * subcutaneous fat, visceral fat and the five body segments.
 *
 * Fitdays derives all of these from the same impedance reading that gives
 * body fat and muscle, so on a given scale they move in lock-step with those.
 * Rather than guess its formulas, Lane learns them from your own full scans
 * (the screenshots you've logged): a least-squares fit of each value against
 * muscle mass, fat mass and weight. With your history the fits land within
 * the scale's own rounding (see bench/derive.ts).
 */

export type ScanRow = Record<string, number | null | undefined> & { weight_kg?: number | null; bf_pct?: number | null; muscle_kg?: number | null };

const SEGS = ["la", "ra", "tr", "ll", "rl"] as const;
export const DERIVED = [
  "bmr_kcal", "subq_fat_pct", "visceral_fat",
  ...SEGS.flatMap((s) => [`seg_${s}_muscle_kg`, `seg_${s}_fat_kg`]),
] as const;
export type DerivedKey = (typeof DERIVED)[number];

type Feat = (r: { weight_kg: number; bf_pct: number; muscle_kg: number }) => number[];
const fatKg = (r: { weight_kg: number; bf_pct: number }) => (r.weight_kg * r.bf_pct) / 100;

const FEATURES: Record<DerivedKey, Feat> = {
  bmr_kcal: (r) => [r.muscle_kg, r.weight_kg - fatKg(r) - r.muscle_kg],
  subq_fat_pct: (r) => [r.bf_pct],
  visceral_fat: (r) => [r.bf_pct, r.weight_kg],
  ...(Object.fromEntries(
    SEGS.flatMap((s) => [
      [`seg_${s}_muscle_kg`, (r: any) => [r.muscle_kg]],
      [`seg_${s}_fat_kg`, (r: any) => [fatKg(r)]],
    ]),
  ) as Record<string, Feat>),
} as Record<DerivedKey, Feat>;

const ROUND: Partial<Record<DerivedKey, number>> = { bmr_kcal: 1, visceral_fat: 1 };

/** Ordinary least squares with an intercept and a little ridge so tiny samples stay sane. */
function ols(X: number[][], y: number[]): number[] {
  const A = X.map((r) => [1, ...r]);
  const k = A[0].length;
  const M = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => A.reduce((s, r) => s + r[i] * r[j], 0) + (i === j && i > 0 ? 1e-6 : 0)));
  const v = Array.from({ length: k }, (_, i) => A.reduce((s, r, n) => s + r[i] * y[n], 0));
  // Gaussian elimination
  for (let i = 0; i < k; i++) {
    let p = i;
    for (let r = i + 1; r < k; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    [v[i], v[p]] = [v[p], v[i]];
    for (let r = 0; r < k; r++) {
      if (r === i || !M[i][i]) continue;
      const f = M[r][i] / M[i][i];
      for (let c = i; c < k; c++) M[r][c] -= f * M[i][c];
      v[r] -= f * v[i];
    }
  }
  return v.map((x, i) => (M[i][i] ? x / M[i][i] : 0));
}

export type Model = Partial<Record<DerivedKey, { coef: number[]; n: number }>>;

const ok = (r: ScanRow) => r.weight_kg != null && r.bf_pct != null && r.muscle_kg != null;

/** Learn each value from the scans that have it. Needs 5+ scans per value. */
export function learn(rows: ScanRow[]): Model {
  const m: Model = {};
  for (const key of DERIVED) {
    const have = rows.filter((r) => ok(r) && r[key] != null);
    if (have.length < 5) continue;
    const X = have.map((r) => FEATURES[key](r as any));
    const y = have.map((r) => Number(r[key]));
    m[key] = { coef: ols(X, y), n: have.length };
  }
  return m;
}

/** Fill the missing values of one reading from the model. */
export function fill(model: Model, r: ScanRow): Partial<Record<DerivedKey, number>> {
  const out: Partial<Record<DerivedKey, number>> = {};
  if (!ok(r)) return out;
  for (const key of DERIVED) {
    const f = model[key];
    if (!f || r[key] != null) continue;
    const x = FEATURES[key](r as any);
    const v = f.coef[0] + x.reduce((s, xi, i) => s + xi * f.coef[i + 1], 0);
    const step = ROUND[key] ?? 0.1;
    out[key] = Math.round(v / step) * step;
    if (step < 1) out[key] = Math.round(out[key]! * 10) / 10;
  }
  return out;
}
