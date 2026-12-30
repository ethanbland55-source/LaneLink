"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Hero, Segmented, Waiting } from "../../ui/bits";
import { Sheet } from "../../ui/sheet";
import { IconChevron, IconPlus, IconTrash } from "../../ui/icons";
import { getJson } from "../../ui/net";

type Num = number | string | null;
type Step = { reps: Num; pct: Num };
type Cycle = { type: "same" } | { type: "cycle"; weeks: Step[]; now?: number; anchor?: string } | { type: "build"; weeksEach: Num; steps: Step[] };
type Kind = "strength" | "power" | "plyo" | "core";
type Ex = { id?: string; name: string; kind: Kind; sets: Num; reps: Num; perSide: boolean; bodyweight: boolean; startKg: Num; stepKg: Num };
type Sess = { id?: string; name: string; cycle: Cycle; exercises: Ex[] };
type Taper = { on: boolean; from: Num; stop: Num; sets: Num; reps: Num; pct: Num };
type Data = { builtIn: boolean; sessions: Sess[]; taper: Taper };

const ex = (name: string, o: Partial<Ex> = {}): Ex => ({ name, kind: "strength", sets: 3, reps: 8, perSide: false, bodyweight: false, startKg: null, stepKg: 2.5, ...o });
const body = (name: string, o: Partial<Ex> = {}) => ex(name, { bodyweight: true, ...o });
const core = (name: string, o: Partial<Ex> = {}) => ex(name, { kind: "core", bodyweight: true, reps: 10, ...o });
const sess = (name: string, exercises: Ex[]): Sess => ({ name, cycle: { type: "same" }, exercises });

/** Ordinary starting points. Everything in them can be changed. */
const STARTS: { name: string; sub: string; make: () => Sess[] }[] = [
  {
    name: "Full body",
    sub: "2 sessions",
    make: () => [
      sess("Full body A", [ex("Squat", { stepKg: 5 }), ex("Bench press"), ex("Seated row"), ex("Romanian deadlift", { stepKg: 5 }), core("Dead bug", { perSide: true })]),
      sess("Full body B", [ex("Deadlift", { reps: 5, stepKg: 5 }), ex("Overhead press"), body("Pull-up", { reps: 6 }), ex("Split squat", { perSide: true }), core("Side plank reach", { perSide: true })]),
    ],
  },
  {
    name: "Upper and lower",
    sub: "2 sessions",
    make: () => [
      sess("Upper", [ex("Bench press"), ex("Seated row"), ex("Overhead press"), ex("Lat pulldown", { reps: 10 }), core("Pallof press", { perSide: true })]),
      sess("Lower", [ex("Squat", { stepKg: 5 }), ex("Romanian deadlift", { stepKg: 5 }), ex("Split squat", { perSide: true }), ex("Calf raise", { reps: 12 }), core("Hanging knee raise")]),
    ],
  },
  {
    name: "Push, pull, legs",
    sub: "3 sessions",
    make: () => [
      sess("Push", [ex("Bench press"), ex("Overhead press"), body("Dips"), ex("Triceps pushdown", { reps: 12 })]),
      sess("Pull", [body("Pull-up", { reps: 6 }), ex("Seated row"), ex("Face pull", { reps: 12 }), ex("Biceps curl", { reps: 12 })]),
      sess("Legs", [ex("Squat", { stepKg: 5 }), ex("Romanian deadlift", { stepKg: 5 }), ex("Leg press", { reps: 10, stepKg: 5 }), ex("Calf raise", { reps: 12 })]),
    ],
  },
];

const KINDS: { value: Kind; label: string }[] = [
  { value: "strength", label: "Strength" },
  { value: "power", label: "Power" },
  { value: "plyo", label: "Jumps" },
  { value: "core", label: "Core" },
];

const cycleText = (c: Cycle) =>
  c.type === "same" ? "Same every week" : c.type === "cycle" ? `${c.weeks.map((w) => w.reps).join(", ")} reps · week ${c.now ?? 1} of ${c.weeks.length}` : `${c.steps.map((w) => w.reps).join(", ")} reps, building to a meet`;

export default function GymPlanPage() {
  const router = useRouter();
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [edit, setEdit] = useState<{ i: number; s: Sess } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => {
    setFailed(false);
    getJson<Data>("/api/gym/plan").then((x) => (x.builtIn ? router.replace("/gym") : setD(x))).catch(() => setFailed(true));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  async function save(b: { sessions?: Sess[]; taper?: Taper }): Promise<string | null> {
    setBusy(true);
    try {
      const r = await fetch("/api/gym/plan", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return j.error || "Didn't save — try again.";
      setD(j);
      return null;
    } catch {
      return "Didn't save — try again.";
    } finally {
      setBusy(false);
    }
  }

  if (!d) return <Waiting failed={failed} retry={load} />;
  const put = async (sessions: Sess[]) => {
    const e = await save({ sessions });
    setErr(e ?? "");
    return !e;
  };

  return (
    <div className="space-y-5">
      <Hero back="/gym" eyebrow="Gym" title="Plan" />

      {d.sessions.length === 0 ? (
        <section data-tour="plan-new" className="rise rise-1 space-y-2.5">
          <p className="text-sm text-[var(--color-mut)]">Start from one of these and change anything, or write your own.</p>
          {STARTS.map((s) => (
            <button key={s.name} className="panel press flex w-full items-center justify-between p-4 text-left" disabled={busy} onClick={() => put(s.make())}>
              <span>
                <span className="block text-base font-extrabold wide">{s.name}</span>
                <span className="text-[0.78rem] text-[var(--color-mut)]">{s.sub}</span>
              </span>
              <IconChevron className="text-[var(--color-mut)]" />
            </button>
          ))}
          <button className="btn btn-hot h-14 w-full" onClick={() => (setErr(""), setEdit({ i: 0, s: sess("", []) }))}>
            <IconPlus size={18} /> Write my own
          </button>
        </section>
      ) : (
        <section data-tour="plan-sessions" className="rise rise-1 space-y-2.5">
          <p className="text-sm text-[var(--color-mut)]">You do these in order, on whatever days you train.</p>
          {d.sessions.map((s, i) => (
            <div key={s.id} className="panel flex items-center">
              <button className="press flex min-w-0 flex-1 items-center gap-3 p-4 text-left" onClick={() => (setErr(""), setEdit({ i, s: structuredClone(s) }))}>
                <span className="display num grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-lg" style={{ background: "linear-gradient(120deg,var(--a1),var(--a2))", color: "var(--a-ink)" }}>
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-extrabold wide">{s.name}</span>
                  <span className="block truncate text-[0.78rem] text-[var(--color-mut)]">
                    {s.exercises.length} exercise{s.exercises.length === 1 ? "" : "s"} · {cycleText(s.cycle)}
                  </span>
                </span>
              </button>
              {i > 0 && (
                <button className="btn btn-icon btn-ghost mr-1" disabled={busy} aria-label={`Move ${s.name} up`} onClick={() => put(d.sessions.map((x, j) => (j === i - 1 ? s : j === i ? d.sessions[i - 1] : x)))}>
                  <IconChevron dir="up" size={16} />
                </button>
              )}
            </div>
          ))}
          <button className="btn w-full" onClick={() => (setErr(""), setEdit({ i: d.sessions.length, s: sess("", []) }))}>
            <IconPlus size={18} /> Add a session
          </button>
        </section>
      )}
      {err && !edit && <p className="text-center text-sm font-bold text-[var(--color-bad)]">{err}</p>}

      <TaperCard key={JSON.stringify(d.taper)} t={d.taper} busy={busy} onSave={(taper) => save({ taper })} />

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.s.id ? "Edit session" : "New session"} wide>
        {edit && (
          <SessionForm
            s={edit.s}
            err={err}
            busy={busy}
            onSave={async (s) => (await put(edit.i < d.sessions.length ? d.sessions.map((x, j) => (j === edit.i ? s : x)) : [...d.sessions, s])) && setEdit(null)}
            onDelete={edit.s.id ? async () => (await put(d.sessions.filter((_, j) => j !== edit.i))) && setEdit(null) : undefined}
          />
        )}
      </Sheet>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SessionForm({ s: init, err, busy, onSave, onDelete }: { s: Sess; err: string; busy: boolean; onSave: (s: Sess) => void; onDelete?: () => void }) {
  const [s, setS] = useState(init);
  const [open, setOpen] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const [added, setAdded] = useState("");
  const setEx = (i: number, e: Partial<Ex>) => setS((x) => ({ ...x, exercises: x.exercises.map((y, j) => (j === i ? { ...y, ...e } : y)) }));
  const cycling = s.cycle.type !== "same";

  function setType(type: Cycle["type"]) {
    if (type === s.cycle.type) return;
    const cycle: Cycle = type === "same" ? { type } : type === "cycle" ? { type, now: 1, weeks: [3, 4, 5].map((reps) => ({ reps, pct: 100 })) } : { type, weeksEach: 3, steps: [8, 5, 3].map((reps) => ({ reps, pct: 100 })) };
    setS((x) => ({
      ...x,
      cycle,
      // Main lifts follow a new cycle; core keeps its own reps. Back to "same" and everything needs reps again.
      exercises: x.exercises.map((e) => (type === "same" ? { ...e, reps: e.reps ?? 8 } : x.cycle.type === "same" && e.kind !== "core" ? { ...e, reps: null } : e)),
    }));
  }
  function add() {
    const name = added.trim();
    if (!name) return;
    setS((x) => ({ ...x, exercises: [...x.exercises, ex(name, { reps: cycling ? null : 8 })] }));
    setOpen(s.exercises.length);
    setAdded("");
  }

  return (
    <div className="space-y-5">
      <input className="field" placeholder="Session name, like Upper body" aria-label="Session name" value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} />

      <div>
        <div className="eyebrow mb-2">Reps from week to week</div>
        <Segmented options={[{ value: "same", label: "Same" }, { value: "cycle", label: "Cycle" }, { value: "build", label: "To a meet" }]} value={s.cycle.type} onChange={setType} />
        <p className="mt-2 text-[0.78rem] text-[var(--color-mut)]">
          {s.cycle.type === "same" ? "Each exercise keeps its own reps." : s.cycle.type === "cycle" ? "Goes through these weeks, then starts again a bit heavier." : "Works down these steps so the last one ends as your meet gets close."}
        </p>
        {s.cycle.type === "cycle" && (
          <Steps
            label="Week"
            steps={s.cycle.weeks}
            now={s.cycle.now ?? 1}
            onNow={(now) => setS({ ...s, cycle: { ...s.cycle, now } as Cycle })}
            onChange={(weeks) => setS({ ...s, cycle: { ...s.cycle, weeks, now: Math.min((s.cycle as any).now ?? 1, weeks.length) } as Cycle })}
          />
        )}
        {s.cycle.type === "build" && (
          <>
            <Steps label="Step" steps={s.cycle.steps} onChange={(steps) => setS({ ...s, cycle: { ...s.cycle, steps } as Cycle })} />
            <div className="mt-3 w-40">
              <NumField label="Weeks on each step" value={s.cycle.weeksEach} onChange={(weeksEach) => setS({ ...s, cycle: { ...s.cycle, weeksEach } as Cycle })} />
            </div>
          </>
        )}
      </div>

      <div>
        <div className="eyebrow mb-2">Exercises</div>
        <div className="space-y-2">
          {s.exercises.map((e, i) => (
            <div key={e.id ?? `n${i}`} className="sunk">
              <div className="flex items-center">
                <button className="flex min-w-0 flex-1 items-center gap-2 p-3 text-left" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                  <span className="min-w-0 flex-1 truncate font-bold">{e.name || "No name"}</span>
                  <span className="num shrink-0 text-[0.8rem] font-bold text-[var(--color-mut)]">
                    {e.sets || "?"} × {e.reps ?? "cycle"}
                    {e.startKg ? ` · ${e.startKg} kg` : ""}
                  </span>
                  <IconChevron dir={open === i ? "up" : "down"} size={14} className="shrink-0 text-[var(--color-mut)]" />
                </button>
              </div>
              {open === i && (
                <div className="pop space-y-3 border-t border-white/5 p-3">
                  <input className="field" aria-label="Exercise name" value={e.name} onChange={(v) => setEx(i, { name: v.target.value })} />
                  <Segmented options={KINDS} value={e.kind} onChange={(kind) => setEx(i, { kind })} />
                  <div className="grid grid-cols-2 gap-2">
                    <NumField label="Sets" value={e.sets} onChange={(sets) => setEx(i, { sets })} />
                    <NumField label={cycling ? "Reps (blank = cycle)" : "Reps"} value={e.reps} placeholder={cycling ? "Cycle" : ""} onChange={(reps) => setEx(i, { reps })} />
                    <NumField label={e.bodyweight ? "Added weight (kg)" : "Starting weight (kg)"} decimal value={e.startKg} onChange={(startKg) => setEx(i, { startKg })} />
                    <NumField label="Goes up by (kg)" decimal value={e.stepKg} onChange={(stepKg) => setEx(i, { stepKg })} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="chip" data-on={e.bodyweight} aria-pressed={e.bodyweight} onClick={() => setEx(i, { bodyweight: !e.bodyweight })}>Bodyweight</button>
                    <button className="chip" data-on={e.perSide} aria-pressed={e.perSide} onClick={() => setEx(i, { perSide: !e.perSide })}>Each side</button>
                  </div>
                  <div className="flex gap-2">
                    <button
                      className="btn btn-sm flex-1"
                      disabled={i === 0}
                      onClick={() => {
                        setS((x) => { const y = [...x.exercises]; [y[i - 1], y[i]] = [y[i], y[i - 1]]; return { ...x, exercises: y }; });
                        setOpen(i - 1);
                      }}
                    >
                      <IconChevron dir="up" size={14} /> Move up
                    </button>
                    <button className="btn btn-sm flex-1" onClick={() => (setS((x) => ({ ...x, exercises: x.exercises.filter((_, j) => j !== i) })), setOpen(null))}>
                      <IconTrash size={14} /> Remove
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
        <form className="mt-2 flex gap-2" onSubmit={(e) => (e.preventDefault(), add())}>
          <input className="field min-w-0 flex-1" placeholder="Add an exercise" aria-label="Add an exercise" value={added} onChange={(e) => setAdded(e.target.value)} />
          <button className="btn btn-icon shrink-0" aria-label="Add" disabled={!added.trim()}>
            <IconPlus size={18} />
          </button>
        </form>
      </div>

      {err && <p className="text-sm font-semibold text-[var(--color-bad)]" role="alert">{err}</p>}
      <div className="flex gap-2">
        {onDelete && (
          <button className="btn" disabled={busy} onClick={() => (sure ? onDelete() : setSure(true))}>
            {sure ? "Really delete?" : "Delete"}
          </button>
        )}
        <button className="btn btn-hot flex-1" disabled={busy} onClick={() => onSave(s)}>
          {busy ? "Saving…" : "Save session"}
        </button>
      </div>
    </div>
  );
}

function Steps({ label, steps, now, onNow, onChange }: { label: string; steps: Step[]; now?: number; onNow?: (n: number) => void; onChange: (s: Step[]) => void }) {
  const set = (i: number, x: Partial<Step>) => onChange(steps.map((y, j) => (j === i ? { ...y, ...x } : y)));
  return (
    <div className="mt-3 space-y-2">
      {steps.map((x, i) => (
        <div key={i} className="flex items-center gap-2">
          {onNow ? (
            <button className="chip w-[5.6rem] shrink-0 justify-center" data-on={now === i + 1} aria-pressed={now === i + 1} aria-label={`This week is week ${i + 1}`} onClick={() => onNow(i + 1)}>
              {now === i + 1 ? "This week" : `${label} ${i + 1}`}
            </button>
          ) : (
            <span className="w-14 shrink-0 text-[0.8rem] font-bold text-[var(--color-mut)]">{label} {i + 1}</span>
          )}
          <Mini unit="reps" label={`${label} ${i + 1} reps`} value={x.reps} onChange={(reps) => set(i, { reps })} />
          <Mini unit="%" label={`${label} ${i + 1} weight percent`} value={x.pct} onChange={(pct) => set(i, { pct })} />
          <button className="btn btn-icon btn-sm btn-ghost shrink-0" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} disabled={steps.length === 1} onClick={() => onChange(steps.filter((_, j) => j !== i))}>
            <IconTrash size={15} />
          </button>
        </div>
      ))}
      {steps.length < 12 && (
        <button className="btn btn-sm w-full" onClick={() => onChange([...steps, { ...steps[steps.length - 1] }])}>
          <IconPlus size={14} /> Add a {label.toLowerCase()}
        </button>
      )}
      <p className="text-[0.75rem] text-[var(--color-dim)]">{onNow ? "Tap the week you're on now. " : ""}The % is how much of your normal weight to use. Try 80 for a lighter week.</p>
    </div>
  );
}

const digits = (v: string, decimal?: boolean) => (decimal ? v.replace(",", ".").replace(/[^\d.]/g, "") : v.replace(/\D/g, ""));

function Mini({ unit, label, value, onChange }: { unit: string; label: string; value: Num; onChange: (v: Num) => void }) {
  return (
    <span className="relative min-w-0 flex-1">
      <input className="field num min-h-[40px] py-1.5 pr-9" inputMode="numeric" aria-label={label} value={value ?? ""} onChange={(e) => onChange(digits(e.target.value) || null)} />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[0.72rem] text-[var(--color-dim)]">{unit}</span>
    </span>
  );
}

function NumField({ label, value, onChange, decimal, placeholder }: { label: string; value: Num; onChange: (v: Num) => void; decimal?: boolean; placeholder?: string }) {
  return (
    <label className="block text-[0.72rem] font-bold text-[var(--color-mut)]">
      <span className="mb-1 block">{label}</span>
      <input className="field num" inputMode={decimal ? "decimal" : "numeric"} placeholder={placeholder} value={value ?? ""} onChange={(e) => onChange(digits(e.target.value, decimal) || null)} />
    </label>
  );
}

/* ------------------------------------------------------------------ */

function TaperCard({ t: init, busy, onSave }: { t: Taper; busy: boolean; onSave: (t: Taper) => Promise<string | null> }) {
  const [t, setT] = useState(init);
  const [err, setErr] = useState("");
  const changed = JSON.stringify(t) !== JSON.stringify(init);
  const save = async (x: Taper) => setErr((await onSave(x)) ?? "");
  return (
    <section data-tour="plan-taper" className="rise rise-2 panel space-y-4 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-base font-extrabold wide">Ease off before a meet</div>
          <div className="text-[0.78rem] text-[var(--color-mut)]">{t.on ? "For meets you mark as A, or full send." : "Gym carries on as normal up to the meet."}</div>
        </div>
        <button
          role="switch"
          aria-checked={t.on}
          aria-label="Ease off before a meet"
          disabled={busy}
          onClick={() => (setT({ ...t, on: !t.on }), save({ ...init, on: !t.on }))}
          className="relative h-8 w-14 shrink-0 rounded-full transition"
          style={{ background: t.on ? "linear-gradient(100deg,var(--a1),var(--a2))" : "rgba(255,255,255,.12)" }}
        >
          <span className="absolute top-1 h-6 w-6 rounded-full bg-white transition-all" style={{ left: t.on ? 28 : 4 }} />
        </button>
      </div>
      {t.on && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <NumField label="Start, days before" value={t.from} onChange={(from) => setT({ ...t, from })} />
            <NumField label="Stop gym, days before" value={t.stop} onChange={(stop) => setT({ ...t, stop: stop ?? 0 })} />
            <NumField label="Sets" value={t.sets} onChange={(sets) => setT({ ...t, sets })} />
            <NumField label="Weight (%)" value={t.pct} onChange={(pct) => setT({ ...t, pct })} />
            <NumField label="Reps (blank = normal)" placeholder="Normal" value={t.reps} onChange={(reps) => setT({ ...t, reps })} />
          </div>
          {err && <p className="text-sm font-semibold text-[var(--color-bad)]" role="alert">{err}</p>}
          {changed && (
            <button className="btn btn-hot w-full" disabled={busy} onClick={() => save(t)}>
              Save
            </button>
          )}
        </>
      )}
    </section>
  );
}
