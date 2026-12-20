"use client";

import { useEffect } from "react";

/** Pull new Fitdays readings when the app opens or comes back; pages reload their data if anything arrived. */
export function Sync() {
  useEffect(() => {
    let last = 0;
    const run = async () => {
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      const r = await fetch("/api/fitdays", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
      const j = r?.ok ? await r.json().catch(() => null) : null;
      if (j?.added > 0) window.dispatchEvent(new Event("lane:data"));
    };
    run();
    const vis = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", vis);
    return () => document.removeEventListener("visibilitychange", vis);
  }, []);
  return null;
}
