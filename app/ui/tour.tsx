"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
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

/** A shorter look inside each part of the app, the first time it's opened. Stops whose thing isn't on the page are left out. */
const AREAS: Record<string, { key: string; stops: Stop[] }> = {
  "/swim": {
    key: "swim",
    stops: [
      { at: '[data-tour="swim-week"]', title: "Your week", text: "How far you swam each day. Tap a day to see its set, or to add one you missed.", c: LANE },
      { at: '[data-tour="swim-add"]', title: "Add a set", text: "Type it the way your coach writes it, or take a photo of the board. Check it over, then save.", c: LANE },
      { at: '.dock a[href="/"]', title: "Then go and eat", text: "Harder and longer sets need more fuel, so that day's food changes to match.", c: EMBER },
    ],
  },
  "/gym": {
    key: "gym",
    stops: [
      { at: '[data-tour="gym-next"]', title: "What's next", text: "Your next session, with the sets, reps and weights to use.", c: VOLT },
      { at: '[data-tour="gym-pick"]', title: "Fancy a different one?", text: "Tap any session to do that one instead.", c: VOLT },
      { at: '[data-tour="gym-start"]', title: "Start here", text: "Tick off each set as you do it and your rest is timed for you. Your weights are saved for next time.", c: VOLT },
      { at: '[data-tour="gym-edit"]', title: "Change your plan", text: "Exercises, weights, cycles and easing off before a meet are all in here.", c: VOLT },
    ],
  },
  "/gym/plan": {
    key: "plan",
    stops: [
      { at: '[data-tour="plan-new"]', title: "Pick a starting point", text: "Choose the closest one, then change anything you like. Or write your own from scratch.", c: VOLT },
      { at: '[data-tour="plan-sessions"]', title: "Your sessions", text: "Tap one to change its exercises and weights, or to set up a cycle.", c: VOLT },
      { at: '[data-tour="plan-taper"]', title: "Before a big meet", text: "Gym gets lighter, then stops, so you race fresh. Change when it starts, or switch it off.", c: VOLT },
    ],
  },
  "/season": {
    key: "season",
    stops: [
      { at: ".tour-season-tabs", title: "Meets and times", text: "Add your meets under Meets, and your PBs and targets under Times.", c: ICE },
      { at: '[data-tour="season-week"]', title: "Your calendar", text: "Each row is a week. The colours show when to train as normal, ease off and race.", c: ICE },
      { at: '[data-tour="season-week"]', title: "Change any week", text: "Tap one to put in your coach's sets, reps, weights and swimming. Yours replaces what was worked out.", c: ICE },
      { at: '[data-tour="season-blocks"]', title: "Your timetable", text: "Add which days you swim and lift. Your food and your next gym session then follow it.", c: ICE },
    ],
  },
  "/meals": {
    key: "meals",
    stops: [
      { at: ".tour-meal-tabs", title: "Foods, then meals", text: "Add the foods you eat first. Then put them together into meals.", c: EMBER },
      { at: '[data-tour="meal-add"]', title: "Add one here", text: "Copy a food's numbers off the packet, per 100 g. For a meal, say what time of day it's for.", c: EMBER },
      { at: null, title: "No sums needed", text: "Your plan works out how many grams of everything to have each day.", c: EMBER },
    ],
  },
  "/body": {
    key: "body",
    stops: [
      { at: '[data-tour="body-add"]', title: "Weigh in", text: "First thing in the morning is best. A few times a week is plenty.", c: EMBER },
      { at: '[data-tour="body-chart"]', title: "Only the trend counts", text: "One heavy day doesn't matter. Your food only changes when the trend does.", c: EMBER },
    ],
  },
};

const INSTALL: Stop = { at: null, title: "Make it an app", text: "Put Lane on your home screen and it opens full screen, like any other app.", c: LANE, install: true };

const PAD = 8;
type Box = { x: number; y: number; w: number; h: number; r: number };

/** A light that moves round the real screen, one thing at a time. */
export function Tour({ onDone, area }: { onDone: () => void; /** One part of the app, instead of the whole look round. */ area?: Stop[] }) {
  // Only on a phone, and only until it's been done.
  const [phone] = useState(phoneToInstallOn);
  const [stops] = useState(() => area ?? (phone ? [INSTALL, ...STOPS] : STOPS));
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
  // Under the light if there's room, else over it; else shorten the light until there's room under it.
  const under = box ? vh - 16 - cardH - 18 - box.y : 0;
  const over = !!box && box.y - cardH - 18 >= 16;
  const lit = box && box.h > under && !over ? { ...box, h: Math.max(60, under) } : box;
  const top = !lit ? (vh - cardH) / 2 : lit.h <= under || !over ? lit.y + lit.h + 18 : lit.y - cardH - 18;

  return createPortal(
    <div className="fixed inset-0 z-[70] touch-none" role="dialog" aria-modal="true" aria-label="Quick look round" style={{ ["--a1" as any]: stop.c[0], ["--a2" as any]: stop.c[1], ["--a-ink" as any]: "#0b0d10" }}>
      <div
        className="tour-light absolute"
        style={lit ? { left: lit.x, top: lit.y, width: lit.w, height: lit.h, borderRadius: lit.r } : { left: "50%", top: "50%", width: 0, height: 0, borderRadius: 40, borderColor: "transparent" }}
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
                {stop.install ? "Next" : stop === STOPS[0] ? "Show me" : last ? (area ? "Got it" : "Let's go") : "Next"}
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

/** What this person has already been shown. Null for the owner, who gets none of it. */
let shown: Promise<Record<string, boolean> | null> | null = null;
/** Ask again: somebody else signed in, or they want it all shown again. */
export const forgetShown = () => void (shown = null);

/** Opens the short tour for the page you're on, once, when nothing else is going on. */
export function AreaTour() {
  const path = usePathname();
  const [now, setNow] = useState<{ path: string; stops: Stop[] } | null>(null);
  const area = AREAS[path];

  useEffect(() => {
    setNow(null);
    if (!area) return;
    let gone = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    shown ??= fetch("/api/me").then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => (j.owner ? null : { ...j.profile.guide }));
    shown.then(
      (g) => {
        if (gone || !g || g[area.key]) return;
        // Wait for the page to load, and for anything open (a form, a workout) to be finished with.
        timer = setInterval(() => {
          if (document.querySelector('[role="dialog"]') || document.body.dataset.focus) return;
          const here = area.stops.filter((s) => !s.at || document.querySelector(s.at));
          if (!here.some((s) => s.at && !s.at.startsWith(".dock"))) return;
          clearInterval(timer);
          setNow({ path, stops: here });
        }, 400);
      },
      () => forgetShown()
    );
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [area, path]);

  const done = useCallback(() => {
    setNow(null);
    shown?.then((g) => g && (g[area.key] = true));
    fetch("/api/me", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ guide: { [area.key]: true } }) }).catch(() => {});
  }, [area]);

  return now?.path === path ? <Tour key={path} area={now.stops} onDone={done} /> : null;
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
