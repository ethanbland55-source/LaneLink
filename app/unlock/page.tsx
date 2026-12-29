"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PatternPad, type PadState } from "../ui/pattern-pad";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Late one" : h < 12 ? "Morning" : h < 18 ? "Afternoon" : "Evening";
}

function Unlock() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/";
  const [info, setInfo] = useState<{ device: boolean; name?: string; hasPattern?: boolean } | null>(null);
  const [state, setState] = useState<PadState>("idle");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch("/api/auth/unlock")
      .then((r) => r.json())
      .then((d) => {
        if (!d.device) router.replace(`/login?next=${encodeURIComponent(next)}`);
        else if (!d.hasPattern) router.replace(`/login?password=1&pattern=none&next=${encodeURIComponent(next)}`); // signed up, never drew one
        else setInfo(d);
      })
      .catch(() => setMsg("Can't reach the server."));
  }, [router, next]);

  async function done(seq: number[]) {
    if (seq.length < 4) {
      setState("bad");
      setMsg("Join at least 4 dots.");
      setTimeout(() => setState("idle"), 700);
      return;
    }
    const r = await fetch("/api/auth/unlock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pattern: seq }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok) {
      if (d.device) localStorage.setItem("lane_device", d.device);
      setState("good");
      setTimeout(() => router.replace(next), 260);
      return;
    }
    setState("bad");
    if (d.revoked) {
      localStorage.removeItem("lane_device");
      setMsg(d.error || "Sign in with your password.");
      setTimeout(() => router.replace(`/login?next=${encodeURIComponent(next)}`), 1400);
      return;
    }
    setMsg(d.left != null ? `${d.error} ${d.left} ${d.left === 1 ? "try" : "tries"} left.` : d.error || "Try again.");
    setTimeout(() => setState("idle"), 700);
  }

  return (
    <main className="relative grid min-h-[100dvh] place-items-center px-6 safe-t safe-b">
      <div className="flex w-full max-w-sm flex-col items-center text-center">
        <div className="rise eyebrow">{APP_TAGLINE}</div>
        <h1 className="rise rise-1 display mt-3 text-[3.4rem]">
          <span className="grad-text" style={{ backgroundImage: "linear-gradient(100deg,#ff9a3c,#2ee6d6 55%,#d9ff3a)" }}>
            {APP_NAME}
          </span>
        </h1>
        <p className="rise rise-2 mt-3 text-[var(--color-mut)]">
          {info?.name ? `${greeting()}, ${info.name}.` : "\u00a0"} Draw your pattern.
        </p>
        <div className="rise rise-3 mt-8">
          <PatternPad onDone={done} state={state} disabled={!info} />
        </div>
        <p className="mt-4 h-5 text-sm font-semibold" style={{ color: state === "bad" ? "#ff4d5e" : "var(--color-mut)" }} aria-live="polite">
          {msg}
        </p>
        <button className="btn btn-ghost btn-sm mt-6" onClick={() => router.push(`/login?password=1&next=${encodeURIComponent(next)}`)}>
          Use password instead
        </button>
      </div>
    </main>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Unlock />
    </Suspense>
  );
}
