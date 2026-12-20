/**
 * Pull a scan's numbers out of Fitdays screenshot text (after OCR).
 *
 * Fitdays shows each measurement as a label with a value and unit nearby —
 * "Body Fat 12.1 %", "Muscle Mass 62.6kg", "Visceral Fat 2" — and the
 * segmental screens list Left Arm / Right Arm / Trunk / Left Leg / Right Leg
 * with a kg figure each, under a heading that says whether it's muscle or fat.
 * OCR text is messy (labels and values can land on separate lines, "kg" may
 * read as "ka"), so this looks for each label and takes the first plausible
 * number after it within a short distance. Anything it isn't sure of is left
 * blank: the screen always shows the result for you to check before saving.
 */

export type ScanFields = Partial<Record<
  | "weight_kg" | "bf_pct" | "muscle_kg" | "water_pct" | "bone_kg" | "visceral_fat" | "subq_fat_pct"
  | "skeletal_pct" | "protein_pct" | "bmr_kcal" | "body_age"
  | "seg_la_muscle_kg" | "seg_ra_muscle_kg" | "seg_tr_muscle_kg" | "seg_ll_muscle_kg" | "seg_rl_muscle_kg"
  | "seg_la_fat_kg" | "seg_ra_fat_kg" | "seg_tr_fat_kg" | "seg_ll_fat_kg" | "seg_rl_fat_kg",
  number
>>;

type Rule = { key: keyof ScanFields; labels: RegExp; min: number; max: number };

const RULES: Rule[] = [
  { key: "weight_kg", labels: /\bweight\b(?!\s*control)/i, min: 30, max: 250 },
  { key: "bf_pct", labels: /body\s*fat(?!\s*mass)(?:\s*rate|\s*%|\s*percentage)?/i, min: 3, max: 60 },
  { key: "subq_fat_pct", labels: /subcutaneous\s*fat/i, min: 1, max: 60 },
  { key: "visceral_fat", labels: /visceral\s*fat/i, min: 1, max: 60 },
  { key: "skeletal_pct", labels: /skeletal\s*muscle/i, min: 10, max: 80 },
  { key: "muscle_kg", labels: /muscle\s*mass/i, min: 10, max: 150 },
  { key: "water_pct", labels: /(body\s*)?water/i, min: 20, max: 80 },
  { key: "bone_kg", labels: /bone\s*mass/i, min: 0.5, max: 10 },
  { key: "protein_pct", labels: /\bprotein\b/i, min: 5, max: 40 },
  { key: "bmr_kcal", labels: /\bbmr\b|basal\s*metabolic/i, min: 600, max: 4500 },
  { key: "body_age", labels: /(body|metabolic)\s*age/i, min: 5, max: 120 },
];

const SEGS: { id: "la" | "ra" | "tr" | "ll" | "rl"; re: RegExp }[] = [
  { id: "la", re: /left\s*arm/i },
  { id: "ra", re: /right\s*arm/i },
  { id: "tr", re: /trunk|torso/i },
  { id: "ll", re: /left\s*leg/i },
  { id: "rl", re: /right\s*leg/i },
];

function clean(text: string): string {
  return text
    .replace(/[|]/g, " ")
    .replace(/(\d)\s*[,]\s*(\d)/g, "$1.$2") // 12,1 → 12.1
    .replace(/\bO(?=\d)|(?<=\d)O\b/g, "0")
    .replace(/k\s*[gq9a]\b/gi, "kg");
}

function numberAfter(text: string, from: number, min: number, max: number, window = 60): number | null {
  const slice = text.slice(from, from + window);
  const re = /(\d{1,4}(?:\.\d{1,2})?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(slice))) {
    const v = Number(m[1]);
    if (v >= min && v <= max) return v;
  }
  return null;
}

export function parseFitdays(raw: string): ScanFields {
  const text = clean(raw);
  const out: ScanFields = {};
  for (const r of RULES) {
    const m = r.labels.exec(text);
    if (!m) continue;
    const v = numberAfter(text, m.index + m[0].length, r.min, r.max);
    if (v != null) out[r.key] = v;
  }
  // Segments: decide muscle vs fat by the nearest heading above each block.
  for (const s of SEGS) {
    const re = new RegExp(s.re.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const before = text.slice(Math.max(0, m.index - 400), m.index).toLowerCase();
      const fatAt = Math.max(before.lastIndexOf("fat"));
      const musAt = Math.max(before.lastIndexOf("muscle"));
      const kind = fatAt > musAt ? "fat" : "muscle";
      const v = numberAfter(text, m.index + m[0].length, kind === "fat" ? 0.1 : 0.5, kind === "fat" ? 30 : 60, 30);
      if (v != null) (out as any)[`seg_${s.id}_${kind}_kg`] ??= v;
    }
  }
  return out;
}
