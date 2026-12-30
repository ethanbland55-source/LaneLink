"use client";

import { useEffect, useState } from "react";
import { Segmented, fmtDay } from "./bits";
import { IconChevron, IconPlus, IconTrash } from "./icons";
import { Parts, Small, type Num, type PartDraft } from "./parts";
import { addDays, weekStart } from "@/lib/dates";
import { taperFrom, type GymTaper } from "@/lib/gymcustom";
import { partsText, type Part, type Track } from "@/lib/gymweek";

type WeekDraft = { off: boolean; strength: PartDraft[]; power: PartDraft[]; volume: Num };
type Draft = { on: boolean; from: Num; stop: Num; sets: Num; reps: Num; pct: Num; weeks: WeekDraft[] | null };

const LINES: Record<Track, string> = { strength: "Strength", power: "Power" };
const nameOf = (k: number) => (k === 0 ? "Meet week" : k === 1 ? "The week before" : `${k} weeks before`);

/** How training eases off before a meet: by days, or set up week by week. */
export function TaperCard({ t: init, meet, tracks, bare, onSave }: { t: GymTaper; /** The next one it's for. */ meet: { name: string; start: string } | null; /** The lines their sessions use. Empty = no gym plan. */ tracks: Track[]; bare?: boolean; onSave: (t: any) => Promise<string | null> }) {
  const first: Draft = { ...init, weeks: init.weeks ?? null };
  const [t, setT] = useState<Draft>(first);
  const [open, setOpen] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // What came back from saving is what it is now.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setT(first), [JSON.stringify(init)]);
  const changed = JSON.stringify(t) !== JSON.stringify(first);
  const gym = tracks.length > 0;

  const change = (x: Partial<Draft>) => (setSaved(false), setT({ ...t, ...x }));
  const save = async (x: Draft) => {
    setBusy(true);
    // The way that isn't in use goes back as it was.
    const e = await onSave(x.weeks ? { ...init, on: x.on, weeks: x.weeks } : x);
    setErr(e ?? "");
    setSaved(!e);
    setBusy(false);
  };
  const setWeek = (k: number, x: Partial<WeekDraft>) => change({ weeks: t.weeks!.map((w, j) => (j === k ? { ...w, ...x } : w)) });
  const start = (): WeekDraft[] => {
    const line = (): PartDraft[] => [{ sets: init.sets, reps: init.reps ?? 3, load: "pct", value: init.pct }];
    return [{ off: true, strength: [], power: [], volume: null }, { off: false, strength: line(), power: line(), volume: null }];
  };
  const summary = (w: WeekDraft) => {
    const swim = w.volume != null && w.volume !== "" ? `Swimming ${w.volume}%` : "";
    if (!gym) return [swim || "Swimming automatic"];
    return [...(w.off ? ["No gym"] : tracks.map((x) => `${LINES[x]} ${w[x].length ? partsText(w[x] as Part[]) : "as normal"}`)), ...(swim ? [swim] : [])];
  };

  /** When all that is, for the next meet. */
  const dates = () => {
    if (!meet || !t.on) return null;
    const d = (x: string) => fmtDay(x, { weekday: "short", day: "numeric", month: "short" });
    if (t.weeks) {
      const on = t.weeks.findIndex((w) => !w.off), stop = on < 0 ? t.weeks.length : on;
      const from = d(taperFrom(meet.start, t as GymTaper));
      return stop && gym ? (stop === t.weeks.length ? `no gym from ${from}` : `starts ${from}, no gym from ${d(addDays(weekStart(meet.start), -7 * (stop - 1)))}`) : `starts ${from}`;
    }
    return Number(t.from) ? `starts ${d(addDays(meet.start, -Number(t.from)))}, no gym from ${d(addDays(meet.start, -Math.max(0, Number(t.stop))))}` : null;
  };

  return (
    <section data-tour="plan-taper" className={bare ? "space-y-4" : "rise rise-2 panel space-y-4 p-4"}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-base font-extrabold wide">Ease off before a meet</div>
          <div className="text-[0.78rem] text-[var(--color-mut)]">{t.on ? "For meets you mark as A, or full send." : "Gym carries on as normal up to the meet."}</div>
        </div>
        <button
          role="switch"
          aria-checked={t.on}
          aria-label="Ease off before a meet"
          disabled={busy}
          onClick={() => (setT({ ...t, on: !t.on }), save({ ...first, on: !t.on }))}
          className="relative h-8 w-14 shrink-0 rounded-full transition"
          style={{ background: t.on ? "linear-gradient(100deg,var(--a1),var(--a2))" : "rgba(255,255,255,.12)" }}
        >
          <span className="absolute top-1 h-6 w-6 rounded-full bg-white transition-all" style={{ left: t.on ? 28 : 4 }} />
        </button>
      </div>

      {t.on && (
        <>
          <Segmented
            options={[{ value: "days", label: "By days" }, { value: "weeks", label: "Week by week" }]}
            value={t.weeks ? "weeks" : "days"}
            onChange={(v) => (setOpen(null), change({ weeks: v === "days" ? null : t.weeks ?? first.weeks ?? start() }))}
          />

          {t.weeks ? (
            <div className="space-y-2">
              {t.weeks.length < 8 && (
                <button className="btn btn-sm w-full" onClick={() => (change({ weeks: [...t.weeks!, { ...structuredClone(t.weeks![t.weeks!.length - 1]), off: false }] }), setOpen(t.weeks!.length))}>
                  <IconPlus size={14} /> Start a week earlier
                </button>
              )}
              {t.weeks.map((w, k) => ({ w, k })).reverse().map(({ w, k }) => (
                <div key={k} className="sunk">
                  <button className="flex w-full items-center gap-3 p-3 text-left" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-extrabold">{nameOf(k)}</span>
                      {open !== k && summary(w).map((x) => <span key={x} className="num mt-0.5 block text-[0.75rem] text-[var(--color-mut)]">{x}</span>)}
                    </span>
                    {meet && <span className="num shrink-0 text-[0.72rem] font-bold text-[var(--color-dim)]">{fmtDay(addDays(weekStart(meet.start), -7 * k), { day: "numeric", month: "short" })}</span>}
                    <IconChevron dir={open === k ? "up" : "down"} size={14} className="shrink-0 text-[var(--color-mut)]" />
                  </button>
                  {open === k && (
                    <div className="pop space-y-4 border-t border-white/5 p-3">
                      {gym && (
                        <label className="flex items-center gap-2 text-sm font-bold">
                          <input type="checkbox" className="h-5 w-5 accent-[var(--a1)]" checked={w.off} onChange={(e) => setWeek(k, { off: e.target.checked })} /> No gym
                        </label>
                      )}
                      {!w.off && tracks.map((x) => (
                        <div key={x}>
                          <div className="mb-2 flex items-center justify-between gap-3">
                            <span className="eyebrow">{LINES[x]}</span>
                            <button className="chip shrink-0" onClick={() => setWeek(k, { [x]: w[x].length ? [] : [{ sets: 2, reps: 3, load: "pct", value: 80 }] })}>
                              {w[x].length ? "Keep as normal" : "Change"}
                            </button>
                          </div>
                          {w[x].length ? <Parts name={x} parts={w[x]} onChange={(p) => setWeek(k, { [x]: p })} /> : <div className="text-sm font-bold">As normal</div>}
                        </div>
                      ))}
                      <Small label="Swimming, % of normal" placeholder="Automatic" value={w.volume} onChange={(volume) => setWeek(k, { volume })} />
                      {k > 0 && k === t.weeks!.length - 1 && (
                        <button className="btn btn-sm w-full" onClick={() => (change({ weeks: t.weeks!.slice(0, -1) }), setOpen(null))}>
                          <IconTrash size={14} /> Remove this week
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Small label="Start, days before" value={t.from} onChange={(from) => change({ from })} />
              <Small label="Stop gym, days before" value={t.stop} onChange={(stop) => change({ stop: stop ?? 0 })} />
              <Small label="Sets" value={t.sets} onChange={(sets) => change({ sets })} />
              <Small label="Weight (%)" value={t.pct} onChange={(pct) => change({ pct })} />
              <Small label="Reps (blank = normal)" placeholder="Normal" value={t.reps} onChange={(reps) => change({ reps })} />
            </div>
          )}

          {dates() && <p className="text-[0.8rem] text-[var(--color-mut)]"><b className="text-[var(--color-text)]">{meet!.name}</b>: {dates()}.</p>}
          {err && <p className="text-sm font-semibold text-[var(--color-bad)]" role="alert">{err}</p>}
          {changed ? (
            <button className="btn btn-hot w-full" disabled={busy} onClick={() => save(t)}>
              Save taper
            </button>
          ) : saved && <p className="text-center text-sm font-bold" style={{ color: "var(--a1)" }}>Saved</p>}
        </>
      )}
    </section>
  );
}
