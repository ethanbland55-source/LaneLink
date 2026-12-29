"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { IconCheck, IconChevron, IconClose } from "./icons";
import { InstallSteps, phoneToInstallOn, useInstall } from "./install";
import type { Today } from "@/lib/lane";

type Guide = NonNullable<Today["guide"]>;
type Stop = { at: string | null; title: string; text: string; c: [string, string]; /** The home-screen steps go in this one. */ install?: boolean };

const EMBER: [string, string] = ["#ff9a3c", "#ff5e62"], LANE: [string, string] = ["#2ee6d6", "#2f8bff"], VOLT: [string, string] = ["#d9ff3a", "#3dff8f"], ICE: [string, string] = ["#e9edf5", "#9aa6ff"];
const STOPS: Stop[] = [
  { at: null, title: "Quick look round", text: "Food, swimming and gym, all working together. This takes about 30 seconds.", c: ["#ff9a3c", "#2ee6d6"] },
  { at: '[data-tour="day"]', title: "Start here each day", text: "Pick what training you've got. Your food changes to match.", c: EMBER },
  { at: '[data-tour="numbers"]', title: "Today's target", text: "Calories, protein, carbs and fat, worked out for you and today's training.", c: EMBER },
  { at: '[data-tour="meals"]', title: "Your food goes in here", text: "Copy foods off the packet, then build meals. It works out how many grams to have.", c: EMBER },
  { at: '.dock a[href="/swim"]', title: "Swim", text: "Type in a set, or take a photo of the board.", c: LANE },
  { at: '.dock a[href="/gym"]', title: "Gym", text: "Set up your own plan. It says what's next, what to lift and when to rest.", c: VOLT },
  { at: '.corner a[href="/season"]', title: "Meets", text: "Add your meets and training eases off in time for them.", c: ICE },
  { at: '.corner a[href="/me"]', title: "You", text: "Your details and settings. You can watch this again from there.", c: ICE },
];

const INSTALL: Stop = { at: null, title: "Make it an app", text: "Put Lane on your home screen and it opens full screen, like any other app.", c: LANE, install: true };

const PAD = 8;
type Box = { x: number; y: number; w: number; h: number; r: number };

/** A light that moves round the real screen, one thing at a time. */
export function Tour({ onDone }: { onDone: () => void }) {
  // Only on a phone, and only until it's been done.
  const [phone] = useState(phoneToInstallOn);
  const [stops] = useState(() => (phone ? [INSTALL, ...STOPS] : STOPS));
  const { ready, install } = useInstall();
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardH, setCardH] = useState(220);
  const card = useRef<HTMLDivElement>(null);
  const stop = stops[i];
  const last = i === stops.length - 1;

  const measure = useCallback(() => {
    const el = stop.at ? document.querySelector<HTMLElement>(stop.at) : null;
    if (!el) return setBox(null);
    const r = el.getBoundingClientRect();
    const round = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 16;
    // Never let the light fill the screen: the card needs somewhere to go.
    const h = Math.min(r.height, window.innerHeight * 0.45);
    setBox({ x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: h + PAD * 2, r: Math.min(round + PAD, (h + PAD * 2) / 2) });
  }, [stop.at]);

  useEffect(() => {
    const el = stop.at ? document.querySelector<HTMLElement>(stop.at) : null;
    if (el && !el.closest(".dock, .corner")) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 110), behavior: "instant" });
    measure();
    card.current?.focus({ preventScroll: true });
    const again = setTimeout(measure, 350); // the page's own entrance animations
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      clearTimeout(again);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, [measure, stop.at]);

  useLayoutEffect(() => {
    if (card.current) setCardH(card.current.offsetHeight);
  }, [i, ready]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone();
      if (e.key === "ArrowRight") setI((x) => Math.min(stops.length - 1, x + 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onDone, stops.length]);

  if (typeof document === "undefined") return null;
  const vh = window.innerHeight;
  const top = !box ? (vh - cardH) / 2 : box.y + box.h + 18 + cardH < vh - 16 ? box.y + box.h + 18 : Math.max(16, box.y - cardH - 18);

  return createPortal(
    <div className="fixed inset-0 z-[70] touch-none" role="dialog" aria-modal="true" aria-label="Quick look round" style={{ ["--a1" as any]: stop.c[0], ["--a2" as any]: stop.c[1], ["--a-ink" as any]: "#0b0d10" }}>
      <div
        className="tour-light absolute"
        style={box ? { left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.r } : { left: "50%", top: "50%", width: 0, height: 0, borderRadius: 40, borderColor: "transparent" }}
      />
      <div ref={card} tabIndex={-1} className="tour-card outline-none absolute left-1/2 w-[min(350px,calc(100vw-32px))] -translate-x-1/2" style={{ top }}>
        <div className="glass overflow-hidden rounded-[26px] p-5" style={{ background: "rgba(16,19,25,.96)", borderColor: "color-mix(in oklab, var(--a1) 40%, transparent)", boxShadow: "0 30px 80px -20px color-mix(in oklab, var(--a1) 45%, transparent)" }}>
          <div className="flex gap-1" aria-hidden>
            {stops.map((_, k) => (
              <span key={k} className="h-1 flex-1 rounded-full transition-colors duration-500" style={{ background: k <= i ? "linear-gradient(90deg,var(--a1),var(--a2))" : "rgba(255,255,255,.1)" }} />
            ))}
          </div>
          <div key={i} className="rise mt-4" aria-live="polite">
            <div className="display grad-text text-[1.75rem] leading-tight">{stop.title}</div>
            <p className="mt-2 text-[0.95rem] text-[var(--color-mut)]">{stop.text}</p>
            {stop.install && phone && !ready && <InstallSteps phone={phone} />}
          </div>
          <div className="mt-5 flex items-center gap-2">
            {!last && !(stop.install && ready) && (
              <button className="btn btn-ghost -ml-2" onClick={onDone}>
                Skip
              </button>
            )}
            <span className="flex-1" />
            {i > 0 && (
              <button className="btn btn-icon" aria-label="Back" onClick={() => setI(i - 1)}>
                <IconChevron dir="left" size={18} />
              </button>
            )}
            {stop.install && ready ? (
              <>
                <button className="btn" onClick={() => setI(i + 1)}>
                  Not now
                </button>
                <button className="btn btn-hot min-w-[7rem]" onClick={async () => (await install()) && setI((x) => x + 1)}>
                  Install
                </button>
              </>
            ) : (
              <button className="btn btn-hot min-w-[7rem]" onClick={() => (last ? onDone() : setI(i + 1))}>
                {stop.install ? "Next" : stop === STOPS[0] ? "Show me" : last ? "Let's go" : "Next"}
              </button>
            )}
          </div>
        </div>
      </div>
      <style>{`
        .tour-light{border:2px solid var(--a1);box-shadow:0 0 0 200vmax rgba(4,6,9,.84),0 0 46px 4px color-mix(in oklab,var(--a1) 60%,transparent);transition:left .5s cubic-bezier(.3,1.1,.4,1),top .5s cubic-bezier(.3,1.1,.4,1),width .5s cubic-bezier(.3,1.1,.4,1),height .5s cubic-bezier(.3,1.1,.4,1),border-radius .5s}
        .tour-card{transition:top .5s cubic-bezier(.3,1.1,.4,1)}
        @media (prefers-reduced-motion:reduce){.tour-light,.tour-card{transition:none}}
      `}</style>
    </div>,
    document.body
  );
}

/** What's left to set up. Ticks itself off, and goes once everything is done. */
export function GetStarted({ g, onHide, onNoGym }: { g: Guide; onHide: () => void; onNoGym: () => void }) {
  const jobs = [
    { done: true, label: "About you", sub: "", href: "/me" },
    { done: g.foods > 0, label: "Add your foods", sub: "Off the packet, per 100 g", href: "/meals?new=food" },
    { done: g.mains === 3, label: "Breakfast, lunch and dinner", sub: `${g.mains} of 3 made`, href: g.foods ? "/meals?new=meal" : "/meals?new=food" },
    { done: g.gym || g.noGym, label: "Your gym plan", sub: "Sessions, sets and weights", href: "/gym/plan", skip: true },
  ];
  const n = jobs.filter((j) => j.done).length;
  if (n === jobs.length) return null;
  const next = jobs.findIndex((j) => !j.done);
  const R = 19, C = 2 * Math.PI * R;
  return (
    <section className="rise rise-1 panel-hot p-4" aria-label="Getting started">
      <div className="flex items-center gap-3">
        <span className="relative grid h-12 w-12 shrink-0 place-items-center">
          <svg viewBox="0 0 48 48" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle cx="24" cy="24" r={R} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="5" />
            <circle cx="24" cy="24" r={R} fill="none" stroke="var(--a1)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(n / jobs.length) * C} ${C}`} />
          </svg>
          <span className="num text-[0.75rem] font-extrabold">{n}/{jobs.length}</span>
        </span>
        <span className="min-w-0 flex-1 text-lg font-extrabold wide">Getting started</span>
        <button className="btn btn-icon btn-ghost -mr-2" aria-label="Hide getting started" onClick={onHide}>
          <IconClose size={18} />
        </button>
      </div>
      <div className="mt-2">
        {jobs.map((j, i) => (
          <div key={j.label} className="flex items-center gap-2">
            <Link href={j.href} className="press flex min-w-0 flex-1 items-center gap-3 py-2.5" aria-label={`${j.label}${j.done ? ", done" : ""}`}>
              <span
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2"
                style={j.done ? { background: "linear-gradient(120deg,var(--a1),var(--a2))", borderColor: "transparent", color: "var(--a-ink)" } : { borderColor: i === next ? "var(--a1)" : "rgba(255,255,255,.18)" }}
              >
                {j.done && <IconCheck size={15} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-extrabold ${j.done ? "text-[var(--color-dim)]" : ""}`}>{j.label}</span>
                {!j.done && <span className="block text-[0.75rem] text-[var(--color-mut)]">{j.sub}</span>}
              </span>
              {!j.done && !j.skip && <IconChevron size={16} className="text-[var(--color-mut)]" />}
            </Link>
            {!j.done && j.skip && (
              <button className="btn btn-sm btn-ghost shrink-0" onClick={onNoGym}>
                No gym
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
