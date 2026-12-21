"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { IconClose } from "./icons";

/**
 * Bottom sheet on a phone, centred card on a wide screen. Closes on the
 * backdrop, the ✕, Escape, or a downward drag of the handle.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; dy: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.dataset.sheet = "1";
    return () => {
      delete document.body.dataset.sheet;
      window.removeEventListener("keydown", k);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <button aria-label="Close" className="absolute inset-0 bg-black/60 backdrop-blur-[3px]" onClick={onClose} style={{ animation: "rise .25s both" }} />
      <div
        ref={panel}
        className={`glass relative max-h-[92dvh] w-full overflow-hidden rounded-t-[28px] sm:rounded-[28px] ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}
        style={{ animation: "sheet-in .38s cubic-bezier(.2,.9,.3,1) both", background: "rgba(16,19,25,.92)" }}
      >
        <div
          className="flex items-center gap-3 px-5 pb-2 pt-3"
          onPointerDown={(e) => (drag.current = { y: e.clientY, dy: 0 })}
          onPointerMove={(e) => {
            if (!drag.current || !panel.current) return;
            drag.current.dy = Math.max(0, e.clientY - drag.current.y);
            panel.current.style.transform = `translateY(${drag.current.dy}px)`;
          }}
          onPointerUp={() => {
            if (drag.current && drag.current.dy > 90) onClose();
            else if (panel.current) panel.current.style.transform = "";
            drag.current = null;
          }}
        >
          <div className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-white/20 sm:hidden" />
          <div className="mt-2 min-w-0 flex-1 text-lg font-extrabold wide">{title}</div>
          <button className="btn btn-icon btn-ghost mt-2 -mr-2" onClick={onClose} aria-label="Close">
            <IconClose size={20} />
          </button>
        </div>
        <div className="max-h-[calc(92dvh-64px)] overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-6 safe-b">{children}</div>
      </div>
      <style>{`@keyframes sheet-in{from{transform:translateY(40px);opacity:0}}`}</style>
    </div>,
    document.body
  );
}
