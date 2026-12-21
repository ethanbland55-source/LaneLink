/**
 * Fitdays' "Body composition analysis report" (the full-page sheet you can
 * copy from the app), read by OCR. The page text gives the composition and
 * indicators; the four limb columns beside the body figures are read from
 * their own crops (`cols`) because the figures garble them in a full-page read.
 */

export type ReportFields = {
  day: string | null;
  time: string | null;
  values: Record<string, number>;
  impedance: { khz20: number[]; khz100: number[] } | null; // R arm, L arm, trunk, R leg, L leg
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const N = String.raw`(\d{1,4}(?:[.,]\d{1,2})?)`;

function after(text: string, label: RegExp, which = 0): number | null {
  const src = "(?:" + label.source.replace(/(?<!\\)\((?!\?)/g, "(?:") + ")";
  const m = new RegExp(src + String.raw`[^\d\n]{0,12}` + N + String.raw`\s*(?:\([^)]*\))?\s*` + (which ? N : ""), "i").exec(text);
  if (!m) return null;
  const v = Number(String(m[which ? 2 : 1]).replace(",", "."));
  return Number.isFinite(v) ? v : null;
}

/** "0.4 kg" values in reading order from one limb column crop. */
function kgs(col: string): number[] {
  return [...col.replace(/,/g, ".").matchAll(/(\d{1,2}\.\d)\s*k\s*g/gi)].map((m) => Number(m[1]));
}

export function parseReport(page: string, cols?: { fatL?: string; fatR?: string; musL?: string; musR?: string; other?: string }): ReportFields {
  const t = page.replace(/\r/g, "");
  const out: ReportFields = { day: null, time: null, values: {}, impedance: null };

  const when = /Testing\s*time[:\s]*([A-Za-z]{3})[a-z]*\.?\s*(\d{1,2})\s*,\s*(\d{4})\s+(\d{1,2}):(\d{2})/i.exec(t);
  if (when) {
    const mo = MONTHS.indexOf(when[1].toLowerCase());
    if (mo >= 0) {
      out.day = `${when[3]}-${String(mo + 1).padStart(2, "0")}-${when[2].padStart(2, "0")}`;
      out.time = `${when[4].padStart(2, "0")}:${when[5]}`;
    }
  }

  const v = out.values;
  const put = (k: string, x: number | null, lo: number, hi: number) => {
    if (x != null && x >= lo && x <= hi) v[k] = x;
  };
  put("weight_kg", after(t, /\bWeight(?!\s*(control|\())/), 30, 250);
  put("bf_pct", after(t, /Fat\s*Mass/, 1), 3, 60);
  if (v.bf_pct == null) put("bf_pct", after(t, /Body\s*fat\s*rate(?!\(%)/), 3, 60);
  put("bone_kg", after(t, /Bone\s*Mass/), 0.5, 10);
  put("protein_pct", after(t, /Protein\s*Mass/, 1), 5, 40);
  put("water_pct", after(t, /Water\s*Weight/, 1), 20, 80);
  put("muscle_kg", after(t, /\bMuscle\s*Mass(?!\s*%)/), 10, 150);
  put("skeletal_pct", after(t, /Skeletal\s*muscle(?!\s*\()/, 1), 10, 80);
  // "Other indicators" is read again from its own crop, which is more reliable.
  for (const src of [cols?.other ?? "", t]) {
    if (v.visceral_fat == null) put("visceral_fat", after(src, /Visceral\s*fat(\s*grade)?/), 1, 30);
    if (v.bmr_kcal == null) put("bmr_kcal", after(src, /Basal\s*metabolic\s*rate|\bBMR\b/), 600, 4500);
    if (v.subq_fat_pct == null) put("subq_fat_pct", after(src, /Subcutaneous\s*fat/), 1, 60);
    if (v.body_age == null) put("body_age", after(src, /Body\s*age/), 5, 120);
  }

  const imp = (k: string) => {
    const m = new RegExp(k + String.raw`\s*\(?kHz\)?[^\d]*` + Array(5).fill(N).join(String.raw`\s+`), "i").exec(t);
    return m ? m.slice(1, 6).map(Number) : null;
  };
  const a = imp("20"), b = imp("100");
  if (a && b) out.impedance = { khz20: a, khz100: b };

  // Limb columns. Left columns run arm → trunk → leg; right columns arm → leg.
  if (cols) {
    const seg = (k: string, x: number | undefined, lo: number, hi: number) => {
      if (x != null && x >= lo && x <= hi) v[k] = x;
    };
    const fl = kgs(cols.fatL ?? ""), fr = kgs(cols.fatR ?? ""), ml = kgs(cols.musL ?? ""), mr = kgs(cols.musR ?? "");
    if (fl.length >= 3) { seg("seg_la_fat_kg", fl[0], 0, 10); seg("seg_tr_fat_kg", fl[1], 0, 40); seg("seg_ll_fat_kg", fl[2], 0, 15); }
    if (fr.length >= 2) { seg("seg_ra_fat_kg", fr[0], 0, 10); seg("seg_rl_fat_kg", fr[fr.length - 1], 0, 15); }
    if (ml.length >= 3) { seg("seg_la_muscle_kg", ml[0], 0.5, 15); seg("seg_tr_muscle_kg", ml[1], 5, 60); seg("seg_ll_muscle_kg", ml[2], 2, 30); }
    if (mr.length >= 2) { seg("seg_ra_muscle_kg", mr[0], 0.5, 15); seg("seg_rl_muscle_kg", mr[mr.length - 1], 2, 30); }
  }
  return out;
}

/** Where the limb columns sit on the A4 report, as fractions of width/height. */
export const REPORT_COLS = {
  fatL: [0.026, 0.585, 0.096, 0.77],
  fatR: [0.222, 0.585, 0.285, 0.77],
  musL: [0.318, 0.585, 0.386, 0.77],
  musR: [0.512, 0.585, 0.574, 0.77],
  other: [0.645, 0.525, 0.975, 0.655],
} as const;
