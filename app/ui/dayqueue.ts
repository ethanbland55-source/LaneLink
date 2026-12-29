"use client";

/**
 * Changes to a day, kept on the phone until the server has them.
 *
 * A tick or a time shows the moment you tap it, so it has to survive whatever
 * happens next: the app being closed, the phone losing signal, the session
 * running out. Each change is written down first and crossed off only once the
 * server has answered. Until then it is drawn over whatever the server sends.
 */

import type { Today } from "@/lib/lane";

export type Change = {
  kind?: string;
  sessions?: unknown[];
  choices?: Record<string, number | null>;
  times?: Record<string, string | null>;
  treat?: unknown;
  /** Another meal on top, by recipe; null takes it off. */
  extra?: number | null;
  eaten?: { key: string; on: boolean; at?: string | null };
};
type Entry = { day: string; body: Change };

export const QUEUE_KEY = "lane_day_queue";
let mem: Entry[] | null = null;

function all(): Entry[] {
  if (mem) return mem;
  try {
    const x = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    mem = Array.isArray(x) ? x : [];
  } catch {
    mem = [];
  }
  return mem;
}
function keep(list: Entry[]) {
  mem = list;
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  } catch {
    // No storage: it still sends, it just can't outlive the page.
  }
}

export const waiting = () => all().length;
export const add = (day: string, body: Change) => keep([...all(), { day, body }]);

/** The day with everything not yet confirmed drawn on top. */
export function overlay(t: Today): Today {
  for (const e of all()) if (e.day === t.day) t = apply(t, e.body);
  return t;
}

export function apply(t: Today, c: Change): Today {
  const times = { ...t.row.times } as Record<string, string>;
  const set = (key: string, v: string | null | undefined) => {
    if (v) times[key] = v;
    else delete times[key];
  };
  let slots = t.plan?.slots;
  if (c.times) for (const [k, v] of Object.entries(c.times)) set(k, v);
  if (c.eaten) {
    const { key, on, at } = c.eaten;
    if (on && at && !times[key]) set(key, at);
    if (!on && times[key] && times[key] === t.row.eaten[key]?.at) set(key, null);
    slots = slots?.map((s) => (s.key === key ? { ...s, eaten: on } : s));
  }
  slots = slots?.map((s) => (times[s.key] ? { ...s, at: times[s.key] } : (t.row.times as Record<string, string>)[s.key] ? { ...s, at: null } : s));
  return {
    ...t,
    row: { ...t.row, times, ...(c.sessions ? { sessions: c.sessions as Today["row"]["sessions"] } : {}) },
    plan: t.plan && slots ? { ...t.plan, slots } : t.plan,
  };
}

let running: Promise<boolean> | null = null;

/** Send what's waiting, oldest first. True when nothing is left. */
export function flush(onDay: (t: Today) => void): Promise<boolean> {
  running ??= (async () => {
    try {
      for (let e = all()[0]; e; e = all()[0]) {
        const r = await fetch("/api/today", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ day: e.day, ...e.body }) });
        if (r.status === 401 || r.status >= 500) return false;
        const day: Today | null = r.ok ? await r.json() : null; // a cut-off reply throws, and is sent again
        keep(all().slice(1));
        if (day) onDay(overlay(day));
      }
      return true;
    } catch {
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}
