"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Segmented, Spinner } from "../ui/bits";
import { FOCUS, type Focus } from "@/lib/day";

const COLOURS = [
  ["#ff9a3c", "#ff5e62"],
  ["#2ee6d6", "#2f8bff"],
  ["#d9ff3a", "#3dff8f"],
  ["#ff9a3c", "#2ee6d6"],
];
const MOVING = [
  { v: "1.2", label: "Mostly sitting", sub: "Desk, lessons, driving" },
  { v: "1.3", label: "A bit of both", sub: "Up and about some of the day" },
  { v: "1.4", label: "On my feet", sub: "Active job, walk everywhere" },
];

function ageFrom(dob: string) {
  const [y, m, d] = dob.split("-").map(Number), n = new Date();
  return n.getFullYear() - y - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d) ? 1 : 0);
}

/** Who you are, one question at a time. Nothing is worked out until this is done. */
export default function Welcome() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [name, setName] = useState("");
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ sex: "" as "" | "male" | "female", dob: "", heightCm: "", weightKg: "", neat: "", focus: "" as "" | Focus });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([fetch("/api/me").then((r) => r.json()), fetch("/api/auth").then((r) => r.json())])
      .then(([m, a]) => {
        if (m.profile?.setupDone) return router.replace("/");
        setName(a.me?.display_name ?? "");
        setReady(true);
      })
      .catch(() => setReady(true));
  }, [router]);

  const age = f.dob ? ageFrom(f.dob) : null;
  const young = age != null && age < 18;
  const h = Number(f.heightCm), w = Number(f.weightKg);
  const steps = [
    {
      title: name ? `Hi ${name}` : "Hi",
      sub: "Four quick questions, so the numbers are yours.",
      problem: !f.sex ? "Pick one." : age == null || !(age >= 10 && age <= 100) ? "Check your date of birth." : "",
      body: (
        <>
          <Segmented options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} value={(f.sex || "none") as "male"} onChange={(v) => setF({ ...f, sex: v })} />
          <Label text="Date of birth">
            <input type="date" className="field [color-scheme:dark]" value={f.dob} onChange={(e) => setF({ ...f, dob: e.target.value })} />
          </Label>
        </>
      ),
    },
    {
      title: "Your size",
      sub: "You can weigh in whenever you like after this.",
      problem: !(h > 100 && h < 250) ? "Check your height, in cm." : !(w > 30 && w < 250) ? "Check your weight, in kg." : "",
      body: (
        <div className="grid grid-cols-2 gap-3">
          {([["heightCm", "Height", "cm"], ["weightKg", "Weight", "kg"]] as const).map(([k, l, u]) => (
            <Label key={k} text={l}>
              <span className="relative block">
                <input className="field num pr-10 text-xl font-extrabold" inputMode="decimal" aria-label={`${l} in ${u}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(",", ".").replace(/[^\d.]/g, "") })} />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-[var(--color-dim)]">{u}</span>
              </span>
            </Label>
          ))}
        </div>
      ),
    },
    {
      title: "Your day",
      sub: "Outside training.",
      problem: !f.neat ? "Pick one." : "",
      body: <Choices options={MOVING.map((m) => ({ id: m.v, label: m.label, sub: m.sub }))} value={f.neat} onChange={(v) => setF({ ...f, neat: v })} />,
    },
    ...(young
      ? []
      : [
          {
            title: "Your goal",
            sub: "Change it any time.",
            problem: !f.focus ? "Pick one." : "",
            body: <Choices options={(Object.keys(FOCUS) as Focus[]).map((k) => ({ id: k, label: FOCUS[k].label, sub: FOCUS[k].blurb }))} value={f.focus} onChange={(v) => setF({ ...f, focus: v as Focus })} />,
          },
        ]),
  ];
  const s = steps[step];
  // Answering clears the complaint.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setErr(""), [f]);
  const last = step === steps.length - 1;
  const [a1, a2] = COLOURS[step];

  async function next() {
    if (s.problem) return setErr(s.problem);
    setErr("");
    if (!last) return setStep(step + 1);
    setBusy(true);
    const r = await fetch("/api/me", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ setup: true, sex: f.sex, dob: f.dob, heightCm: h, weightKg: w, neat: Number(f.neat), ...(young ? {} : { focus: f.focus, focusAuto: false }) }),
    }).catch(() => null);
    if (r?.ok) return router.replace("/");
    setBusy(false);
    setErr((await r?.json().catch(() => null))?.error ?? "Didn't save — try again.");
  }

  if (!ready) return <main className="grid min-h-[100dvh] place-items-center"><Spinner /></main>;
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col px-6 pb-8 pt-6 safe-t safe-b" style={{ ["--a1" as any]: a1, ["--a2" as any]: a2, ["--a-ink" as any]: "#0b0d10" }}>
      <div className="flex gap-1.5 pt-2" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1} aria-label="Set-up">
        {steps.map((_, i) => (
          <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: i <= step ? "100%" : "0%", background: "linear-gradient(90deg,var(--a1),var(--a2))" }} />
          </span>
        ))}
      </div>
      <form
        key={step}
        className="flex flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        <div className="flex flex-1 flex-col justify-center gap-6 py-8">
          <div className="rise">
            <h1 className="display grad-text break-words text-[3.1rem]">{s.title}</h1>
            <p className="mt-2 text-[var(--color-mut)]">{s.sub}</p>
          </div>
          <div className="rise rise-1 space-y-4">{s.body}</div>
          {step > 0 && young && <p className="rise rise-2 text-sm text-[var(--color-mut)]">You're under 18, so your plan always keeps you fully fuelled.</p>}
        </div>
        <p className="mb-3 min-h-5 text-center text-sm font-semibold text-[var(--color-bad)]" role="alert">{err}</p>
        <div className="flex gap-2">
          {step > 0 && (
            <button type="button" className="btn h-14" onClick={() => (setErr(""), setStep(step - 1))}>
              Back
            </button>
          )}
          <button className="btn btn-hot h-14 flex-1 text-base" disabled={busy}>
            {busy ? "Saving…" : last ? "Build my plan" : "Next"}
          </button>
        </div>
      </form>
    </main>
  );
}

function Label({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <label className="block text-[0.78rem] font-bold text-[var(--color-mut)]">
      <span className="mb-1.5 block">{text}</span>
      {children}
    </label>
  );
}

function Choices({ options, value, onChange }: { options: { id: string; label: string; sub: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-2.5">
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            type="button"
            key={o.id}
            aria-pressed={on}
            onClick={() => onChange(o.id)}
            className="press w-full rounded-2xl border p-4 text-left"
            style={{ borderColor: on ? "color-mix(in oklab, var(--a1) 70%, transparent)" : "var(--color-line)", background: on ? "linear-gradient(140deg, color-mix(in oklab, var(--a1) 24%, transparent), transparent)" : "rgba(255,255,255,.03)" }}
          >
            <div className="text-base font-extrabold wide">{o.label}</div>
            <div className="mt-0.5 text-[0.8rem] text-[var(--color-mut)]">{o.sub}</div>
          </button>
        );
      })}
    </div>
  );
}
