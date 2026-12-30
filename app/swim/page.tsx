"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Hero, Segmented, Waiting, fmtDay, addDaysClient } from "../ui/bits";
import { Sheet } from "../ui/sheet";
import { IconCamera, IconClose, IconCopy, IconPlus, IconCheck } from "../ui/icons";
import { readSet } from "../ui/ocr";
import { getJson, send } from "../ui/net";
import { parseSet, formatSet, toTSV, type ParsedSet, type SetNode, type Zone } from "@/lib/swimset";
import type { SwimRow } from "@/lib/lane";
import type { SwimDay } from "@/lib/season";
import { swimKcal } from "@/lib/day";

type Data = {
  today: string;
  weightKg: number;
  phase: SwimDay;
  swims: SwimRow[];
  planned: Record<string, { half: "am" | "pm"; label: string }[]>;
  compliance: { day: string; phase: string; target: number | null; actual: number; status: string }[];
  weeks: { weekStart: string; target: number | null; actual: number; status: string }[];
};

const ZONE_COLOUR: Record<Zone, string> = { 1: "#5fb4ff", 2: "#2ee6d6", 3: "#ffd166", 4: "#ff9a3c", 5: "#ff4d5e" };
const ZONE_NAME: Record<Zone, string> = { 1: "Easy", 2: "Aerobic", 3: "Threshold", 4: "Race", 5: "Sprint" };
const STROKE: Record<string, string> = { free: "Free", back: "Back", breast: "Breast", fly: "Fly", im: "IM", choice: "Choice", mixed: "Mixed" };

const mmss = (s: number | null) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);

export default function Swim() {
  const [d, setD] = useState<Data | null>(null);
  const [edit, setEdit] = useState<Partial<SwimRow> | null>(null);
  const [day, setDay] = useState<string | null>(null);

  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    return getJson<Data>("/api/swim")
      .then((j) => ((BODY_KG = j.weightKg || 75), setD(j), setDay((x) => x ?? j.today)))
      .catch(() => setFailed(true));
  };
  useEffect(() => {
    load();
    // A set that was being written when the app locked or lost its connection.
    const d = draft.read();
    if (d) setEdit(d);
  }, []);

  if (!d || !day) return <Waiting failed={failed} retry={load} />;
  const onDay = d.swims.filter((s) => s.day === day);
  const week = Array.from({ length: 7 }, (_, i) => addDaysClient(d.today, i - 6));
  const metresOn = (k: string) => d.swims.filter((s) => s.day === k).reduce((a, s) => a + s.distance, 0);
  const max = Math.max(1, ...week.map(metresOn), ...d.compliance.filter((c) => week.includes(c.day)).map((c) => c.target ?? 0));
  const weekTotal = week.reduce((a, k) => a + metresOn(k), 0);

  return (
    <div className="space-y-5">
      <Hero
        eyebrow={d.phase.phase === "build" ? fmtDay(day, { weekday: "long", day: "numeric", month: "short" }) : d.phase.label}
        title="Swim"
        right={
          <button data-tour="swim-add" className="btn btn-hot btn-icon mb-1 shrink-0 max-[350px]:-ml-5 max-[350px]:mb-0" aria-label="Add a set" onClick={() => setEdit({ day, slot: new Date().getHours() < 12 ? "am" : "pm", raw: "" })}>
            <IconPlus />
          </button>
        }
      />

      {/* Week of water */}
      <section data-tour="swim-week" className="rise rise-1 panel p-4">
        <div className="flex items-baseline justify-between">
          <span className="eyebrow">7 days</span>
          <span className="display num text-xl">
            {(weekTotal / 1000).toFixed(1)}
            <span className="text-sm text-[var(--color-mut)]"> km</span>
          </span>
        </div>
        <div className="mt-3 grid h-28 grid-cols-7 items-end gap-2">
          {week.map((k) => {
            const m = metresOn(k);
            const c = d.compliance.find((x) => x.day === k);
            const on = k === day;
            return (
              <button key={k} className="group flex h-full flex-col items-center justify-end gap-1" onClick={() => setDay(k)}>
                <div className="relative flex w-full flex-1 items-end">
                  {c?.target != null && (
                    <div className="absolute inset-x-0 border-t border-dashed border-white/40" style={{ bottom: `${(c.target / max) * 100}%` }} title="Taper target" />
                  )}
                  <div
                    className="w-full rounded-t-lg"
                    style={{
                      height: `${Math.max(m ? 6 : 2, (m / max) * 100)}%`,
                      background: m
                        ? c?.status === "over" || c?.status === "rest-broken"
                          ? "var(--color-bad)"
                          : "linear-gradient(180deg,var(--a1),var(--a2))"
                        : "rgba(255,255,255,.06)",
                      opacity: on ? 1 : 0.7,
                      boxShadow: on ? "0 0 18px color-mix(in oklab,var(--a1) 60%,transparent)" : "none",
                    }}
                  />
                </div>
                <span className={`text-[0.65rem] font-bold ${on ? "text-white" : "text-[var(--color-dim)]"}`}>{fmtDay(k, { weekday: "narrow" })}</span>
              </button>
            );
          })}
        </div>
      </section>

      {d.phase.phase !== "build" && (
        <Link href="/season" className="rise rise-1 panel-hot block p-4">
          <div className="text-sm font-extrabold">{d.phase.label}</div>
          {d.phase.volumePct > 0 && d.phase.volumePct < 100 && <div className="text-[0.8rem] text-[var(--color-mut)]">{d.phase.volumePct}% of normal volume · keep the speed</div>}
        </Link>
      )}

      {onDay.length === 0 ? (
        <button className="rise rise-2 panel press flex w-full flex-col items-center gap-2 py-10" onClick={() => setEdit({ day, slot: d.planned[day]?.[0]?.half ?? "pm", raw: "" })}>
          <span className="grid h-12 w-12 place-items-center rounded-full" style={{ background: "linear-gradient(120deg,var(--a1),var(--a2))", color: "var(--a-ink)" }}>
            <IconPlus />
          </span>
          <span className="font-extrabold">Add {day === d.today ? "today's" : "this day's"} set</span>
          {(d.planned[day] ?? []).filter((x) => x.label).map((x, i) => (
            <span key={i} className="px-4 text-center text-sm font-bold" style={{ color: "var(--a1)" }}>
              {x.half === "am" ? "AM" : "PM"} · {x.label}
            </span>
          ))}
          <span className="text-[0.78rem] text-[var(--color-mut)]">Type it or take a photo of the board</span>
        </button>
      ) : (
        onDay.map((s, i) => <SetCard key={s.id} s={s} i={i} onEdit={() => setEdit(s)} />)
      )}

      <Sheet open={!!edit} onClose={() => (draft.clear(), setEdit(null))} title={edit?.id ? "Edit set" : "New set"} wide>
        {edit && (
          <Editor
            init={edit}
            onSaved={() => {
              draft.clear();
              setEdit(null);
              load();
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

/* ------------------------------------------------------------------ */

let BODY_KG = 75;

/** The set being written, kept for this tab so a lock or a dropped connection can't lose it. */
const draft = {
  read(): Partial<SwimRow> | null {
    try {
      return JSON.parse(sessionStorage.getItem("lane_swim_draft") || "null");
    } catch {
      return null;
    }
  },
  write(s: Partial<SwimRow>) {
    try {
      sessionStorage.setItem("lane_swim_draft", JSON.stringify(s));
    } catch {}
  },
  clear() {
    try {
      sessionStorage.removeItem("lane_swim_draft");
    } catch {}
  },
};

/**
 * Fuel for a set: net energy from zone METs (Ainsworth Compendium), refuel
 * carbs 1.0–1.2 g/kg in the first hours after hard work (ACSM/IOC), protein
 * ~0.3 g/kg (ISSN), fluid ~0.5 L per hour of swimming.
 */
function fuelFor(p: ParsedSet) {
  const t = p.totals;
  const byZ = t.byZone as Partial<Record<1 | 2 | 3 | 4 | 5, number>>;
  const kcal = Math.round(swimKcal(BODY_KG, { type: "swim", slot: "am", at: null, minutes: t.estMinutes || null, metres: t.distance, load: t.load, zoneMetres: byZ, logged: true }));
  const hard = ((byZ[4] ?? 0) + (byZ[5] ?? 0)) / Math.max(1, t.distance);
  const carbs = Math.round(BODY_KG * (t.estMinutes >= 75 || hard > 0.15 ? 1.2 : t.estMinutes >= 45 ? 1.0 : 0.6));
  const protein = Math.round(BODY_KG * 0.3);
  const litres = Math.round((t.estMinutes / 60) * 0.5 * 10) / 10;
  return { kcal, carbs, protein, litres };
}

function Totals({ p }: { p: ParsedSet }) {
  const t = p.totals;
  const fuel = fuelFor(p);
  const zt = ([1, 2, 3, 4, 5] as Zone[]).map((z) => t.byZone[z] ?? 0);
  const sum = zt.reduce((a, b) => a + b, 0) || 1;
  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <div className="eyebrow">Distance</div>
          <div className="display num text-[1.9rem]">
            {(t.distance / 1000).toFixed(t.distance % 1000 ? 1 : 0)}
            <span className="text-sm text-[var(--color-mut)]"> km</span>
          </div>
        </div>
        <div>
          <div className="eyebrow">Time</div>
          <div className="display num text-[1.9rem]">
            {Math.round(t.estMinutes)}
            <span className="text-sm text-[var(--color-mut)]"> min</span>
          </div>
        </div>
        <div>
          <div className="eyebrow">Load</div>
          <div className="display num text-[1.9rem]">{Math.round(t.load)}</div>
        </div>
      </div>
      <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-white/5">
        {([1, 2, 3, 4, 5] as Zone[]).map((z, i) => (
          <div key={z} style={{ width: `${(zt[i] / sum) * 100}%`, background: ZONE_COLOUR[z] }} title={`${ZONE_NAME[z]} ${zt[i]} m`} />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
        {([1, 2, 3, 4, 5] as Zone[])
          .filter((z, i) => zt[i] > 0)
          .map((z) => (
            <span key={z} className="num text-[0.68rem] font-bold" style={{ color: ZONE_COLOUR[z] }}>
              {ZONE_NAME[z]} {t.byZone[z]}m
            </span>
          ))}
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2 border-t border-white/5 pt-3 text-center">
        {[
          ["Burn", `${fuel.kcal}`, "kcal"],
          ["Refuel", `${fuel.carbs}`, "g carbs"],
          ["Protein", `${fuel.protein}`, "g"],
          ["Drink", `${fuel.litres}`, "L"],
        ].map(([k, v, u]) => (
          <div key={k}>
            <div className="eyebrow">{k}</div>
            <div className="num text-base font-extrabold">{v}</div>
            <div className="text-[0.62rem] text-[var(--color-dim)]">{u}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function NodeView({ n, depth = 0 }: { n: SetNode; depth?: number }) {
  if (n.type === "note") return <div className="py-1 text-[0.8rem] italic text-[var(--color-mut)]">{n.text}</div>;
  if (n.type === "rest") return <div className="num py-1.5 text-[0.8rem] font-bold text-[var(--color-mut)]">{mmss(n.sec)} rest</div>;
  if (n.type === "repeat")
    return (
      <div className="my-1.5 rounded-xl border border-white/10 bg-white/[.02] p-2 pl-3" style={{ marginLeft: depth * 6 }}>
        <div className="display num text-[0.95rem]" style={{ color: "var(--a1)" }}>
          {n.times} ×
        </div>
        {n.children.map((c, i) => (
          <NodeView key={i} n={c} depth={depth + 1} />
        ))}
      </div>
    );
  const it = n.item;
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="h-6 w-1 shrink-0 rounded-full" style={{ background: ZONE_COLOUR[it.zone] }} />
      <span className="display num w-[5.4rem] shrink-0 text-[1.05rem]">
        {it.reps > 1 ? `${it.reps}×${it.distance}` : it.distance}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-bold">
        {STROKE[it.stroke]}
        {it.kind !== "swim" && <span className="ml-1 text-[var(--color-mut)]">{it.kind}</span>}
        {it.note && <span className="ml-1 font-semibold text-[var(--color-mut)]">· {it.note}</span>}
        {it.equipment.length > 0 && <span className="ml-1 font-semibold text-[var(--color-dim)]">· {it.equipment.join(", ")}</span>}
      </span>
      {it.intervalSec != null && <span className="num shrink-0 text-[0.8rem] font-bold text-[var(--color-mut)]">@{mmss(it.intervalSec)}</span>}
      {it.intervalSec == null && it.restSec != null && <span className="num shrink-0 text-[0.8rem] font-bold text-[var(--color-mut)]">{it.restSec < 60 ? `${it.restSec}s` : mmss(it.restSec)} rest</span>}
    </div>
  );
}

function SetView({ p }: { p: ParsedSet }) {
  return (
    <div className="space-y-3">
      {p.sections.map((sec, i) => (
        <div key={i}>
          {!(sec.label === "Set" && p.sections.length === 1) && <div className="eyebrow mb-1" style={{ color: "var(--a1)" }}>{sec.label}</div>}
          {sec.nodes.map((n, j) => (
            <NodeView key={j} n={n} />
          ))}
        </div>
      ))}
    </div>
  );
}

function SetCard({ s, i, onEdit }: { s: SwimRow; i: number; onEdit: () => void }) {
  const p = useMemo(() => parseSet(s.raw), [s.raw]);
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(kind: "sheet" | "text") {
    const txt = kind === "sheet" ? toTSV(p, { date: s.day, session: s.slot.toUpperCase() }) : formatSet(p);
    await navigator.clipboard.writeText(txt);
    setCopied(kind);
    setTimeout(() => setCopied(null), 1600);
  }
  return (
    <article className="rise panel p-4" style={{ animationDelay: `${0.1 + i * 0.05}s` }}>
      <div className="flex items-center justify-between">
        <div className="eyebrow">
          {s.slot === "am" ? "AM" : "PM"}
          {s.at ? ` · ${s.at}` : ""}
          {s.title ? ` · ${s.title}` : ""}
          {s.rpe ? ` · RPE ${s.rpe}` : ""}
        </div>
        <button className="btn btn-sm btn-ghost -mr-2" onClick={onEdit}>
          Edit
        </button>
      </div>
      <div className="mt-2">
        <Totals p={p} />
      </div>
      <div className="mt-4 border-t border-white/5 pt-3">
        <SetView p={p} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn btn-sm" onClick={() => copy("sheet")}>
          {copied === "sheet" ? <IconCheck size={16} /> : <IconCopy size={16} />} Sheets
        </button>
        <button className="btn btn-sm" onClick={() => copy("text")}>
          {copied === "text" ? <IconCheck size={16} /> : <IconCopy size={16} />} Text
        </button>
      </div>
    </article>
  );
}

const QUICK = ["WU ", "Main ", "CD ", "2 rounds\n", " x ", " @", " 10s rest", "free", "kick", "pull", "drill", "easy", "threshold", "sprint"];

function Editor({ init, onSaved }: { init: Partial<SwimRow>; onSaved: () => void }) {
  const [raw, setRaw] = useState(init.raw ?? "");
  const [slot, setSlot] = useState<"am" | "pm">(init.slot ?? "pm");
  const [at, setAt] = useState(init.at ?? "");
  const [rpe, setRpe] = useState<number | null>(init.rpe ?? null);
  const [busy, setBusy] = useState(false);
  const [ocr, setOcr] = useState<number | null>(null);
  const [ocrMsg, setOcrMsg] = useState("");
  const [source, setSource] = useState(init.source ?? "text");
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const p = useMemo(() => parseSet(raw), [raw]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (raw.trim() && raw !== init.raw) draft.write({ ...init, raw, slot, at: at || null, rpe, source });
  }, [init, raw, slot, at, rpe, source]);

  function insert(s: string) {
    const el = ta.current;
    if (!el) return setRaw((r) => r + s);
    const a = el.selectionStart, b = el.selectionEnd;
    const next = raw.slice(0, a) + s + raw.slice(b);
    setRaw(next);
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = a + s.length;
    });
  }

  async function photo(el: HTMLInputElement) {
    const f = el.files?.[0];
    el.value = ""; // so the same photo can be picked again
    if (!f) return;
    setOcr(0);
    setOcrMsg("");
    try {
      const text = await readSet(f, setOcr);
      if (!text) return setOcrMsg("No writing found — try closer or straighter on.");
      setRaw((r) => (r.trim() ? r + "\n" : "") + text);
      setSource("photo");
    } catch {
      setOcrMsg("Couldn't open that photo.");
    } finally {
      setOcr(null);
    }
  }

  async function save() {
    setBusy(true);
    const ok = await send("/api/swim", "POST", { id: init.id, day: init.day, slot, at: at || null, rpe, raw, source });
    setBusy(false);
    setFailed(!ok);
    if (ok) onSaved();
  }

  async function del() {
    if (!init.id) return;
    const ok = await send(`/api/swim?id=${init.id}`, "DELETE");
    setFailed(!ok);
    if (ok) onSaved();
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Segmented className="min-w-0 flex-1" options={[{ value: "am", label: "AM" }, { value: "pm", label: "PM" }]} value={slot} onChange={setSlot} />
        <label className="relative flex h-[46px] w-[7.5rem] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--color-line)] bg-black/35">
          <span className={`num text-sm font-bold ${at ? "" : "text-[var(--color-dim)]"}`}>{at || "Start time"}</span>
          <input type="time" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={at} onChange={(e) => setAt(e.target.value)} aria-label="Start time" />
          {at && (
            <button className="relative z-10 grid h-5 w-5 place-items-center rounded-full bg-white/10 text-[var(--color-mut)]" onClick={(e) => { e.preventDefault(); setAt(""); }} aria-label="Clear start time">
              <IconClose size={10} />
            </button>
          )}
        </label>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <div className="mb-2 flex gap-2">
            <button className="btn btn-sm flex-1" onClick={() => file.current?.click()} disabled={ocr != null}>
              <IconCamera size={16} /> {ocr != null ? `Reading ${Math.round(ocr * 100)}%` : "Photo"}
            </button>
          </div>
          {/* No `capture`: with it iOS jumps straight to the camera; without it, it asks library, camera or file. */}
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => photo(e.target)} />
          {ocrMsg && <div className="mb-2 text-[0.75rem] font-semibold text-[var(--color-warn)]">{ocrMsg}</div>}
          <textarea
            ref={ta}
            className="field num font-mono text-[15px] leading-relaxed"
            rows={Math.max(5, raw.split("\n").length + 1)}
            style={{ height: "auto", resize: "none" }}
            placeholder={"WU 400 free\nMain 3 x (4 x 100 @1:30 desc, 200 easy)\n8 x 50 sprint @1:00\nCD 200"}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            spellCheck={false}
            autoCapitalize="none"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK.map((q) => (
              <button key={q} className="chip shrink-0" onClick={() => insert(q)}>
                {q.trim()}
              </button>
            ))}
          </div>
        </div>
        <div className="sunk min-w-0 p-3">
          {p.totals.distance > 0 ? (
            <>
              <Totals p={p} />
              <div className="mt-3 border-t border-white/5 pt-3">
                <SetView p={p} />
              </div>
            </>
          ) : (
            <div className="grid h-full min-h-[120px] place-items-center text-sm text-[var(--color-dim)]">Preview</div>
          )}
          {p.warnings.length > 0 && <div className="mt-2 text-[0.72rem] text-[var(--color-warn)]">{p.warnings.length} line{p.warnings.length > 1 ? "s" : ""} not understood — kept as notes</div>}
        </div>
      </div>

      <div>
        <div className="eyebrow mb-2">How hard was it · RPE</div>
        <div className="grid grid-cols-10 gap-1">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              className="num h-10 rounded-xl text-sm font-extrabold"
              onClick={() => setRpe(rpe === n ? null : n)}
              style={{
                background: rpe === n ? `hsl(${130 - n * 13} 85% 55%)` : "rgba(255,255,255,.05)",
                color: rpe === n ? "#05070a" : "var(--color-mut)",
              }}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      {failed && <p className="text-center text-sm font-bold text-[var(--color-bad)]">Didn't save — try again.</p>}
      <div className="flex gap-2">
        {init.id && (
          <button className="btn" onClick={del}>
            Delete
          </button>
        )}
        <button className="btn btn-hot flex-1" disabled={busy || !p.totals.distance} onClick={save}>
          {busy ? "Saving…" : "Save set"}
        </button>
      </div>
    </div>
  );
}
