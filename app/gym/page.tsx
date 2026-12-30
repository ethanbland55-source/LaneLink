"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Hero, Waiting, fmtDay } from "../ui/bits";
import { getJson, send } from "../ui/net";
import { IconCheck, IconClose, IconPlay, IconTimer } from "../ui/icons";
import { Sheet } from "../ui/sheet";
import { restAfterSet, restState, type RestWindow } from "@/lib/rest";

type Ex = {
  exerciseId: string;
  name: string;
  kind: "strength" | "power" | "plyo" | "core";
  sets: number;
  reps: number;
  perSide: boolean;
  /** The reps are metres. */
  metres?: boolean;
  holdSec: [number, number] | null;
  loadPct: number;
  rest: RestWindow;
  cue: string;
  loaded: boolean;
  /** Set by set, when the week was written by hand and they differ. */
  targets?: { reps: number; kg: number | null; tag: string; part: number }[];
  setsText: string | null;
  /** How much the + and − buttons move, on a plan of their own. */
  step?: number;
  suggest: { weightKg: number | null; why: string };
  last: { day: string; sets: { setNo: number; reps: number; weightKg: number | null }[] } | null;
  done: { setNo: number; reps: number; weightKg: number | null }[];
};
type State = {
  today: string;
  session: string;
  custom: boolean;
  sessions: { id: string; name: string }[];
  sessionName: string;
  mode: "build" | "taper" | "off";
  week: { label: string; strengthReps?: number; powerReps?: number; waveCycle?: number };
  active: { id: number; session: string; startedAt: string } | null;
  exercises: Ex[];
  recovery: string | null;
  recent: { id: number; day: string; session: string; name: string; startedAt: string; endedAt: string; sets: number }[];
};

const KIND_TAG: Record<Ex["kind"], string> = { strength: "Strength", power: "Power", plyo: "Power", core: "Core" };
const setsOf = (e: Ex) => e.setsText ?? `${e.sets} × ${e.reps}${e.metres ? " m" : ""}`;
const sideOf = (e: Ex) => (e.metres ? "arm" : "side");
const kgOf = (e: Ex) => (e.targets ? [...new Set(e.targets.flatMap((t) => (t.kg ? [t.kg] : [])))].join(" / ") : e.suggest.weightKg);
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Gym() {
  const [s, setS] = useState<State | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = (p?: string | null) =>
    getJson<State>(`/api/gym${p ? `?session=${encodeURIComponent(p)}` : ""}`)
      .then((j) => (setFailed(false), setS(j)))
      .catch(() => setFailed(true));
  useEffect(() => {
    load();
  }, []);

  async function post(body: any) {
    setBusy(true);
    const r = await send("/api/gym", "POST", body);
    setBusy(false);
    setFailed(!r);
    if (r) setS(await r.json());
  }

  if (!s) return <Waiting failed={failed} retry={() => load()} />;
  if (s.active) return <Workout s={s} post={post} busy={busy} failed={failed} />;

  return (
    <div className="space-y-5">
      <Hero eyebrow={s.week.label} title="Gym" />

      {s.custom && !s.session ? (
        <section className="rise rise-1 panel-hot p-5">
          <div className="text-xl font-extrabold wide">No gym plan yet</div>
          <p className="mt-1 text-sm text-[var(--color-mut)]">Pick a ready-made one or write your own.</p>
          <Link href="/gym/plan" className="btn btn-hot mt-5 h-14 w-full text-base">
            Set up my plan
          </Link>
        </section>
      ) : s.mode === "off" ? (
        <section className="rise rise-1 panel-hot p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-lg font-extrabold wide">No gym today</div>
            <Link href="/gym/plan" className="btn btn-sm shrink-0">
              Edit plan
            </Link>
          </div>
        </section>
      ) : (
        <section className="rise rise-1 panel-hot overflow-hidden p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="eyebrow">Next up</div>
              <div className="mt-1 flex items-baseline gap-3">
                {!s.custom && <span className="display grad-text text-[3.2rem]">{s.session}</span>}
                <span className={s.custom ? "display grad-text break-words text-[2.2rem] leading-tight" : "text-lg font-extrabold wide"}>{s.sessionName}</span>
              </div>
            </div>
            <Link href="/gym/plan" data-tour="gym-edit" className="btn btn-sm shrink-0">
              Edit plan
            </Link>
          </div>

          <div data-tour="gym-pick" className="mt-3 flex flex-wrap gap-1.5">
            {s.sessions.map(({ id: x, name }) => (
              <button
                key={x}
                className="chip"
                data-on={x === s.session}
                onClick={() => {
                  setPick(x);
                  load(x);
                }}
              >
                {name}
              </button>
            ))}
          </div>

          {s.recovery && <p className="mt-3 text-[0.8rem] font-semibold text-[var(--color-warn)]">{s.recovery}</p>}

          <ul data-tour="gym-next" className="mt-4 divide-y divide-white/5">
            {s.exercises.map((e) => (
              <li key={e.exerciseId} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{e.name}</span>
                  <span className="text-[0.7rem] font-bold text-[var(--color-dim)]">{KIND_TAG[e.kind]}</span>
                </span>
                <span className="num shrink-0 text-right">
                  <span className="block text-sm font-extrabold">
                    {setsOf(e)}
                    {e.perSide ? `/${sideOf(e)}` : ""}
                  </span>
                  {kgOf(e) ? <span className="text-[0.75rem] font-bold" style={{ color: "var(--a1)" }}>{kgOf(e)} kg</span> : null}
                </span>
              </li>
            ))}
          </ul>

          <button
            data-tour="gym-start"
            className="btn btn-hot mt-5 h-16 w-full text-lg"
            disabled={busy}
            onClick={() => post({ action: "start", session: pick ?? s.session })}
            style={{ boxShadow: "0 14px 40px -10px color-mix(in oklab, var(--a1) 80%, transparent)" }}
          >
            <IconPlay size={22} /> Start workout
          </button>
        </section>
      )}

      {s.recent.length > 0 && (
        <section className="rise rise-3">
          <div className="eyebrow mb-2">Recent</div>
          <div className="panel divide-y divide-white/5 px-4">
            {s.recent.map((w) => (
              <div key={w.id} className="flex items-center justify-between py-3">
                <span className="text-sm font-bold">
                  <span className="display mr-2" style={{ color: "var(--a1)" }}>
                    {s.custom ? w.name : w.session}
                  </span>
                  {fmtDay(w.day)}
                </span>
                <span className="num text-[0.8rem] text-[var(--color-mut)]">
                  {Math.round((Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60000)} min · {w.sets} set{w.sets === 1 ? "" : "s"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The workout                                                         */
/* ------------------------------------------------------------------ */

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function Workout({ s, post, busy, failed }: { s: State; post: (b: any) => Promise<void>; busy: boolean; failed: boolean }) {
  const now = useNow();
  const [rest, setRest] = useState<{ from: number; w: RestWindow; next: string; manual: boolean } | null>(null);
  const [cancel, setCancel] = useState(false);
  const pendingRest = useRef<number | null>(null);
  // A rest started by hand and just ended: the next tick is a set you forgot to log, not a new one.
  const catchUp = useRef<number>(0);
  const lastLog = useRef<number>(0);
  const lastRestEnd = useRef<number>(0);
  const elapsed = (now - Date.parse(s.active!.startedAt)) / 1000;
  const total = s.exercises.reduce((a, e) => a + e.sets, 0);
  const done = s.exercises.reduce((a, e) => a + e.done.length, 0);
  const current = s.exercises.find((e) => e.done.length < e.sets);

  useEffect(() => {
    document.body.dataset.focus = "1";
    return () => {
      delete document.body.dataset.focus;
    };
  }, []);

  function nextAfter(e: Ex, setNo: number) {
    const idx = s.exercises.indexOf(e);
    return setNo < e.sets ? `${e.name} · set ${setNo + 1}` : s.exercises[idx + 1] ? s.exercises[idx + 1].name : null;
  }

  /** Rest after set `setNo` of `e`; after an exercise's last set, the next exercise's window. */
  function restWindow(e: Ex, setNo: number, got?: { reps: number; weightKg: number | null }): RestWindow {
    const idx = s.exercises.indexOf(e);
    if (setNo >= e.sets && s.exercises[idx + 1]) return s.exercises[idx + 1].rest;
    const d = got ?? e.done.find((x) => x.setNo === setNo);
    return restAfterSet(e.rest, {
      setNo,
      sets: e.sets,
      workoutFrac: (done + (got ? 1 : 0)) / Math.max(1, total),
      reps: d?.reps,
      target: e.targets?.[setNo - 1]?.reps ?? e.reps,
      weightKg: d?.weightKg ?? null,
      suggestKg: e.targets ? e.targets[setNo - 1]?.kg : e.suggest.weightKg,
    });
  }

  function startRest() {
    const e = current;
    const lastDone = e ? e.done.length : 0;
    // If you're resting, you've just done the next set of the current exercise.
    const next = e ? nextAfter(e, lastDone + 1) ?? "" : "";
    // Logged a set since the last rest? Then this is just the timer reopened, not a forgotten set.
    const forgot = lastLog.current <= lastRestEnd.current;
    const w = e ? (forgot ? restWindow(e, lastDone + 1, { reps: e.reps, weightKg: e.done[e.done.length - 1]?.weightKg ?? e.suggest.weightKg }) : restWindow(e, Math.max(1, lastDone))) : { min: 120, ideal: 180, max: 240 };
    setRest({ from: Date.now(), w, next: forgot ? next : e ? `${e.name} · set ${lastDone + 1}` : "", manual: forgot });
  }

  async function logSet(e: Ex, setNo: number, weightKg: number | null, reps: number) {
    const late = Date.now() - catchUp.current < 120_000;
    catchUp.current = 0;
    lastLog.current = Date.now();
    const restSec = late ? null : pendingRest.current;
    if (!late) pendingRest.current = null;
    await post({ action: "set", workoutId: s.active!.id, exerciseId: e.exerciseId, setNo, reps, weightKg, restSec });
    const next = nextAfter(e, setNo);
    if (next && !late) setRest({ from: Date.now(), w: restWindow(e, setNo, { reps, weightKg }), next, manual: false });
  }

  return (
    <div className="space-y-4">
      <header className="sticky top-0 z-20 -mx-4 px-4 pb-3 pt-3 safe-t glass sm:-mx-6 sm:px-6" style={{ borderTop: 0, borderLeft: 0, borderRight: 0 }}>
        <div className="flex items-center gap-3">
          <button className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/5 text-[var(--color-mut)]" onClick={() => (done ? setCancel(true) : post({ action: "cancel", workoutId: s.active!.id }))} aria-label="Cancel workout">
            <IconClose size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="eyebrow truncate">
              {s.custom ? "" : `${s.session} · `}{s.sessionName} · {done}/{total} sets
            </div>
            <div className="display num text-[2rem] leading-tight">{fmt(elapsed)}</div>
          </div>
          <button className="btn btn-hot h-12 shrink-0 px-4 text-sm" onClick={startRest} aria-label="Start rest timer">
            <IconTimer size={18} /> Rest
          </button>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/5">
          <div className="h-full rounded-full" style={{ width: `${(done / Math.max(1, total)) * 100}%`, background: "linear-gradient(90deg,var(--a1),var(--a2))", transition: "width .5s" }} />
        </div>
      </header>

      {s.exercises.map((e, i) => (
        <ExerciseCard key={e.exerciseId} e={e} i={i} onLog={logSet} onUnlog={(n) => post({ action: "unset", workoutId: s.active!.id, exerciseId: e.exerciseId, setNo: n })} />
      ))}

      {failed && <p className="text-center text-sm font-bold text-[var(--color-bad)]">Didn't save — try that again.</p>}
      <button className="btn btn-hot h-14 w-full text-base" disabled={busy} onClick={() => post({ action: "end", workoutId: s.active!.id })}>
        Finish workout
      </button>

      <Sheet open={cancel} onClose={() => setCancel(false)} title="Cancel workout?">
        <p className="text-sm text-[var(--color-mut)]">
          The {done} logged set{done === 1 ? "" : "s"} will be deleted and {s.custom ? s.sessionName : s.session} stays next.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn h-12" onClick={() => setCancel(false)}>
            Keep going
          </button>
          <button
            className="btn h-12 text-[var(--color-warn)]"
            disabled={busy}
            onClick={async () => {
              await post({ action: "cancel", workoutId: s.active!.id });
              setCancel(false);
            }}
          >
            Delete it
          </button>
        </div>
      </Sheet>

      {rest && (
        <RestOverlay
          from={rest.from}
          w={rest.w}
          next={rest.next}
          onClose={(sec) => {
            pendingRest.current = sec;
            catchUp.current = rest.manual ? Date.now() : 0;
            lastRestEnd.current = Date.now();
            setRest(null);
          }}
        />
      )}
      <style>{`body[data-focus="1"] .corner{display:none}`}</style>
    </div>
  );
}

function ExerciseCard({ e, i, onLog, onUnlog }: { e: Ex; i: number; onLog: (e: Ex, n: number, w: number | null, r: number) => Promise<void>; onUnlog: (n: number) => void }) {
  const allDone = e.done.length >= e.sets;
  return (
    <article className="rise panel p-4" style={{ animationDelay: `${i * 0.04}s`, opacity: allDone ? 0.62 : 1 }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[1.05rem] font-extrabold wide">{e.name}</div>
          <div className="text-[0.72rem] font-bold text-[var(--color-mut)]">
            {setsOf(e)}
            {e.perSide ? ` per ${sideOf(e)}` : ""}
            {e.holdSec ? ` · hold ${e.holdSec[0]}–${e.holdSec[1]} s` : ""} · rest {fmt(e.rest.min)}–{fmt(e.rest.max)}
          </div>
        </div>
        <span className="chip shrink-0">{KIND_TAG[e.kind]}</span>
      </div>
      <div className="mt-3 space-y-2">
        <div className="grid grid-cols-[1.6rem_1fr_6.6rem_3rem] gap-2 text-center text-[0.62rem] font-bold uppercase tracking-wider text-[var(--color-dim)]">
          <span />
          <span>{e.loaded ? "kg" : "+ kg"}</span>
          <span>{e.metres ? "metres" : "reps"}{e.perSide ? ` / ${sideOf(e)}` : ""}</span>
          <span />
        </div>
        {Array.from({ length: e.sets }, (_, k) => k + 1).map((n) => (
          <SetRow key={n} e={e} n={n} onLog={onLog} onUnlog={onUnlog} />
        ))}
      </div>
      {e.suggest.weightKg != null && e.suggest.why && e.done.length === 0 && <p className="mt-2 text-[0.7rem] text-[var(--color-dim)]">{e.suggest.why}</p>}
    </article>
  );
}

function Stepper({ value, onChange, step, unit, w = "w-full" }: { value: string; onChange: (v: string) => void; step: number; unit: string; w?: string }) {
  const bump = (d: number) => {
    const v = Math.max(0, Math.round(((Number(value) || 0) + d) * 10) / 10);
    onChange(String(v));
  };
  return (
    <div className={`flex h-12 items-center rounded-2xl border border-white/10 bg-black/30 ${w}`}>
      <button className="h-full w-9 text-lg font-bold text-[var(--color-mut)]" onClick={() => bump(-step)} aria-label={`Minus ${step}`}>
        −
      </button>
      <input
        className={`num w-0 min-w-0 flex-1 bg-transparent text-center font-extrabold outline-none ${value.length > 4 ? "text-[0.76rem] tracking-tight" : value.length > 3 ? "text-[0.9rem] tracking-tight" : value.length > 2 ? "text-[1rem] tracking-tight" : "text-[1.15rem]"}`}
        inputMode="decimal"
        value={value}
        onChange={(ev) => onChange(ev.target.value.replace(/[^\d.]/g, ""))}
        placeholder={unit}
        aria-label={unit}
      />
      <button className="h-full w-9 text-lg font-bold text-[var(--color-mut)]" onClick={() => bump(step)} aria-label={`Plus ${step}`}>
        +
      </button>
    </div>
  );
}

function SetRow({ e, n, onLog, onUnlog }: { e: Ex; n: number; onLog: (e: Ex, n: number, w: number | null, r: number) => Promise<void>; onUnlog: (n: number) => void }) {
  const done = e.done.find((d) => d.setNo === n);
  const prev = e.last?.sets.find((d) => d.setNo === n) ?? e.last?.sets[e.last.sets.length - 1];
  const prevDone = e.done[e.done.length - 1];
  const target = e.targets?.[n - 1];
  // What you just used carries on, unless this set is meant to be a different weight.
  const follow = !target || e.targets![(prevDone?.setNo ?? 0) - 1]?.part === target.part;
  const startW = done ? done.weightKg : (follow ? prevDone?.weightKg : null) ?? (target ? target.kg : e.suggest.weightKg ?? prev?.weightKg ?? null);
  const [w, setW] = useState(startW != null ? String(startW) : "");
  const [r, setR] = useState(String(done?.reps ?? target?.reps ?? e.reps));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!done && follow && prevDone?.weightKg != null) setW(String(prevDone.weightKg));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevDone?.weightKg]);

  return (
    <div>
      <div className="grid grid-cols-[1.6rem_1fr_6.6rem_3rem] items-center gap-2">
        <span className="display num text-center text-[var(--color-dim)]">{n}</span>
        <Stepper value={w} onChange={setW} step={e.step ?? (e.loaded ? 2.5 : 1.25)} unit={e.loaded ? "kg" : "BW"} />
        <Stepper value={r} onChange={setR} step={e.metres ? 5 : 1} unit={e.metres ? "m" : "reps"} />
        <button
          className="grid h-12 w-12 place-items-center rounded-2xl transition"
          disabled={saving}
          aria-label={done ? `Undo set ${n}` : `Log set ${n}`}
          style={done ? { background: "linear-gradient(120deg,var(--a1),var(--a2))", color: "var(--a-ink)" } : { background: "rgba(255,255,255,.07)", color: "var(--color-mut)" }}
          onClick={async () => {
            if (done) return onUnlog(n);
            setSaving(true);
            await onLog(e, n, w !== "" && Number(w) > 0 ? Number(w) : null, Number(r) || 0);
            setSaving(false);
          }}
        >
          <IconCheck size={22} />
        </button>
      </div>
      {(prev || target?.tag) && (
        <div className="num ml-[2.1rem] mt-0.5 text-[0.7rem] font-semibold text-white/30">
          {target?.tag && <span style={{ color: "var(--a1)" }}>{target.tag}</span>}
          {target?.tag && prev ? " · " : ""}
          {prev ? `last: ${prev.weightKg != null ? `${prev.weightKg} kg × ` : ""}${prev.reps}${e.metres ? " m" : ""}` : ""}
        </div>
      )}
    </div>
  );
}

/** Full screen. Red until the minimum, green through the ideal window, amber once you've waited too long. Tap anywhere to go. */
function RestOverlay({ from, w, next, onClose }: { from: number; w: RestWindow; next: string; onClose: (sec: number) => void }) {
  const now = useNow(250);
  const t = (now - from) / 1000;
  const st = restState(t, w);
  const colour = st === "short" ? "#ff4d5e" : st === "ready" ? "#3ddc84" : "#ffb020";
  const buzzed = useRef<string>("");
  useEffect(() => {
    if (buzzed.current !== st) {
      buzzed.current = st;
      try {
        navigator.vibrate?.(st === "ready" ? [120, 60, 120] : st === "long" ? 300 : 0);
      } catch {}
    }
  }, [st]);
  const R = 120, C = 2 * Math.PI * R, SW = 16;
  const frac = Math.min(1, t / w.max);
  // A round cap pokes half the stroke past the arc's end; take it off so the
  // tip reaches each mark exactly when the clock does.
  const arc = Math.max(0.01, frac * C - SW / 2);
  const tick = (v: number) => {
    const a = (v / w.max) * 2 * Math.PI;
    return { x1: 145 + (R - 13) * Math.cos(a), y1: 145 + (R - 13) * Math.sin(a), x2: 145 + (R + 13) * Math.cos(a), y2: 145 + (R + 13) * Math.sin(a) };
  };
  return (
    <button
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-6 safe-t safe-b"
      style={{ background: `radial-gradient(80% 60% at 50% 45%, color-mix(in oklab, ${colour} 30%, #05070a), #05070a 75%)`, transition: "background .6s" }}
      onClick={() => onClose(Math.round(t))}
      aria-label="End rest"
    >
      <div className="eyebrow" style={{ color: colour }}>
        {st === "short" ? "Keep resting" : st === "ready" ? "Go when ready" : "Rest is getting long"}
      </div>
      <div className="relative grid place-items-center">
        <svg width="290" height="290" viewBox="0 0 290 290" style={{ transform: "rotate(-90deg)" }}>
          <circle cx="145" cy="145" r={R} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth={SW} />
          <circle cx="145" cy="145" r={R} fill="none" stroke={colour} strokeWidth={SW} strokeLinecap="round" strokeDasharray={`${arc} ${C}`} style={{ transition: "stroke .6s", filter: `drop-shadow(0 0 14px ${colour})` }} />
          {[w.min, w.ideal].map((v, i) => (
            <line key={i} {...tick(v)} stroke="#fff" strokeWidth={3} strokeLinecap="round" opacity={i ? 0.9 : 0.55} />
          ))}
        </svg>
        <div className="absolute text-center">
          <div className="display num text-[4.6rem] leading-none" style={{ color: colour }}>
            {fmt(t)}
          </div>
          <div className="num mt-2 text-sm font-bold text-[var(--color-mut)]">
            go {fmt(w.min)} · best {fmt(w.ideal)}
          </div>
        </div>
      </div>
      {next && (
        <div className="text-center">
          <div className="eyebrow">Next</div>
          <div className="mt-1 text-lg font-extrabold wide">{next}</div>
        </div>
      )}
      <div className="text-[0.8rem] text-[var(--color-dim)]">Tap to go</div>
    </button>
  );
}
