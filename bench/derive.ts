// Leave-one-out check of lib/derive.ts on the live scans (read-only).
import { readFileSync } from "node:fs";
import { learn, fill, DERIVED } from "../lib/derive";
async function main() {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) { const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/); if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(process.env.DATABASE_URL!);
  const rows: any[] = ((await sql`select * from weigh_ins where user_id=1 and bmr_kcal is not null`) as any[]).map((r) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, (r.derived ?? []).includes(k) ? null : v == null || typeof v === "object" ? v : isNaN(Number(v)) ? v : Number(v)])));
  for (const key of DERIVED) {
    const errs: number[] = [];
    rows.forEach((r, i) => {
      if (r[key] == null) return;
      const model = learn(rows.filter((_, j) => j !== i));
      const v = fill(model, { ...r, [key]: null })[key];
      if (v != null) errs.push(Math.abs(v - r[key]));
    });
    const mae = errs.reduce((a, b) => a + b, 0) / (errs.length || 1);
    console.log(key.padEnd(18), `n=${errs.length}`, `mean err ${mae.toFixed(2)}`, `max ${Math.max(...errs).toFixed(2)}`);
  }
}
main().then(() => process.exit(0));
