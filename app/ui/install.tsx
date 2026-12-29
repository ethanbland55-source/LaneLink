"use client";

import { useEffect, useState } from "react";

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
declare global {
  interface Window {
    laneInstall?: Prompt | null;
  }
}

/** Which phone this is, or null when it's a computer or already opened as an app. */
export function phoneToInstallOn(): "iphone" | "android" | null {
  if (typeof window === "undefined") return null;
  if (matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone) return null;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iphone";
  return /Android/.test(ua) ? "android" : null;
}

/** Android's own install box, when Chrome has offered it (caught early, in the layout). */
export function useInstall() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const look = () => setReady(!!window.laneInstall);
    look();
    window.addEventListener("lane-install", look);
    return () => window.removeEventListener("lane-install", look);
  }, []);
  async function install(): Promise<boolean> {
    const p = window.laneInstall;
    if (!p) return false;
    window.laneInstall = null; // it can only be asked once
    setReady(false);
    await p.prompt();
    return (await p.userChoice).outcome === "accepted";
  }
  return { ready, install };
}

const svg = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const Share = <svg {...svg}><path d="M12 3v12M8 6.5 12 3l4 3.5M7 10.5H5.5V21h13V10.5H17" /></svg>;
const Add = <svg {...svg}><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M12 8.5v7M8.5 12h7" /></svg>;
const Dots = <svg {...svg} strokeWidth={3.4}><path d="M12 5v.01M12 12v.01M12 19v.01" /></svg>;
const Globe = <svg {...svg}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18" /></svg>;
const Open = <img src="/icon-192.png" alt="" className="h-full w-full rounded-[inherit]" />;

/** The taps, lighting up in turn. */
export function InstallSteps({ phone }: { phone: "iphone" | "android" }) {
  const ua = navigator.userAgent;
  // Opened inside another app (Instagram, Facebook…), which can't add to the home screen.
  const inside = phone === "iphone" ? !/Safari\//.test(ua) || /Instagram|FBAN|FBAV/.test(ua) : /; wv\)|Instagram|FBAN|FBAV/.test(ua);
  const steps =
    phone === "iphone"
      ? [
          { icon: Share, text: <>Tap <b>Share</b></>, sub: "Can't see it? Tap ••• first" },
          { icon: Add, text: <>Tap <b>Add to Home Screen</b></>, sub: "Scroll down to find it" },
          { icon: Open, text: <>Open <b>Lane</b> from there</>, sub: "Sign in once more and carry on" },
        ]
      : [
          { icon: Dots, text: <>Tap your browser's <b>menu</b></>, sub: "" },
          { icon: Add, text: <>Tap <b>Add to Home screen</b></>, sub: "Or Install app" },
          { icon: Open, text: <>Open <b>Lane</b> from there</>, sub: "" },
        ];
  if (inside) steps.unshift({ icon: Globe, text: <>Open this page in <b>{phone === "iphone" ? "Safari" : "Chrome"}</b></>, sub: "" });
  return (
    <ol className="mt-4 space-y-2">
      {steps.map((s, i) => (
        <li key={i} className="install-step flex items-center gap-3 rounded-2xl border border-white/10 p-2.5" style={{ animationDelay: `${i * 1.6}s`, animationDuration: `${steps.length * 1.6}s` }}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: "rgba(255,255,255,.07)", color: "var(--a1)" }}>
            {s.icon}
          </span>
          <span className="min-w-0">
            <span className="block text-[0.95rem] text-[var(--color-mut)]">{s.text}</span>
            {s.sub && <span className="block text-[0.76rem] text-[var(--color-mut)]">{s.sub}</span>}
          </span>
        </li>
      ))}
      <style>{`
        .install-step b{font-weight:800;color:#fff}
        .install-step{animation:install-step 4.8s ease-in-out infinite}
        @keyframes install-step{0%,34%,100%{border-color:rgba(255,255,255,.1);box-shadow:none}8%,26%{border-color:var(--a1);box-shadow:0 0 24px -4px color-mix(in oklab,var(--a1) 65%,transparent)}}
        @media (prefers-reduced-motion:reduce){.install-step{animation:none}}
      `}</style>
    </ol>
  );
}
