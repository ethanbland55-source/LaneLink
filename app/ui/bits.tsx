"use client";

import { useLayoutEffect, useRef, useState } from "react";

export type M = { kcal: number; protein: number; carbs: number; fat: number };

export const MACRO_COLOUR = { protein: "var(--color-protein)", carbs: "var(--color-carbs)", fat: "var(--color-fat)" };

/** Donut split by where the calories come from, with the number in the middle. */
export function MacroDonut({ m, size = 168, label = "kcal" }: { m: M; size?: number; label?: string }) {
  const p = m.protein * 4, c = m.carbs * 4, f = m.fat * 9;
  const tot = p + c + f || 1;
  const r = 44, C = 2 * Math.PI * r, gap = 2.2;
  const segs = [
    { v: p / tot, col: MACRO_COLOUR.protein },
    { v: c / tot, col: MACRO_COLOUR.carbs },
    { v: f / tot, col: MACRO_COLOUR.fat },
  ];
  let off = 0;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth="8" />
        {segs.map((s, i) => {
          const len = Math.max(0, s.v * C - gap);
          const el = (
            <circle
              key={i}
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={s.col}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={`${len} ${C}`}
              strokeDashoffset={-off}
              style={{ transition: "stroke-dasharray .8s cubic-bezier(.2,.9,.3,1), stroke-dashoffset .8s" }}
            />
          );
          off += s.v * C;
          return el;
        })}
      </svg>
      <div className="absolute text-center">
        <div className="display num text-[2.3rem]">{Math.round(m.kcal).toLocaleString()}</div>
        <div className="eyebrow mt-1">{label}</div>
      </div>
    </div>
  );
}

/** One macro: name, grams, and a bar against its target. */
export function MacroLine({ name, value, target, colour, perKg }: { name: string; value: number; target?: number; colour: string; perKg?: number | null }) {
  const pct = target ? Math.min(1.15, value / Math.max(1, target)) : 1;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[0.8rem] font-bold" style={{ color: colour }}>
          {name}
        </span>
        <span className="num text-[0.95rem] font-extrabold">
          {Math.round(value)}
          <span className="text-[0.72rem] text-[var(--color-mut)]"> g{perKg != null ? ` · ${perKg} g/kg` : ""}</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[.06]">
        <div className="h-full rounded-full" style={{ width: `${pct * 100}%`, background: colour, transition: "width .8s cubic-bezier(.2,.9,.3,1)" }} />
      </div>
    </div>
  );
}

/** Tiny stacked bar of a meal's calories by macro. */
export function MiniSplit({ m }: { m: M }) {
  const p = m.protein * 4, c = m.carbs * 4, f = m.fat * 9;
  const t = p + c + f || 1;
  return (
    <div className="flex h-1 w-full overflow-hidden rounded-full bg-white/[.06]">
      <div style={{ width: `${(p / t) * 100}%`, background: MACRO_COLOUR.protein }} />
      <div style={{ width: `${(c / t) * 100}%`, background: MACRO_COLOUR.carbs }} />
      <div style={{ width: `${(f / t) * 100}%`, background: MACRO_COLOUR.fat }} />
    </div>
  );
}

export function MacroChips({ m, compact }: { m: M; compact?: boolean }) {
  return (
    <div className={`num flex flex-wrap items-center gap-x-3 gap-y-1 ${compact ? "text-[0.72rem]" : "text-[0.8rem]"} font-bold`}>
      <span>{Math.round(m.kcal)} kcal</span>
      <span style={{ color: MACRO_COLOUR.protein }}>P {Math.round(m.protein)}</span>
      <span style={{ color: MACRO_COLOUR.carbs }}>C {Math.round(m.carbs)}</span>
      <span style={{ color: MACRO_COLOUR.fat }}>F {Math.round(m.fat)}</span>
    </div>
  );
}

/** Segmented control with a sliding gradient thumb. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: {
  options: { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = wrap.current?.querySelector<HTMLButtonElement>(`button[data-v="${CSS.escape(value)}"]`);
    if (el) setThumb({ left: el.offsetLeft, width: el.offsetWidth });
  }, [value, options.length]);
  return (
    <div ref={wrap} className={`seg ${className}`}>
      {thumb && <div className="thumb" style={{ left: thumb.left, width: thumb.width }} />}
      {options.map((o) => (
        <button key={o.value} data-v={o.value} aria-pressed={o.value === value} onClick={() => onChange(o.value)} type="button">
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Area page header: eyebrow, huge gradient title, optional right side. */
/** Back to wherever you came from inside the app; `fallback` when opened directly. */
export function BackButton({ fallback }: { fallback: string }) {
  return (
    <button
      className="hit -ml-2 mb-1 inline-flex items-center gap-0.5 rounded-full py-1 pl-1 pr-2.5 text-[0.78rem] font-bold text-[var(--color-mut)]"
      onClick={() => {
        const inApp = typeof document !== "undefined" && document.referrer.startsWith(location.origin);
        if (inApp && history.length > 1) history.back();
        else location.assign(fallback);
      }}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
      Back
    </button>
  );
}

export function Hero({ eyebrow, title, right, children, back }: { eyebrow: React.ReactNode; title: string; right?: React.ReactNode; children?: React.ReactNode; back?: string }) {
  return (
    <header className="rise pt-4 pr-28 sm:pr-32">
      {back && <BackButton fallback={back} />}
      <div className="eyebrow">{eyebrow}</div>
      <div className="mt-1 flex items-end justify-between gap-3">
        <h1 className="display grad-text text-[3.1rem] sm:text-[4rem]">{title}</h1>
        {right}
      </div>
      {children}
    </header>
  );
}

export function Spinner() {
  return <div className="h-6 w-6 animate-spin rounded-full border-2 border-white/15 border-t-[var(--a1)]" />;
}

/** What a screen shows until its data arrives, or if it never does. */
export function Waiting({ failed, retry }: { failed: boolean; retry: () => void }) {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      {failed ? (
        <div className="flex flex-col items-center gap-4">
          <p className="font-bold">Couldn't connect</p>
          <button className="btn btn-hot" onClick={retry}>
            Try again
          </button>
        </div>
      ) : (
        <Spinner />
      )}
    </div>
  );
}

export function fmtDay(day: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) {
  return new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
}

export function addDaysClient(day: string, n: number) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
