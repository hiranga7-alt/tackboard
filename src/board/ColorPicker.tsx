"use client";

import { useEffect, useRef, useState } from "react";
import { PALETTE } from "./types";

const RECENT_KEY = "tackboard.recentColors";
const swatchBg = (c: string) => (c === "ink" ? "var(--ink)" : c === "none" ? undefined : c);

function loadRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((c: unknown) => typeof c === "string").slice(0, 10);
  } catch {
    return [];
  }
}

type Props = {
  color: string | null;
  opacity: number;
  allowNone?: boolean;
  showOpacity?: boolean;
  onColor: (c: string) => void;
  onOpacity: (op: number) => void;
  onOpacityStart?: () => void;
  onOpacityEnd?: () => void;
};

/** A colour button that opens the full palette, a custom picker, recent colours and an opacity slider. */
export function ColorPicker({ color, opacity, allowNone, showOpacity = true, onColor, onOpacity, onOpacityStart, onOpacityEnd }: Props) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const sliding = useRef(false);

  useEffect(() => setRecent(loadRecent()), [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const pick = (c: string, remember = false) => {
    onColor(c);
    if (remember && /^#[0-9a-f]{6}$/i.test(c)) {
      const next = [c, ...loadRecent().filter((x) => x !== c)].slice(0, 10);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {}
      setRecent(next);
    }
  };
  const endSlide = () => {
    if (sliding.current) {
      sliding.current = false;
      onOpacityEnd?.();
    }
  };

  return (
    <div className="cp" ref={ref}>
      <button className="cp-btn" aria-label="Colour and opacity" aria-expanded={open} title="Colour and opacity" onClick={(e) => {
          setUp(e.currentTarget.getBoundingClientRect().bottom + 300 > window.innerHeight);
          setOpen(!open);
        }}>
        <span className={"sw" + (color === "none" ? " none" : "")} style={{ background: color ? swatchBg(color) : undefined, opacity: Math.max(opacity, 0.15) }} />
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open && (
        <div className={"cp-pop panel" + (up ? " up" : "")} role="dialog" aria-label="Colour">
          <div className="cp-grid">
            {PALETTE.map((c) => (
              <button key={c} className="cp-sw" aria-label={c === "ink" ? "Ink (adapts to dark mode)" : c} title={c === "ink" ? "Ink" : c} aria-pressed={color === c} style={{ background: swatchBg(c) }} onClick={() => pick(c)} />
            ))}
          </div>
          <div className="cp-row">
            <label className="cp-custom" title="Custom colour">
              <input type="color" value={color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#2f5bff"} onChange={(e) => pick(e.target.value, true)} aria-label="Custom colour" />
              <span>Custom…</span>
            </label>
            {allowNone && (
              <button className="cp-sw none" aria-label="No fill" title="No fill" aria-pressed={color === "none"} onClick={() => pick("none")} />
            )}
            {recent.map((c) => (
              <button key={c} className="cp-sw" aria-label={`Recent ${c}`} title={c} aria-pressed={color === c} style={{ background: c }} onClick={() => pick(c)} />
            ))}
          </div>
          {showOpacity && (
            <label className="cp-op">
              <span>Opacity</span>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={Math.round(opacity * 100)}
                onPointerDown={() => {
                  sliding.current = true;
                  onOpacityStart?.();
                }}
                onPointerUp={endSlide}
                onBlur={endSlide}
                onChange={(e) => onOpacity(+e.target.value / 100)}
                aria-label="Opacity"
              />
              <b>{Math.round(opacity * 100)}%</b>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
