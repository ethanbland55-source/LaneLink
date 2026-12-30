"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { imageFromClipboard, readReport } from "../ui/report";
import { Hero, Waiting, fmtDay } from "../ui/bits";
import { Sheet } from "../ui/sheet";
import { getJson, send } from "../ui/net";
import { IconPlus } from "../ui/icons";
import { SCAN_METRICS, SEGMENTS } from "@/lib/scan";

type Row = Record<string, any> & { day: string; weight_kg: number | null; bf_pct: number | null; at_time: string | null };

const SEG_ORDER = ["la", "tr", "ra", "ll", "rl"] as const;

export default function Body() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [log, setLog] = useState<Partial<Row> | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () =>
    getJson("/api/weigh-ins")
      .then((d) => setRows((Array.isArray(d) ? d : d.entries ?? d.rows ?? []).map((r: any) => ({ ...r, day: String(r.day).slice(0, 10) }))))
      .catch(() => setFailed(true));
  useEffect(() => {
    load();
    window.addEventListener("lane:data", load);
    return () => window.removeEventListener("lane:data", load);
  }, []);

  const sorted = useMemo(() => (rows ?? []).slice().sort((a, b) => (a.day < b.day ? -1 : 1)), [rows]);
  const scans = sorted.filter((r) => r.bf_pct != null && r.bf_method !== "tape" && r.bf_method !== "skinfold");
  const lastScan = scans[scans.length - 1];
  const prevScan = scans[scans.length - 2];
  const weights = sorted.filter((r) => r.weight_kg != null);
  const lastW = weights[weights.length - 1];

  if (!rows) return <Waiting failed={failed} retry={() => (setFailed(false), load())} />;

  const now = new Date();
  // Days roll over at 3 a.m., like the rest of the app.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(now.getTime() - 3 * 3600_000));
  const nowTime = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

  return (
    <div className="space-y-5">
      <Hero back="/"
        eyebrow="Fuel · body"
        title="Body"
        right={
          <button data-tour="body-add" className="btn btn-hot btn-icon mb-1" aria-label="Log a weigh-in" onClick={() => setLog(sorted.find((r) => r.day === today) ?? { day: today, at_time: nowTime })}>
            <IconPlus />
          </button>
        }
      />

      <section className="rise rise-1 grid grid-cols-3 gap-3">
        <Stat label="Weight" value={lastW?.weight_kg != null ? lastW.weight_kg.toFixed(1) : "—"} unit="kg" sub={lastW ? fmtDay(lastW.day, { day: "numeric", month: "short" }) : ""} />
        <Stat
          label="Body fat"
          value={lastScan?.bf_pct != null ? lastScan.bf_pct.toFixed(1) : "—"}
          unit="%"
          delta={lastScan && prevScan ? lastScan.bf_pct! - prevScan.bf_pct! : null}
          goodDown
        />
        <Stat
          label="Lean"
          value={lastScan?.weight_kg != null && lastScan.bf_pct != null ? (lastScan.weight_kg * (1 - lastScan.bf_pct / 100)).toFixed(1) : "—"}
          unit="kg"
        />
      </section>

      <section data-tour="body-chart" className="rise rise-2 panel p-4">
        <div className="eyebrow mb-2">Weight · 90 days</div>
        <Chart rows={weights.slice(-90)} />
      </section>

      {lastScan && SEG_ORDER.some((s) => lastScan[`seg_${s}_muscle_kg`] != null) && (
        <section className="rise rise-3 panel p-4">
          <div className="eyebrow mb-3">
            Muscle by segment · {fmtDay(lastScan.day, { day: "numeric", month: "short" })}
            {(lastScan.derived ?? []).some((k: string) => k.startsWith("seg_")) && <span className="ml-1.5 normal-case tracking-normal text-[var(--color-dim)]">· worked out</span>}
          </div>
          <SegmentMap now={lastScan} before={prevScan} />
        </section>
      )}

      {lastScan && (
        <section className="rise rise-3 panel p-4">
          <div className="eyebrow mb-2">Last scan</div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
            {SCAN_METRICS.filter((m) => lastScan[m.key] != null).map((m) => {
              const v = Number(lastScan[m.key]);
              const p = prevScan?.[m.key] != null ? Number(prevScan[m.key]) : null;
              const d = p != null ? v - p : null;
              const good = d == null || !m.better || Math.abs(d) < 1e-9 ? null : (m.better === "up") === d > 0;
              return (
                <div key={m.key} className="flex items-baseline justify-between gap-2 border-b border-white/5 py-1.5">
                  <span className="text-[0.78rem] text-[var(--color-mut)]">{m.label}</span>
                  <span className="num text-sm font-extrabold">
                    {v.toFixed(m.decimals)}
                    <span className="text-[0.7rem] text-[var(--color-mut)]">{m.unit}</span>
                    {d != null && Math.abs(d) > 1e-9 && (
                      <span className="ml-1 text-[0.68rem]" style={{ color: good == null ? "var(--color-mut)" : good ? "var(--color-good)" : "var(--color-bad)" }}>
                        {d > 0 ? "+" : ""}
                        {d.toFixed(m.decimals)}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="rise rise-4 panel divide-y divide-white/5 px-4">
        {sorted
          .slice()
          .reverse()
          .slice(0, 30)
          .map((r) => (
            <button key={r.day} className="flex w-full items-center justify-between py-3 text-left" onClick={() => setLog(r)}>
              <span className="text-sm font-bold">
                {fmtDay(r.day)}
                {r.at_time && <span className="num ml-2 text-[0.72rem] text-[var(--color-dim)]">{r.at_time}</span>}
              </span>
              <span className="num text-sm font-extrabold">
                {r.weight_kg != null ? `${r.weight_kg} kg` : ""}
                {r.bf_pct != null && <span className="ml-3" style={{ color: "var(--a1)" }}>{r.bf_pct}%</span>}
              </span>
            </button>
          ))}
      </section>

      <Sheet open={!!log} onClose={() => setLog(null)} title="Weigh-in" wide>
        {log && (
          <LogForm
            init={log}
            onSaved={() => {
              setLog(null);
              load();
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function Stat({ label, value, unit, sub, delta, goodDown }: { label: string; value: string; unit: string; sub?: string; delta?: number | null; goodDown?: boolean }) {
  return (
    <div className="panel p-3.5">
      <div className="eyebrow">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="display num text-[1.7rem]">{value}</span>
        <span className="text-[0.75rem] font-bold text-[var(--color-mut)]">{unit}</span>
      </div>
      {delta != null && Math.abs(delta) > 0.001 ? (
        <div className="num text-[0.72rem] font-bold" style={{ color: (delta < 0) === !!goodDown ? "var(--color-good)" : "var(--color-bad)" }}>
          {delta > 0 ? "+" : ""}
          {delta.toFixed(1)}
        </div>
      ) : sub ? (
        <div className="text-[0.72rem] text-[var(--color-dim)]">{sub}</div>
      ) : null}
    </div>
  );
}

/** Raw readings as dots, a 7-day exponential trend as the line. */
function Chart({ rows }: { rows: Row[] }) {
  if (rows.length < 2) return <div className="py-8 text-center text-sm text-[var(--color-mut)]">—</div>;
  const W = 340, H = 140, P = 8;
  const t0 = Date.parse(rows[0].day), t1 = Date.parse(rows[rows.length - 1].day);
  const ws = rows.map((r) => r.weight_kg!);
  let trend = ws[0];
  const tr = ws.map((w) => (trend = trend + 0.25 * (w - trend)));
  const lo = Math.min(...ws, ...tr) - 0.3, hi = Math.max(...ws, ...tr) + 0.3;
  const x = (d: string) => P + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (v: number) => P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P);
  const path = rows.map((r, i) => `${i ? "L" : "M"}${x(r.day).toFixed(1)},${y(tr[i]).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      <defs>
        <linearGradient id="wfill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--a1)" stopOpacity=".28" />
          <stop offset="1" stopColor="var(--a1)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[lo + 0.3, (lo + hi) / 2, hi - 0.3].map((v) => (
        <g key={v}>
          <line x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,.05)" />
          <text x={W - P} y={y(v) - 3} textAnchor="end" fontSize="9" fill="var(--color-dim)" className="num">
            {v.toFixed(1)}
          </text>
        </g>
      ))}
      <path d={`${path} L${x(rows[rows.length - 1].day)},${H} L${x(rows[0].day)},${H} Z`} fill="url(#wfill)" />
      <path d={path} fill="none" stroke="var(--a1)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {rows.map((r) => (
        <circle key={r.day} cx={x(r.day)} cy={y(r.weight_kg!)} r={r.bf_pct != null ? 3.2 : 2} fill={r.bf_pct != null ? "var(--a2)" : "rgba(255,255,255,.45)"} />
      ))}
    </svg>
  );
}

/** A body: arms either side of the trunk, legs below — muscle kg and change, fat:muscle. */
function SegmentMap({ now, before }: { now: Row; before?: Row }) {
  const cell = (id: (typeof SEG_ORDER)[number]) => {
    const seg = SEGMENTS.find((s) => s.id === id)!;
    const m = now[`seg_${id}_muscle_kg`], f = now[`seg_${id}_fat_kg`];
    const pm = before?.[`seg_${id}_muscle_kg`];
    const d = m != null && pm != null ? m - pm : null;
    return (
      <div key={id} className="sunk p-2.5 text-center">
        <div className="text-[0.65rem] font-bold uppercase tracking-wider text-[var(--color-mut)]">{seg.label}</div>
        <div className="display num mt-0.5 text-xl">{m != null ? Number(m).toFixed(1) : "—"}</div>
        <div className="num text-[0.65rem] text-[var(--color-dim)]">
          {f != null && m ? `fat ${Number(f).toFixed(1)} · ${(Number(f) / Number(m)).toFixed(2)}` : "kg"}
        </div>
        {d != null && Math.abs(d) >= 0.05 && (
          <div className="num text-[0.68rem] font-bold" style={{ color: d > 0 ? "var(--color-good)" : "var(--color-bad)" }}>
            {d > 0 ? "+" : ""}
            {d.toFixed(1)}
          </div>
        )}
      </div>
    );
  };
  const lr = (a: string, b: string) => {
    const x = now[`seg_${a}_muscle_kg`], y = now[`seg_${b}_muscle_kg`];
    return x != null && y != null && Math.max(x, y) > 0 ? Math.abs(x - y) / Math.max(x, y) : null;
  };
  const arm = lr("la", "ra"), leg = lr("ll", "rl");
  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {cell("la")}
        {cell("tr")}
        {cell("ra")}
      </div>
      <div className="mx-auto mt-2 grid max-w-[66%] grid-cols-2 gap-2">
        {cell("ll")}
        {cell("rl")}
      </div>
      {(arm != null || leg != null) && (
        <div className="num mt-3 flex justify-center gap-4 text-[0.72rem] text-[var(--color-mut)]">
          {arm != null && <span>Arms L/R {(arm * 100).toFixed(1)}%</span>}
          {leg != null && <span>Legs L/R {(leg * 100).toFixed(1)}%</span>}
        </div>
      )}
    </div>
  );
}

const SCAN_KEYS = SCAN_METRICS.map((m) => m.key);
const SEG_KEYS = SEG_ORDER.flatMap((s) => [`seg_${s}_muscle_kg`, `seg_${s}_fat_kg`]);

function LogForm({ init, onSaved }: { init: Partial<Row>; onSaved: () => void }) {
  const [f, setF] = useState<Record<string, any>>(() => ({ ...init }));
  const [scan, setScan] = useState(init.bf_pct != null);
  const [busy, setBusy] = useState(false);
  const [ocr, setOcr] = useState<{ p: number } | null>(null);
  const [msg, setMsg] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const readFromReport = useRef(false);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function fromReport(blob: Blob | null | undefined) {
    if (!blob) return setMsg("No image on the clipboard — copy the report in Fitdays first.");
    setMsg("");
    setOcr({ p: 0 });
    try {
      const r = await readReport(blob, (p) => setOcr({ p }));
      const n = Object.keys(r.values).length;
      if (!n) return setMsg("That doesn't look like a Fitdays report.");
      setScan(r.values.bf_pct != null);
      setF((x) => ({ ...x, ...(r.day ? { day: r.day } : {}), ...(r.time ? { at_time: r.time } : {}), ...r.values, impedance: r.impedance }));
      readFromReport.current = true;
      setMsg(`${n} values read — check them, then save.`);
    } catch {
      setMsg("Couldn't read that image.");
    } finally {
      setOcr(null);
    }
  }

  // Ctrl/Cmd+V with the sheet open does the same as the button.
  useEffect(() => {
    const on = (e: ClipboardEvent) => {
      const img = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (img) {
        e.preventDefault();
        fromReport(img);
      }
    };
    document.addEventListener("paste", on);
    return () => document.removeEventListener("paste", on);
  });

  async function paste() {
    try {
      await fromReport(await imageFromClipboard());
    } catch (e: any) {
      setMsg(e?.message === "pdf" ? "That's a PDF — in Fitdays, copy or share the report as an image." : "Allow paste, then try again.");
    }
  }

  async function save() {
    setBusy(true);
    const body: Record<string, any> = { day: f.day, at_time: f.at_time || null, weight_kg: f.weight_kg === "" || f.weight_kg == null ? null : Number(f.weight_kg) };
    // A box left blank says nothing; only one you emptied is cleared.
    if (scan)
      for (const k of [...SCAN_KEYS, ...SEG_KEYS]) {
        const blank = f[k] === "" || f[k] == null;
        if (!blank) body[k] = Number(f[k]);
        else if ((init as Record<string, unknown>)[k] != null) body[k] = null;
      }
    if (scan && f.impedance) body.impedance = f.impedance;
    if (readFromReport.current) body.measured = true;
    // Only unticking the scan on an entry that had one removes it; a plain weight leaves the day's scan alone.
    if (!scan && init.bf_pct != null) body.bf_pct = null;
    const ok = await send("/api/weigh-ins", "PUT", body);
    setBusy(false);
    if (ok) onSaved();
    else setMsg("Didn't save — try again.");
  }

  return (
    <div className="space-y-4">
      <button className="btn btn-hot h-14 w-full text-base" onClick={paste} disabled={!!ocr}>
        {ocr ? `Reading report… ${Math.round(ocr.p * 100)}%` : "Paste Fitdays report"}
      </button>
      <button className="mx-auto block text-[0.75rem] font-bold text-[var(--color-dim)]" onClick={() => file.current?.click()} disabled={!!ocr}>
        or choose the image
      </button>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => fromReport(e.target.files?.[0])} />
      {msg && <p className="text-center text-[0.8rem] font-semibold text-[var(--color-mut)]">{msg}</p>}

      <div className="grid grid-cols-[1.45fr_1fr_1fr] gap-2">
        <label className="text-[0.7rem] font-bold text-[var(--color-mut)]">
          Date
          <input type="date" className="field mt-1 px-2 [color-scheme:dark]" value={f.day ?? ""} onChange={set("day")} />
        </label>
        <label className="text-[0.7rem] font-bold text-[var(--color-mut)]">
          Time
          <input type="time" className="field mt-1 px-2 [color-scheme:dark]" value={f.at_time ?? ""} onChange={set("at_time")} />
        </label>
        <label className="text-[0.7rem] font-bold text-[var(--color-mut)]">
          Weight kg
          <input className="field num mt-1 px-2" inputMode="decimal" value={f.weight_kg ?? ""} onChange={set("weight_kg")} />
        </label>
      </div>

      <label className="flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" className="h-5 w-5 accent-[var(--a1)]" checked={scan} onChange={(e) => setScan(e.target.checked)} />
        Scan
      </label>

      {scan && (
        <div className="pop space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {SCAN_METRICS.map((m) => (
              <label key={m.key} className="text-[0.68rem] font-bold text-[var(--color-mut)]">
                {m.label}
                {m.unit ? ` ${m.unit}` : ""}
                <input className="field num mt-1 px-2" inputMode="decimal" value={f[m.key] ?? ""} onChange={set(m.key)} />
              </label>
            ))}
          </div>
          <div className="eyebrow">Segments · muscle / fat kg</div>
          <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-2">
            {SEG_ORDER.map((s) => (
              <SegRow key={s} id={s} f={f} set={set} />
            ))}
          </div>
        </div>
      )}

      <button className="btn btn-hot w-full" disabled={busy || (!f.weight_kg && !(scan && f.bf_pct))} onClick={save}>
        {busy ? "Saving…" : "Save"}
      </button>
    </div>
  );
}

function SegRow({ id, f, set }: { id: string; f: Record<string, any>; set: (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  const seg = SEGMENTS.find((s) => s.id === id)!;
  return (
    <>
      <span className="text-[0.75rem] font-bold">{seg.label}</span>
      <input className="field num px-2" inputMode="decimal" placeholder="muscle" value={f[`seg_${id}_muscle_kg`] ?? ""} onChange={set(`seg_${id}_muscle_kg`)} />
      <input className="field num px-2" inputMode="decimal" placeholder="fat" value={f[`seg_${id}_fat_kg`] ?? ""} onChange={set(`seg_${id}_fat_kg`)} />
    </>
  );
}
