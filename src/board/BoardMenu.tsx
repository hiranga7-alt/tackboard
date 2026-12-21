"use client";
import { LanguagePicker } from "@/i18n/LanguagePicker";

import { useEffect, useRef, useState } from "react";
import type { BoardEngine, UIState } from "./engine";
import { Icon } from "./icons";
import type { BoardMeta, BoardStatus } from "./types";
import { STATUS } from "./Panels";

export type Prefs = { wheel: "auto" | "zoom" | "pan"; snap: boolean; gridSnap: boolean; singleKeys: boolean; reduceMotion: boolean; precise: boolean; colorNames: boolean; aiBar: boolean; sidebar: boolean };
export const DEFAULT_PREFS: Prefs = { wheel: "auto", snap: true, gridSnap: false, singleKeys: true, reduceMotion: false, precise: false, colorNames: false, aiBar: true, sidebar: false };
const PREFS_KEY = "tackboard.prefs";
export function loadPrefs(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}
export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {}
}

const BACKGROUNDS: [string, string | undefined][] = [
  ["Default", undefined],
  ["White", "#ffffff"],
  ["Warm", "#faf6ee"],
  ["Cool", "#eef3fa"],
  ["Mint", "#eef8f3"],
  ["Slate", "#2b2f36"],
];

type Props = {
  eng: BoardEngine | null;
  ui: UIState | null;
  readonly: boolean;
  meta: BoardMeta;
  prefs: Prefs;
  setPrefs: (p: Prefs) => void;
  onExport: (f: "png" | "jpg" | "pdf" | "json") => void;
  onFind: () => void;
  onCommands: () => void;
  onPresent: () => void;
  onHelp: () => void;
  onNewBoard?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onDetails: () => void;
  onHistory?: () => void;
  onActivity?: () => void;
  onCatchUp: () => void;
  onChecker: () => void;
};

/** The ⋮ menu next to the board name: Board, Edit, View, Preferences, Accessibility. */
export function BoardMenu(p: Props) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) {
        setOpen(false);
        setSub(null);
        setConfirmDel(false);
      }
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (setOpen(false), setSub(null));
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const done = (fn: () => void) => () => {
    fn();
    setOpen(false);
    setSub(null);
  };
  const pref = <K extends keyof Prefs>(k: K, v: Prefs[K]) => p.setPrefs({ ...p.prefs, [k]: v });
  const Toggle = ({ label, on, set, hint }: { label: string; on: boolean; set: (v: boolean) => void; hint?: string }) => (
    <button className="m-item" role="menuitemcheckbox" aria-checked={on} onClick={() => set(!on)} title={hint}>
      <span>{label}</span>
      <span className={"switch" + (on ? " on" : "")} aria-hidden />
    </button>
  );
  const Sub = ({ id, label, icon }: { id: string; label: string; icon: string }) => (
    <button className="m-item" aria-expanded={sub === id} onClick={() => setSub(sub === id ? null : id)} onMouseEnter={() => setSub(id)}>
      <Icon name={icon} size={16} />
      <span>{label}</span>
      <Icon name="chevron" size={14} />
    </button>
  );
  const Item = ({ label, onClick, k, disabled, danger }: { label: string; onClick: () => void; k?: string; disabled?: boolean; danger?: boolean }) => (
    <button className={"m-item" + (danger ? " danger" : "")} onClick={onClick} disabled={disabled}>
      <span>{label}</span>
      {k && <kbd>{k}</kbd>}
    </button>
  );

  return (
    <div className="bm" ref={ref}>
      <button className="ib" aria-label="Board menu" title="Board menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="menu" />
      </button>
      {open && (
        <div className="m-pop panel" role="menu">
          <Sub id="board" label="Board" icon="frame" />
          <Sub id="edit" label="Edit" icon="pen" />
          <Sub id="view" label="View" icon="search" />
          <Sub id="prefs" label="Preferences" icon="formats" />
          <Sub id="a11y" label="Accessibility" icon="help" />
          <div className="m-sep" />
          <Item label="Keyboard shortcuts" k="?" onClick={done(p.onHelp)} />

          {sub && (
            <div className="m-pop sub panel" role="menu">
              {sub === "board" && (
                <>
                  {p.onNewBoard && <Item label="New board" onClick={done(p.onNewBoard)} />}
                  {p.onDuplicate && <Item label="Duplicate board" onClick={done(p.onDuplicate)} />}
                  <Item label="Catch up" onClick={done(p.onCatchUp)} />
                  {p.onHistory && <Item label="Version history" onClick={done(p.onHistory)} />}
                  {p.onActivity && <Item label="Activity" onClick={done(p.onActivity)} />}
                  <Item label="Details" onClick={done(p.onDetails)} />
                  {!p.readonly && (
                    <>
                      <p className="m-h">Status</p>
                      {([undefined, "progress", "review", "approved", "archived"] as (BoardStatus | undefined)[]).map((st) => (
                        <button key={st ?? "none"} className="m-item" role="menuitemradio" aria-checked={p.meta.status === st} onClick={() => p.eng?.setMeta({ status: st })}>
                          <span>
                            {st && <i className="dot" style={{ background: STATUS[st].color }} />}
                            {st ? STATUS[st].label : "No status"}
                          </span>
                          {p.meta.status === st && <span aria-hidden>✓</span>}
                        </button>
                      ))}
                    </>
                  )}
                  <p className="m-h">Export</p>
                  <Item label="PNG image" onClick={done(() => p.onExport("png"))} />
                  <Item label="JPG image" onClick={done(() => p.onExport("jpg"))} />
                  <Item label="PDF document" onClick={done(() => p.onExport("pdf"))} />
                  <Item label="Board file (.json)" onClick={done(() => p.onExport("json"))} />
                  {!p.readonly && (
                    <>
                      <p className="m-h">Background colour</p>
                      <div className="m-swatches">
                        {BACKGROUNDS.map(([label, c]) => (
                          <button
                            key={label}
                            className="cp-sw"
                            title={label}
                            aria-label={`Background ${label}`}
                            aria-pressed={(p.meta.bg || undefined) === c}
                            style={{ background: c ?? "var(--bg)" }}
                            onClick={() => p.eng?.setMeta({ bg: c })}
                          />
                        ))}
                      </div>
                    </>
                  )}
                  {p.onDelete && (
                    <>
                      <div className="m-sep" />
                      {confirmDel ? (
                        <Item label="Click again to delete this board" danger onClick={done(p.onDelete)} />
                      ) : (
                        <Item label="Delete board…" danger onClick={() => setConfirmDel(true)} />
                      )}
                    </>
                  )}
                </>
              )}
              {sub === "edit" && (
                <>
                  <Item label="Undo" k="Ctrl Z" disabled={!p.ui?.canUndo || p.readonly} onClick={done(() => p.eng?.undo())} />
                  <Item label="Redo" k="Ctrl ⇧ Z" disabled={!p.ui?.canRedo || p.readonly} onClick={done(() => p.eng?.redo())} />
                  <Item label="Select all" k="Ctrl A" onClick={done(() => p.eng?.selectAll())} />
                  <Item label="Find on board" k="Ctrl F" onClick={done(p.onFind)} />
                  <Item label="Commands" k="Ctrl K" onClick={done(p.onCommands)} />
                </>
              )}
              {sub === "view" && (
                <>
                  <p className="m-h">Grid</p>
                  {(["dots", "lines", "none"] as const).map((g) => (
                    <button key={g} className="m-item" role="menuitemradio" aria-checked={(p.meta.grid ?? "dots") === g} disabled={p.readonly} onClick={() => p.eng?.setMeta({ grid: g === "dots" ? undefined : g })}>
                      <span>{g === "dots" ? "Dots" : g === "lines" ? "Lines" : "No grid"}</span>
                      {(p.meta.grid ?? "dots") === g && <span aria-hidden>✓</span>}
                    </button>
                  ))}
                  <div className="m-sep" />
                  <Item label="Fit board" k="⇧ 1" onClick={done(() => p.eng?.fit())} />
                  <Item label="Zoom to selection" k="⇧ 2" disabled={!p.ui?.selCount} onClick={done(() => p.eng?.zoomToSelection())} />
                  <Item label="Zoom to 100%" onClick={done(() => p.eng?.zoomTo(1))} />
                  <Item label="Present frames" k="P" onClick={done(p.onPresent)} />
                  <div className="m-sep" />
                  <Toggle label="Boards sidebar" on={p.prefs.sidebar} set={(v) => pref("sidebar", v)} />
                  <Toggle label="AI prompt bar" on={p.prefs.aiBar} set={(v) => pref("aiBar", v)} />
                </>
              )}
              {sub === "prefs" && (
                <>
                  <p className="m-h">Mouse wheel</p>
                  {(
                    [
                      ["auto", "Detect mouse or trackpad"],
                      ["zoom", "Wheel zooms"],
                      ["pan", "Wheel scrolls (trackpad style)"],
                    ] as const
                  ).map(([v, label]) => (
                    <button key={v} className="m-item" role="menuitemradio" aria-checked={p.prefs.wheel === v} onClick={() => pref("wheel", v)}>
                      <span>{label}</span>
                      {p.prefs.wheel === v && <span aria-hidden>✓</span>}
                    </button>
                  ))}
                  <div className="m-sep" />
                  <Toggle label="Align objects (smart guides)" on={p.prefs.snap} set={(v) => pref("snap", v)} hint="Hold Alt while dragging to turn off for one move" />
                  <Toggle label="Snap to grid" on={p.prefs.gridSnap} set={(v) => pref("gridSnap", v)} />
                  <div className="m-sep" />
                  <div className="m-lang">
                    <LanguagePicker />
                  </div>
                </>
              )}
              {sub === "a11y" && (
                <>
                  <Toggle label="Single-character shortcuts" on={p.prefs.singleKeys} set={(v) => pref("singleKeys", v)} hint="V, N, T, S… pick tools. Turn off if they clash with a screen reader." />
                  <Toggle label="Reduce motion" on={p.prefs.reduceMotion} set={(v) => pref("reduceMotion", v)} />
                  <Toggle label="Precise selection" on={p.prefs.precise} set={(v) => pref("precise", v)} hint="Select shapes only by their actual outline, with a smaller hit area" />
                  <Toggle label="Differentiate without colour" on={p.prefs.colorNames} set={(v) => pref("colorNames", v)} hint="Show the colour's name on stickies and shapes" />
                  <Item label="Accessibility checker" onClick={done(p.onChecker)} />
                  <Item label="Laser pointer" k="G" onClick={done(() => p.eng?.setTool("laser"))} />
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
