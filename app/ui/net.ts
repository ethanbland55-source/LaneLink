"use client";

/**
 * One place that knows what a failed request means.
 *
 * Three things go wrong on a phone. The twelve-hour session runs out with the
 * page still open, and everything comes back 401. The connection blips. And iOS
 * freezes the app mid-request, after which that request may never answer at all.
 * So: a 401 goes to the lock screen, and anything safe to repeat has a time
 * limit and is tried again. Nothing here ever waits forever.
 *
 * Installed when this module loads, so it is in place before any screen fetches.
 */

const WAITS = [400, 1200];
const LIMIT_MS = 8_000;
const SAVE_LIMIT_MS = 30_000;

/** Repeatable requests in flight, so coming back to the app can restart them at once. */
const flying = new Set<AbortController>();
let leftAt = 0;

function toUnlock() {
  if (Date.now() - leftAt < 3000 || location.pathname === "/unlock") return;
  leftAt = Date.now();
  location.replace(`/unlock?next=${encodeURIComponent(location.pathname)}`);
}

if (typeof window !== "undefined" && !(window as any).__laneNet) {
  (window as any).__laneNet = true;
  const raw = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, location.href);
    const at = url.pathname;
    if (url.origin !== location.origin || !at.startsWith("/api/") || at.startsWith("/api/auth")) return raw(input, init);
    // Reading Fitdays can take as long as Fitdays takes.
    const slow = at.startsWith("/api/fitdays");

    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    // Setting the day to the same thing twice is harmless; adding a swim twice isn't.
    const again = method === "GET" || (method === "PUT" && at === "/api/today");
    for (let i = 0; ; i++) {
      const last = !again || i >= WAITS.length;
      const stop = new AbortController();
      const timer = slow ? undefined : setTimeout(() => stop.abort(), again ? LIMIT_MS : SAVE_LIMIT_MS);
      if (again) flying.add(stop);
      try {
        const r = await raw(input, { ...init, signal: stop.signal });
        if (r.status === 401) {
          toUnlock();
          // Leave the screen as it is while the page goes, but not for good.
          await new Promise((res) => setTimeout(res, 4000));
          return r;
        }
        if (r.status < 500 || last) {
          // Read it all inside the time limit: a reply can stall half way too.
          const body = r.status === 204 ? null : await r.arrayBuffer();
          return new Response(body, { status: r.status, headers: r.headers });
        }
      } catch (e) {
        if (last) throw e;
      } finally {
        clearTimeout(timer);
        flying.delete(stop);
      }
      await new Promise((res) => setTimeout(res, WAITS[i]));
    }
  };

  // Back from the background: whatever was in flight is probably dead, so start it again now.
  let hidden = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hidden = Date.now();
    else if (hidden && Date.now() - hidden > 3000) for (const c of [...flying]) c.abort();
  });
}

/** JSON from a GET, or a throw. */
export async function getJson<T = any>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** Send a change. Null when it did not save, whatever the reason. */
export async function send(url: string, method: string, body?: unknown): Promise<Response | null> {
  try {
    const r = await fetch(url, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    return r.ok ? r : null;
  } catch {
    return null;
  }
}
