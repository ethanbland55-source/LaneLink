"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A 3×3 pattern pad. Draw through dots; releasing hands back the sequence.
 *
 * Works with a finger, a mouse or a pen (pointer events, with touch-action off
 * so the page doesn't scroll under the finger). Passing straight over a dot you
 * haven't used yet picks it up, the way every phone pattern lock behaves, so a
 * straight line across the top row is 0-1-2 and not 0-2.
 */
export type PadState = "idle" | "drawing" | "good" | "bad";

const GRID = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const pos = (i: number) => ({ x: 50 + (i % 3) * 100, y: 50 + Math.floor(i / 3) * 100 });

export function PatternPad({
  onDone,
  state = "idle",
  size = 280,
  disabled,
}: {
  onDone: (seq: number[]) => void;
  state?: PadState;
  size?: number;
  disabled?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [seq, setSeq] = useState<number[]>([]);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const drawing = useRef(false);

  useEffect(() => {
    if (state === "idle") setSeq([]);
  }, [state]);

  const toLocal = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 300, y: ((e.clientY - r.top) / r.height) * 300 };
  };

  const hitDot = (p: { x: number; y: number }) => {
    for (const i of GRID) {
      const d = pos(i);
      if (Math.hypot(d.x - p.x, d.y - p.y) < 34) return i;
    }
    return null;
  };

  const add = useCallback((i: number) => {
    setSeq((s) => {
      if (s.includes(i)) return s;
      const next = [...s];
      const last = s[s.length - 1];
      if (last != null) {
        // A dot exactly between the last one and this one gets picked up too.
        const a = pos(last), b = pos(i);
        const mid = GRID.find((m) => {
          const c = pos(m);
          return c.x === (a.x + b.x) / 2 && c.y === (a.y + b.y) / 2;
        });
        if (mid != null && !next.includes(mid)) next.push(mid);
      }
      next.push(i);
      try {
        navigator.vibrate?.(8);
      } catch {}
      return next;
    });
  }, []);

  function down(e: React.PointerEvent) {
    if (disabled) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drawing.current = true;
    setSeq([]);
    const p = toLocal(e);
    setTip(p);
    const i = hitDot(p);
    if (i != null) add(i);
  }
  function move(e: React.PointerEvent) {
    if (!drawing.current) return;
    const p = toLocal(e);
    setTip(p);
    const i = hitDot(p);
    if (i != null) add(i);
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    setTip(null);
    setSeq((s) => {
      if (s.length) setTimeout(() => onDone(s), 0);
      return s;
    });
  }

  const colour = state === "bad" ? "#ff4d5e" : state === "good" ? "#3ddc84" : "url(#padline)";
  const points = seq.map(pos);

  return (
    <svg
      ref={svg}
      viewBox="0 0 300 300"
      width={size}
      height={size}
      className={`select-none ${state === "bad" ? "shake" : ""}`}
      style={{ touchAction: "none", maxWidth: "100%" }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      role="application"
      aria-label="Draw your unlock pattern"
    >
      <defs>
        <linearGradient id="padline" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff9a3c" />
          <stop offset="0.5" stopColor="#2ee6d6" />
          <stop offset="1" stopColor="#d9ff3a" />
        </linearGradient>
        <filter id="padglow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      {points.length > 0 && (
        <>
          <polyline
            points={[...points, ...(tip ? [tip] : [])].map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke={colour}
            strokeWidth="14"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.45"
            filter="url(#padglow)"
          />
          <polyline
            points={[...points, ...(tip ? [tip] : [])].map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke={colour}
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {GRID.map((i) => {
        const p = pos(i);
        const on = seq.includes(i);
        return (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r="30" fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.07)" />
            <circle
              cx={p.x}
              cy={p.y}
              r={on ? 11 : 6}
              fill={on ? (state === "bad" ? "#ff4d5e" : state === "good" ? "#3ddc84" : "#fff") : "rgba(255,255,255,0.45)"}
              style={{ transition: "r 0.15s ease" }}
            />
          </g>
        );
      })}
    </svg>
  );
}
