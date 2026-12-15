"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BoardEngine, type UIState } from "./engine";
import { exportBoard } from "./export";
import { sanitize } from "./draw";
import type { Store } from "./store";
import { COLORS, type Tool } from "./types";
import { Icon } from "./icons";

const TOOLS: [Tool, string, string][] = [
  ["select", "V", "Select"],
  ["hand", "H", "Hand"],
  ["sticky", "N", "Sticky note"],
  ["text", "T", "Text"],
  ["rect", "R", "Rectangle"],
  ["ellipse", "O", "Ellipse"],
  ["line", "C", "Connector"],
  ["pen", "P", "Pen"],
  ["frame", "F", "Frame"],
];

type Props = {
  store: Store;
  readonly?: boolean;
  name: string;
  onRename?: (name: string) => void;
  /** Left side of the top bar, after the board name (e.g. back link). */
  left?: ReactNode;
  /** Right side of the top bar (e.g. avatars, Share). */
  right?: ReactNode;
  onEngine?: (e: BoardEngine) => void;
  initialFit?: boolean;
};

export function BoardCanvas({ store, readonly = false, name, onRename, left, right, onEngine, initialFit = true }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const edRef = useRef<HTMLTextAreaElement>(null);
  const ctxRef = useRef<HTMLDivElement>(null);
  const [eng, setEng] = useState<BoardEngine | null>(null);
  const [ui, setUi] = useState<UIState | null>(null);
  const [modal, setModal] = useState<null | "help" | "file">(null);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [title, setTitle] = useState(name);
  useEffect(() => setTitle(name), [name]);

  useEffect(() => {
    const e = new BoardEngine(wrapRef.current!, canvasRef.current!, edRef.current!, store, readonly);
    e.onUI = setUi;
    e.mount();
    if (initialFit) requestAnimationFrame(() => e.fit());
    setEng(e);
    onEngine?.(e);
    return () => e.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  useEffect(() => eng?.setReadonly(readonly), [eng, readonly]);
  useEffect(() => {
    if (eng) eng.keysEnabled = !modal;
  }, [eng, modal]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  // context toolbar placement
  const [ctxPos, setCtxPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    const r = ui?.selRect,
      el = ctxRef.current;
    if (!r || !el) return setCtxPos(null);
    const W = window.innerWidth,
      H = window.innerHeight;
    const cw = el.offsetWidth,
      ch = el.offsetHeight;
    let top = r.y - ch - 14;
    if (top < 70) top = r.y + r.h + 14;
    setCtxPos({ left: Math.max(12, Math.min(W - cw - 12, r.x + r.w / 2 - cw / 2)), top: Math.max(70, Math.min(H - ch - 70, top)) });
  }, [ui]);

  const doExport = async (f: "png" | "jpg" | "pdf" | "json", selection: boolean) => {
    if (!eng) return;
    setMenu(false);
    const items = selection ? eng.selected() : store.list();
    if (!items.length) return setToast("Nothing to export yet.");
    try {
      await exportBoard(f, items, (id) => store.get(id), title);
    } catch (err) {
      setToast((err as Error).message);
    }
  };

  const showCtx = ui && ui.selCount > 0 && !ui.editing && !ui.busy;

  return (
    <div className="board-root">
      <div ref={wrapRef} className="board">
        <canvas ref={canvasRef} className="board-canvas" />
        <textarea ref={edRef} className="board-ed" spellCheck={false} aria-label="Edit text" />
      </div>

      <header className="topbar">
        <div className="bar panel">
          {left}
          <input
            className="name"
            value={title}
            readOnly={readonly || !onRename}
            aria-label="Board name"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title !== name && onRename?.(title)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          {readonly && <span className="badge">View only</span>}
        </div>
        {!readonly && (
          <div className="bar panel">
            <button className="ib" onClick={() => eng?.undo()} disabled={!ui?.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
              <Icon name="undo" />
            </button>
            <button className="ib" onClick={() => eng?.redo()} disabled={!ui?.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
              <Icon name="redo" />
            </button>
          </div>
        )}
        <div className="sp" />
        <div className="bar panel">
          {right}
          <div className="menu-wrap">
            <button className="tb" onClick={() => setMenu(!menu)} aria-expanded={menu}>
              Export
            </button>
            {menu && (
              <div className="menu panel" role="menu" onMouseLeave={() => setMenu(false)}>
                <p className="menu-h">Whole board</p>
                <button onClick={() => doExport("png", false)}>PNG image</button>
                <button onClick={() => doExport("jpg", false)}>JPG image</button>
                <button onClick={() => doExport("pdf", false)}>PDF document</button>
                <button onClick={() => doExport("json", false)}>Board file (.json)</button>
                {!!ui?.selCount && (
                  <>
                    <p className="menu-h">Selection only</p>
                    <button onClick={() => doExport("png", true)}>PNG image</button>
                    <button onClick={() => doExport("jpg", true)}>JPG image</button>
                    <button onClick={() => doExport("pdf", true)}>PDF document</button>
                  </>
                )}
                {!readonly && (
                  <>
                    <p className="menu-h">Import</p>
                    <button
                      onClick={() => {
                        setMenu(false);
                        setModal("file");
                      }}
                    >
                      Open board file…
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          <button className="ib" onClick={() => setModal("help")} title="Shortcuts" aria-label="Keyboard shortcuts">
            <Icon name="help" />
          </button>
        </div>
      </header>

      {!readonly && (
        <nav className="tools panel" aria-label="Tools">
          {TOOLS.map(([t, k, label]) => (
            <button key={t} className="tool" aria-pressed={ui?.tool === t} title={`${label} (${k})`} aria-label={label} onClick={() => eng?.setTool(t)}>
              <Icon name={t} />
              <span className="k">{k}</span>
            </button>
          ))}
        </nav>
      )}

      <div className="zoom panel">
        <button className="ib" onClick={() => eng?.zoomCenter(1 / 1.2)} aria-label="Zoom out" title="Zoom out (−)">
          <Icon name="minus" />
        </button>
        <button className="zl" onClick={() => eng?.zoomTo(1)} title="Reset to 100%">
          {Math.round((ui?.zoom ?? 1) * 100)}%
        </button>
        <button className="ib" onClick={() => eng?.zoomCenter(1.2)} aria-label="Zoom in" title="Zoom in (+)">
          <Icon name="plus" />
        </button>
        <button className="tb" onClick={() => eng?.fit()} title="Fit board (Shift+1)">
          Fit
        </button>
      </div>

      {!readonly && (
        <div
          ref={ctxRef}
          className="ctx panel"
          style={{ visibility: showCtx && ctxPos ? "visible" : "hidden", left: ctxPos?.left ?? -9999, top: ctxPos?.top ?? -9999 }}
        >
          {COLORS.map((c) => (
            <button
              key={c}
              className="sw"
              aria-label={`Colour ${c}`}
              aria-pressed={ui?.selColor === c}
              style={{ background: c === "ink" ? "var(--ink)" : c }}
              onClick={() => eng?.setColor(c)}
            />
          ))}
          <span className="sep" />
          {ui?.hasText && (
            <>
              <button className="tb" onClick={() => eng?.fontSize(false)} title="Smaller text">
                A−
              </button>
              <button className="tb" onClick={() => eng?.fontSize(true)} title="Larger text">
                A+
              </button>
              <span className="sep" />
            </>
          )}
          <button className="tb" onClick={() => eng?.toFront()}>
            Front
          </button>
          <button className="tb" onClick={() => eng?.toBack()}>
            Back
          </button>
          <button className="tb" onClick={() => eng?.duplicate()}>
            Duplicate
          </button>
          <button className="tb" onClick={() => eng?.del()}>
            Delete
          </button>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}

      {modal === "help" && <HelpModal onClose={() => setModal(null)} />}
      {modal === "file" && (
        <FileModal
          onClose={() => setModal(null)}
          onLoad={(text) => {
            const d = JSON.parse(text);
            const items = sanitize(Array.isArray(d) ? d : d.items);
            eng?.replaceAll(items);
            setModal(null);
            setToast(`Loaded ${items.length} items. Ctrl+Z undoes it.`);
          }}
        />
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box panel" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

function HelpModal({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ["V  H", "Select, hand (or hold Space and drag)"],
    ["N  T", "Sticky note, text. Double-click empty canvas for a quick sticky"],
    ["R  O  F", "Rectangle, ellipse, frame. Click to place or drag to size"],
    ["C  P", "Connector (drag from one item to another), pen"],
    ["Enter / double-click", "Edit text. Esc or click away to finish"],
    ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo your own changes"],
    ["Ctrl+D  C  V  A", "Duplicate, copy, paste, select all"],
    ["Delete, arrows", "Delete, nudge (Shift for 10×)"],
    ["Wheel / pinch", "Mouse wheel zooms, trackpad scroll pans. Shift+1 fits the board"],
    ["Frames", "Drag a frame by its title; everything inside moves with it"],
  ];
  return (
    <Modal title="Shortcuts" onClose={onClose}>
      <dl className="keys">
        {rows.map(([k, d]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd>{d}</dd>
          </div>
        ))}
      </dl>
      <div className="row">
        <span className="sp" />
        <button className="btn pri" onClick={onClose}>
          Got it
        </button>
      </div>
    </Modal>
  );
}

function FileModal({ onClose, onLoad }: { onClose: () => void; onLoad: (t: string) => void }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const load = (t: string) => {
    try {
      onLoad(t);
    } catch (e) {
      setMsg("That isn't a Tackboard file: " + (e as Error).message);
    }
  };
  return (
    <Modal title="Open board file" onClose={onClose}>
      <p className="muted">Pick a .json file exported from Tackboard, or paste its contents. This replaces what's on the board; Ctrl+Z brings it back.</p>
      <textarea className="json" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="Board JSON" placeholder='{"items":[…]}' />
      <div className="row">
        <label className="btn">
          Choose file
          <input
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) load(await f.text());
            }}
          />
        </label>
        <span className="sp" />
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn pri" onClick={() => load(text)} disabled={!text.trim()}>
          Load
        </button>
      </div>
      {msg && <p className="err">{msg}</p>}
    </Modal>
  );
}
