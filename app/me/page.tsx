"use client";

import { useEffect, useState } from "react";
import { Hero, Segmented, Spinner, fmtDay } from "../ui/bits";
import { Sheet } from "../ui/sheet";
import { PatternPad, type PadState } from "../ui/pattern-pad";
import { IconCopy, IconCheck } from "../ui/icons";

type Profile = { sex: "male" | "female"; dob: string | null; heightCm: number; weightKg: number; neat: number; bfTarget: number | null; waveAnchor: string | null };
type Auth = { me: { display_name: string; username: string }; lockMinutes: number; devices: { id: string; label: string; lastSeen: string | null; current: boolean }[] };

const NEAT = [
  { v: 1.2, label: "Desk" },
  { v: 1.3, label: "Mixed" },
  { v: 1.4, label: "On feet" },
];

export default function Me() {
  const [p, setP] = useState<Profile | null>(null);
  const [tokens, setTokens] = useState<{ id: number; label: string; lastUsed: string | null }[]>([]);
  const [auth, setAuth] = useState<Auth | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [pattern, setPattern] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = () => {
    fetch("/api/me").then((r) => r.json()).then((d) => (setP(d.profile), setTokens(d.tokens)));
    fetch("/api/auth").then((r) => r.json()).then(setAuth);
  };
  useEffect(load, []);

  async function save(body: any) {
    const r = await fetch("/api/me", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json();
    setP(d.profile);
    setTokens(d.tokens);
    if (d.token) setNewToken(d.token);
    setSaved(true);
    setTimeout(() => setSaved(false), 1200);
  }
  async function authPut(body: any) {
    await fetch("/api/auth", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    fetch("/api/auth").then((r) => r.json()).then(setAuth);
  }

  if (!p || !auth) return <div className="grid min-h-[60vh] place-items-center"><Spinner /></div>;

  return (
    <div className="space-y-5">
      <Hero eyebrow={auth.me?.display_name ?? ""} title="You" right={saved ? <span className="chip mb-2" data-on="true"><IconCheck size={14} /> Saved</span> : null} />

      <Card title="Body">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date of birth">
            <input type="date" className="field [color-scheme:dark]" defaultValue={p.dob ?? ""} onBlur={(e) => e.target.value && save({ dob: e.target.value })} />
          </Field>
          <Field label="Height (cm)">
            <input className="field num" inputMode="decimal" defaultValue={Math.round(p.heightCm * 10) / 10} onBlur={(e) => save({ heightCm: Number(e.target.value) })} />
          </Field>
          <Field label="Body fat target (%)">
            <input className="field num" inputMode="decimal" defaultValue={p.bfTarget ?? ""} onBlur={(e) => save({ bfTarget: e.target.value ? Number(e.target.value) : null })} />
          </Field>
          <Field label="Sex">
            <Segmented options={[{ value: "male", label: "M" }, { value: "female", label: "F" }]} value={p.sex} onChange={(v) => save({ sex: v })} />
          </Field>
        </div>
        <Field label="Outside training">
          <Segmented options={NEAT.map((n) => ({ value: String(n.v), label: n.label }))} value={String(NEAT.reduce((a, b) => (Math.abs(b.v - p.neat) < Math.abs(a.v - p.neat) ? b : a)).v)} onChange={(v) => save({ neat: Number(v) })} />
        </Field>
      </Card>

      <Card title="Gym">
        <Field label="A week that was a ×3 power week">
          <input type="date" className="field [color-scheme:dark]" defaultValue={p.waveAnchor ?? ""} onBlur={(e) => e.target.value && save({ waveAnchor: e.target.value })} />
        </Field>
      </Card>

      <Card title="Daily weight from Apple Health (optional)">
        <ol className="list-decimal space-y-1.5 pl-5 text-[0.82rem] text-[var(--color-mut)]">
          <li>Fitdays → Me → Apple Health → turn on.</li>
          <li>
            Shortcuts → new shortcut: <b className="text-white">Find Health Samples</b> (Weight, latest first, limit 1) and again for Body Fat Percentage →{" "}
            <b className="text-white">Get Contents of URL</b>: POST to the address below, header <code>Authorization: Bearer &lt;token&gt;</code>, JSON body{" "}
            <code>weight</code>, <code>bodyFat</code>.
          </li>
          <li>Automation → App → Fitdays → Is Closed → Run Immediately → that shortcut.</li>
        </ol>
        <Copyable text={typeof window !== "undefined" ? `${location.origin}/api/ingest` : "/api/ingest"} />
        {newToken && (
          <div className="pop rounded-2xl border border-[var(--color-warn)]/40 p-3">
            <div className="text-[0.75rem] font-bold text-[var(--color-warn)]">Your token — shown once</div>
            <Copyable text={newToken} />
          </div>
        )}
        <div className="space-y-1">
          {tokens.map((t) => (
            <div key={t.id} className="flex items-center justify-between text-[0.8rem]">
              <span className="text-[var(--color-mut)]">
                Token {t.id} · {t.lastUsed ? `used ${fmtDay(t.lastUsed.slice(0, 10), { day: "numeric", month: "short" })}` : "not used yet"}
              </span>
              <button className="btn btn-sm btn-ghost" onClick={() => save({ deleteToken: t.id })}>
                Remove
              </button>
            </div>
          ))}
        </div>
        <button className="btn btn-sm w-full" onClick={() => save({ newToken: true })}>
          New token
        </button>
      </Card>

      <Card title="Unlock">
        <button className="btn w-full" onClick={() => setPattern(true)}>
          Change pattern
        </button>
        <Field label="Lock after">
          <Segmented
            options={[
              { value: "5", label: "5 min" },
              { value: "30", label: "30 min" },
              { value: "120", label: "2 h" },
              { value: "0", label: "Never" },
            ]}
            value={String([5, 30, 120, 0].includes(auth.lockMinutes) ? auth.lockMinutes : 30)}
            onChange={(v) => authPut({ lock_minutes: Number(v) })}
          />
        </Field>
        <div className="space-y-1">
          <div className="eyebrow">Trusted devices</div>
          {auth.devices.map((d) => (
            <div key={d.id} className="flex items-center justify-between py-1 text-sm">
              <span className="font-bold">
                {d.label}
                {d.current && <span className="ml-2 text-[0.7rem] text-[var(--a1)]">this one</span>}
              </span>
              {!d.current && (
                <button className="btn btn-sm btn-ghost" onClick={() => authPut({ revoke_device: d.id })}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            className="btn btn-sm"
            onClick={async () => {
              await fetch("/api/auth", { method: "DELETE" });
              location.href = "/unlock";
            }}
          >
            Lock now
          </button>
          <button
            className="btn btn-sm"
            onClick={async () => {
              await fetch("/api/auth?forget=1", { method: "DELETE" });
              location.href = "/login";
            }}
          >
            Sign out here
          </button>
        </div>
      </Card>

      <Sheet open={pattern} onClose={() => setPattern(false)} title="New pattern">
        <NewPattern onDone={() => setPattern(false)} />
      </Sheet>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rise panel space-y-3 p-4">
      <div className="eyebrow">{title}</div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-[0.72rem] font-bold text-[var(--color-mut)]">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

function Copyable({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="sunk flex w-full items-center justify-between gap-2 p-3 text-left"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setOk(true);
        setTimeout(() => setOk(false), 1200);
      }}
    >
      <code className="min-w-0 truncate text-[0.78rem]">{text}</code>
      {ok ? <IconCheck size={16} /> : <IconCopy size={16} />}
    </button>
  );
}

function NewPattern({ onDone }: { onDone: () => void }) {
  const [first, setFirst] = useState<number[] | null>(null);
  const [st, setSt] = useState<PadState>("idle");
  async function drawn(seq: number[]) {
    if (seq.length < 4) {
      setSt("bad");
      setTimeout(() => setSt("idle"), 600);
      return;
    }
    if (!first) {
      setFirst(seq);
      setSt("idle");
      return;
    }
    if (first.join() !== seq.join()) {
      setSt("bad");
      setFirst(null);
      setTimeout(() => setSt("idle"), 700);
      return;
    }
    await fetch("/api/auth/pattern", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pattern: seq }) });
    setSt("good");
    setTimeout(onDone, 400);
  }
  return (
    <div className="flex flex-col items-center gap-3 pb-2">
      <p className="text-sm font-bold">{first ? "Once more" : "Draw a new pattern"}</p>
      <PatternPad onDone={drawn} state={st} size={260} />
    </div>
  );
}
