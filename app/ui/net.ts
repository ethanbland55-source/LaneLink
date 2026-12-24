"use client";

/**
 * One place that knows what a failed request means.
 *
 * The session is signed for twelve hours, but a page can stay open longer than
 * that. Every call then comes back 401, which used to surface as "Couldn't load
 * the day" — or as a save that quietly went nowhere. Now a 401 goes to the lock
 * screen, and a load that hits a blip is tried again before anyone sees it.
 *
 * Installed when this module loads, so it is in place before any screen fetches.
 */

const WAITS = [500, 1500];
let leaving = false;

if (typeof window !== "undefined" && !(window as any).__laneNet) {
  (window as any).__laneNet = true;
  const raw = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/") || url.pathname.startsWith("/api/auth")) return raw(input, init);

    const read = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase() === "GET";
    for (let i = 0; ; i++) {
      const last = !read || i >= WAITS.length;
      try {
        const r = await raw(input, init);
        if (r.status === 401) {
          if (!leaving) {
            leaving = true;
            location.replace(`/unlock?next=${encodeURIComponent(location.pathname)}`);
          }
          return new Promise<Response>(() => {}); // the page is on its way out: nothing should act on this
        }
        if (r.status < 500 || last) return r;
      } catch (e) {
        if (last) throw e;
      }
      await new Promise((res) => setTimeout(res, WAITS[i]));
    }
  };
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
