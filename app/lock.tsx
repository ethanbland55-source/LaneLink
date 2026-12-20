"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * Lock when you come back after being away.
 *
 * A home-screen app on iOS is suspended rather than closed, so the client
 * watches for the app being hidden and, if it was gone longer than your lock
 * delay (30 minutes by default, set on the You page), drops the session on the
 * way back in. The device stays trusted, so the lock screen just asks for the
 * pattern — a second, not a password.
 */
export function Lock() {
  const path = usePathname();
  const hiddenAt = useRef<number | null>(null);
  const minutes = useRef<number>(30);

  useEffect(() => {
    fetch("/api/auth")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.lockMinutes === "number") minutes.current = d.lockMinutes;
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    async function lock() {
      try {
        await fetch("/api/auth", { method: "DELETE" });
      } catch {}
      window.location.replace(`/unlock?next=${encodeURIComponent(location.pathname)}`);
    }
    function check() {
      const since = hiddenAt.current;
      hiddenAt.current = null;
      if (since == null || minutes.current <= 0) return;
      if (Date.now() - since >= minutes.current * 60_000) lock();
    }
    const onVis = () => (document.visibilityState === "hidden" ? (hiddenAt.current = Date.now()) : check());
    const onHide = () => {
      if (hiddenAt.current == null) hiddenAt.current = Date.now();
    };
    const onShow = (e: PageTransitionEvent) => e.persisted && check();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
    };
  }, [path]);

  return null;
}
