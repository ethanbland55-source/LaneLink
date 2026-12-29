"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PatternPad, type PadState } from "../ui/pattern-pad";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

/**
 * Sign in once per device. If the account has no pattern yet, set one straight
 * away — draw it twice — and from then on this device opens with the pattern.
 */
function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/";
  const [mode, setMode] = useState<"signin" | "signup">(params.get("invite") ? "signup" : "signin");
  const [invite, setInvite] = useState(params.get("invite") ?? "");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"creds" | "draw" | "confirm">("creds");
  const [first, setFirst] = useState<number[] | null>(null);
  const [pad, setPad] = useState<PadState>("idle");
  // Came here on purpose — an invite, or "use password". Don't send them back to the pattern.
  const meant = !!params.get("invite") || params.get("password") === "1";
  const [checking, setChecking] = useState(!meant);
  const [known, setKnown] = useState(false);

  // If iOS dropped the cookie but this page still has its backup of the device
  // key, put it back and go to the pattern instead of asking for the password.
  useEffect(() => {
    const key = localStorage.getItem("lane_device");
    if (meant) return setKnown(!!key && params.get("pattern") !== "none");
    if (!key) return setChecking(false);
    fetch("/api/auth/unlock", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ device: key }) })
      .then((r) => {
        if (r.ok) router.replace(`/unlock?next=${encodeURIComponent(next)}`);
        else {
          localStorage.removeItem("lane_device");
          setChecking(false);
        }
      })
      .catch(() => setChecking(false));
  }, [router, next, meant, params]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const r = await fetch("/api/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        mode === "signup"
          ? { action: "signup", user, password, display_name: name || user, invite, device: localStorage.getItem("lane_device") }
          : { user, password, device: localStorage.getItem("lane_device") }
      ),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(d.error || "That didn't work.");
    if (d.device) localStorage.setItem("lane_device", d.device);
    if (d.needsPattern) setStep("draw");
    else router.replace(next);
  }

  async function drawn(seq: number[]) {
    if (seq.length < 4) {
      setPad("bad");
      setErr("Join at least 4 dots.");
      setTimeout(() => setPad("idle"), 700);
      return;
    }
    if (step === "draw") {
      setFirst(seq);
      setErr("");
      setStep("confirm");
      setPad("idle");
      return;
    }
    if (first && first.join() === seq.join()) {
      const r = await fetch("/api/auth/pattern", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pattern: seq }),
      });
      if (r.ok) {
        setPad("good");
        setTimeout(() => router.replace(next), 400);
        return;
      }
    }
    setPad("bad");
    setErr("Didn't match — start again.");
    setTimeout(() => {
      setPad("idle");
      setFirst(null);
      setStep("draw");
    }, 800);
  }

  if (checking) return <main className="min-h-[100dvh]" />;

  return (
    <main className="grid min-h-[100dvh] place-items-center px-6 safe-t safe-b">
      <div className="w-full max-w-sm">
        <div className="text-center">
          <div className="rise eyebrow">{APP_TAGLINE}</div>
          <h1 className="rise rise-1 display mt-3 text-[3.4rem]">
            <span className="grad-text" style={{ backgroundImage: "linear-gradient(100deg,#ff9a3c,#2ee6d6 55%,#d9ff3a)" }}>
              {APP_NAME}
            </span>
          </h1>
        </div>

        {step === "creds" ? (
          <form onSubmit={submit} className="rise rise-2 panel mt-8 space-y-3 p-5">
            <p className="text-sm text-[var(--color-mut)]">
              {mode === "signin"
                ? "Sign in once on this device. After that you just draw your pattern."
                : "Make an account. You'll set an unlock pattern next."}
            </p>
            {mode === "signup" && (
              <input className="field num uppercase placeholder:normal-case" placeholder="Invite code" aria-label="Invite code" value={invite} onChange={(e) => setInvite(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            )}
            {mode === "signup" && (
              <input className="field" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            )}
            <input className="field" placeholder="Username" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" />
            <input
              className="field"
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
            />
            {err && <p className="text-sm font-semibold text-[var(--color-bad)]">{err}</p>}
            <button className="btn btn-hot w-full" disabled={busy || !user || !password || (mode === "signup" && !invite.trim())} style={{ ["--a1" as any]: "#ff9a3c", ["--a2" as any]: "#2ee6d6" }}>
              {busy ? "…" : mode === "signin" ? "Sign in" : "Create account"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm w-full" onClick={() => (setErr(""), setMode(mode === "signin" ? "signup" : "signin"))}>
              {mode === "signin" ? "Got an invite code? Make an account" : "Have an account? Sign in"}
            </button>
            {known && (
              <button type="button" className="btn btn-ghost btn-sm w-full" onClick={() => router.push(`/unlock?next=${encodeURIComponent(next)}`)}>
                Back to my pattern
              </button>
            )}
          </form>
        ) : (
          <div className="rise mt-8 flex flex-col items-center text-center">
            <p className="font-bold">{step === "draw" ? "Draw an unlock pattern" : "Draw it once more"}</p>
            <p className="mt-1 text-sm text-[var(--color-mut)]">At least 4 dots. This is how you'll get in from now on.</p>
            <div className="mt-6">
              <PatternPad onDone={drawn} state={pad} />
            </div>
            <p className="mt-3 h-5 text-sm font-semibold text-[var(--color-bad)]">{err}</p>
          </div>
        )}
      </div>
    </main>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
