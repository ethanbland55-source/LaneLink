/**
 * Fitdays' "Export" table, pasted as text or read from the .xlsx/.csv it saves.
 * Header row like: Time | Weight | BMI | Body Fat | Fat Mass | Muscle Rate |
 * Muscle Mass | Skeletal Muscle | Bone Mass | Protein | … | Visceral Fat |
 * Body Age | WHR | BMR | …  Values carry units ("75.7kg", "12.2%", "1804kcal").
 */

export type ExportRow = {
  day: string;
  time: string | null;
  fields: Partial<Record<
    "weight_kg" | "bf_pct" | "muscle_kg" | "skeletal_pct" | "bone_kg" | "protein_pct" | "water_pct" | "subq_fat_pct" | "visceral_fat" | "body_age" | "bmr_kcal",
    number
  >>;
};

const COLS: [RegExp, keyof ExportRow["fields"]][] = [
  [/^weight$/i, "weight_kg"],
  [/^body\s*fat(\s*%|\s*rate)?$/i, "bf_pct"],
  [/^muscle\s*mass$/i, "muscle_kg"],
  [/^skeletal\s*muscle/i, "skeletal_pct"],
  [/^bone\s*mass$/i, "bone_kg"],
  [/^protein(\s*%|\s*rate)?$/i, "protein_pct"],
  [/^body\s*water(\s*%|\s*rate)?$/i, "water_pct"],
  [/^subcutaneous\s*fat/i, "subq_fat_pct"],
  [/^visceral\s*fat/i, "visceral_fat"],
  [/^(body|metabolic)\s*age$/i, "body_age"],
  [/^bmr$|basal/i, "bmr_kcal"],
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec.7,2026 11:21", "2026-12-07 11:21", "07/12/2026 11:21" → day + time. */
export function parseWhen(s: string): { day: string; time: string | null } | null {
  const t = /(\d{1,2}):(\d{2})/.exec(s);
  const time = t ? `${t[1].padStart(2, "0")}:${t[2]}` : null;
  const pad = (n: number) => String(n).padStart(2, "0");
  let m = /([A-Za-z]{3})[a-z]*\.?\s*(\d{1,2}),?\s*(\d{4})/.exec(s);
  if (m) {
    const mo = MONTHS.indexOf(m[1].toLowerCase());
    if (mo >= 0) return { day: `${m[3]}-${pad(mo + 1)}-${pad(+m[2])}`, time };
  }
  m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return { day: `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`, time };
  m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s);
  if (m) return { day: `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`, time };
  return null;
}

function cells(line: string): string[] {
  if (line.includes("\t")) return line.split("\t").map((c) => c.trim());
  if (line.includes("|")) return line.split("|").map((c) => c.trim());
  if (/,\s*\d{4}/.test(line) || !line.includes(",")) return line.split(/\s{2,}/).map((c) => c.trim());
  return line.split(",").map((c) => c.trim());
}

/** Parse rows from a 2-D table (first row = headers). */
export function parseTable(table: string[][]): ExportRow[] {
  const hi = table.findIndex((r) => r.some((c) => /^time$|^date/i.test(c.trim())) && r.some((c) => /weight/i.test(c)));
  if (hi < 0) return [];
  const head = table[hi].map((h) => h.trim());
  const timeCol = head.findIndex((h) => /^time$|^date/i.test(h));
  const map = head.map((h) => COLS.find(([re]) => re.test(h))?.[1] ?? null);
  const out: ExportRow[] = [];
  for (const r of table.slice(hi + 1)) {
    const when = parseWhen(r[timeCol] ?? "");
    if (!when) continue;
    const fields: ExportRow["fields"] = {};
    r.forEach((c, i) => {
      const k = map[i];
      if (!k) return;
      const n = Number(String(c).replace(",", ".").replace(/[^\d.]/g, ""));
      if (String(c).trim() && !/^-+$/.test(String(c).trim()) && Number.isFinite(n) && n > 0) fields[k] = n;
    });
    if (fields.weight_kg) out.push({ ...when, fields });
  }
  return out;
}

export function parseExportText(text: string): ExportRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return parseTable(lines.map(cells));
}
