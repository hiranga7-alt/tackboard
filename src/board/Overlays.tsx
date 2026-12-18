"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { BoardEngine } from "./engine";
import { Icon } from "./icons";
import type { Item } from "./types";

const label = (i: Item) => (i.type === "table" ? (i.rows ?? []).flat().filter(Boolean).join(" · ") : i.text || i.icon || i.type).replace(/\s+/g, " ").slice(0, 80);

/** Ctrl+F: find text on the board and jump between matches. */
export function FindBar({ eng, onClose }: { eng: BoardEngine; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const hits = useMemo(() => eng.find(q), [eng, q]);
  useEffect(() => {
    if (hits.length) eng.focusItem(hits[Math.min(i, hits.length - 1)].id);
  }, [hits, i, eng]);
  const go = (d: number) => hits.length && setI((i + d + hits.length) % hits.length);
  return (
    <div className="findbar panel" role="search">
      <Icon name="search" size={16} />
      <input
        autoFocus
        value={q}
        placeholder="Find on board"
        aria-label="Find on board"
        onChange={(e) => {
          setQ(e.target.value);
          setI(0);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") go(e.shiftKey ? -1 : 1);
          if (e.key === "Escape") onClose();
        }}
      />
      <span className="muted small" aria-live="polite">
        {q ? (hits.length ? `${Math.min(i, hits.length - 1) + 1} of ${hits.length}` : "No matches") : ""}
      </span>
      <button className="ib sm" onClick={() => go(-1)} disabled={!hits.length} aria-label="Previous match">
        ‹
      </button>
      <button className="ib sm" onClick={() => go(1)} disabled={!hits.length} aria-label="Next match">
        ›
      </button>
      <button className="ib sm" onClick={onClose} aria-label="Close find">
        ✕
      </button>
    </div>
  );
}

export type Command = { id: string; label: string; group: string; k?: string; run: () => void };

/** Ctrl+K: type to run any action. */
export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) => words.every((w) => `${c.label} ${c.group}`.toLowerCase().includes(w))).slice(0, 60);
  }, [q, commands]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const run = (c?: Command) => {
    if (!c) return;
    onClose();
    c.run();
  };
  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cmdk panel" role="dialog" aria-label="Commands">
        <input
          autoFocus
          value={q}
          placeholder="Type a command or search…"
          aria-label="Command"
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "ArrowDown") (e.preventDefault(), setSel(Math.min(sel + 1, list.length - 1)));
            if (e.key === "ArrowUp") (e.preventDefault(), setSel(Math.max(sel - 1, 0)));
            if (e.key === "Enter") run(list[sel]);
            if (e.key === "Escape") onClose();
          }}
        />
        <div className="cmdk-list" role="listbox" ref={listRef}>
          {list.map((c, k) => (
            <button key={c.id} role="option" aria-selected={k === sel} onMouseEnter={() => setSel(k)} onClick={() => run(c)}>
              <span>{c.label}</span>
              <small>{c.group}</small>
              {c.k && <kbd>{c.k}</kbd>}
            </button>
          ))}
          {!list.length && <p className="muted small" style={{ padding: 12 }}>No commands match.</p>}
        </div>
      </div>
    </div>
  );
}

/** Presentation mode: each frame becomes a slide. */
export function Presenter({ eng, onClose, jumpTo }: { eng: BoardEngine; onClose: () => void; jumpTo?: string | null }) {
  const frames = useMemo(() => eng.frames(), [eng]);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!jumpTo) return;
    const k = frames.findIndex((f) => f.id === jumpTo);
    if (k >= 0) setI(k);
  }, [jumpTo, frames]);
  useEffect(() => {
    const f = frames[i];
    if (f) {
      eng.clearSelection();
      eng.zoomToBox({ x: f.x, y: f.y - 32, w: f.w, h: f.h + 32 }, 24, 4);
    }
  }, [i, frames, eng]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) (e.preventDefault(), setI((x) => Math.min(x + 1, frames.length - 1)));
      if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) (e.preventDefault(), setI((x) => Math.max(x - 1, 0)));
      if (e.key === "Escape") onClose();
    };
    addEventListener("keydown", k, true);
    document.documentElement.requestFullscreen?.().catch(() => {});
    return () => {
      removeEventListener("keydown", k, true);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [frames.length, onClose]);
  if (!frames.length) return null;
  return (
    <div className="presenter panel" role="toolbar" aria-label="Presentation">
      <button className="ib" onClick={() => setI(Math.max(i - 1, 0))} disabled={i === 0} aria-label="Previous slide">
        ‹
      </button>
      <span className="pres-count">
        {i + 1} / {frames.length} · {frames[i].text || "Frame"}
      </span>
      <button className="ib" onClick={() => setI(Math.min(i + 1, frames.length - 1))} disabled={i === frames.length - 1} aria-label="Next slide">
        ›
      </button>
      <button className="tb" onClick={onClose}>
        Exit
      </button>
    </div>
  );
}
