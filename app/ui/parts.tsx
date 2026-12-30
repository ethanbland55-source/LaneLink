"use client";

import { IconPlus, IconTrash } from "./icons";
import type { Load } from "@/lib/gymweek";

export type Num = number | string | null;
export type PartDraft = { sets: Num; reps: Num; load: Load; value: Num };
const LOADS: { value: Load; label: string }[] = [
  { value: "normal", label: "Normal weight" },
  { value: "pct", label: "% of normal" },
  { value: "1rm", label: "% of 1RM" },
  { value: "rpe", label: "RPE" },
];
const START: Record<Load, number | null> = { normal: null, pct: 80, "1rm": 50, rpe: 8 };

export const digits = (v: string, dot = false) => v.replace(",", ".").replace(dot ? /[^\d.]/g : /\D/g, "") || null;

export function Small({ label, value, placeholder, onChange }: { label: string; value: Num; placeholder?: string; onChange: (v: Num) => void }) {
  return (
    <label className="block text-[0.72rem] font-bold text-[var(--color-mut)]">
      <span className="mb-1 block">{label}</span>
      <input className="field num" inputMode="numeric" placeholder={placeholder} value={value ?? ""} onChange={(e) => onChange(digits(e.target.value))} />
    </label>
  );
}

/** "2 × 3 at 40% of 1RM", one row for each part of the line. */
export function Parts({ name, parts, onChange }: { name: string; parts: PartDraft[]; onChange: (p: PartDraft[]) => void }) {
  const set = (i: number, x: Partial<PartDraft>) => onChange(parts.map((y, j) => (j === i ? { ...y, ...x } : y)));
  return (
    <div className="space-y-2">
      {parts.map((p, i) => (
        <div key={i} className="sunk space-y-2 p-2.5">
          <div className="flex items-center gap-2">
            <input className="field num min-h-[42px] shrink-0 text-center" style={{ width: "3.6rem", padding: "6px 4px" }} inputMode="numeric" aria-label={`${name} ${i + 1} sets`} value={p.sets ?? ""} onChange={(e) => set(i, { sets: digits(e.target.value) })} />
            <span className="text-[var(--color-dim)]">×</span>
            <input className="field num min-h-[42px] shrink-0 text-center" style={{ width: "3.6rem", padding: "6px 4px" }} inputMode="numeric" aria-label={`${name} ${i + 1} reps`} value={p.reps ?? ""} onChange={(e) => set(i, { reps: digits(e.target.value) })} />
            <span className="flex-1 text-[0.72rem] text-[var(--color-dim)]">sets × reps</span>
            {parts.length > 1 && (
              <button className="btn btn-icon btn-sm btn-ghost shrink-0" aria-label={`Remove ${name} ${i + 1}`} onClick={() => onChange(parts.filter((_, j) => j !== i))}>
                <IconTrash size={15} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <select className="field min-h-[42px] min-w-0 flex-1 py-1.5 [color-scheme:dark]" aria-label={`${name} ${i + 1} weight`} value={p.load} onChange={(e) => set(i, { load: e.target.value as Load, value: START[e.target.value as Load] })}>
              {LOADS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
            {p.load !== "normal" && (
              <input className="field num min-h-[42px] shrink-0 text-center" style={{ width: "4.6rem", padding: "6px 4px" }} inputMode="decimal" aria-label={`${name} ${i + 1} ${p.load === "rpe" ? "RPE" : "percent"}`} value={p.value ?? ""} onChange={(e) => set(i, { value: digits(e.target.value, p.load === "rpe") })} />
            )}
          </div>
        </div>
      ))}
      {parts.length < 5 && (
        <button className="btn btn-sm w-full" onClick={() => onChange([...parts, { sets: 1, reps: parts[parts.length - 1].reps, load: "rpe", value: 8 }])}>
          <IconPlus size={14} /> Add more sets
        </button>
      )}
    </div>
  );
}
