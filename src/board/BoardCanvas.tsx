"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BoardEngine, type UIState } from "./engine";
import { exportBoard } from "./export";
import { sanitize } from "./draw";
import { prepareImage, type Uploader } from "./images";
import { importRtb } from "./importRtb";
import type { Store } from "./store";
import { Toolbar } from "./Toolbar";
import { SHAPES, type Item, type ShapeKind } from "./types";
import { ColorPicker } from "./ColorPicker";
import { AiPanel, Sparkle, type AiBridge } from "./AiPanel";
import { TemplateGallery } from "./TemplateGallery";

const QUICK = ["#ffe066", "#ff9ec4", "#9fd3ff", "#a8e6a1", "ink"];
import { Icon } from "./icons";

export type MiroImporter = (board: string, token: string) => Promise<{ name: string; items: Item[]; skipped: number }>;

type Props = {
  store: Store;
  readonly?: boolean;
  name: string;
  onRename?: (name: string) => void;
  /** Left side of the top bar, before the board name (e.g. back link). */
  left?: ReactNode;
  /** Right side of the top bar (e.g. avatars, Share). */
  right?: ReactNode;
  onEngine?: (e: BoardEngine) => void;
  uploader: Uploader;
  miroImport?: MiroImporter;
  me?: string;
  /** Connects the AI assistant to Claude / ChatGPT. */
  ai?: AiBridge;
};

type Modal = null | "help" | "file" | "miro" | "templates";

export function BoardCanvas({ store, readonly = false, name, onRename, left, right, onEngine, uploader, miroImport, me, ai }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const edRef = useRef<HTMLTextAreaElement>(null);
  const ctxRef = useRef<HTMLDivElement>(null);
  const imgInput = useRef<HTMLInputElement>(null);
  const rtbInput = useRef<HTMLInputElement>(null);
  const [eng, setEng] = useState<BoardEngine | null>(null);
  const [ui, setUi] = useState<UIState | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [title, setTitle] = useState(name);
  useEffect(() => setTitle(name), [name]);

  useEffect(() => {
    const e = new BoardEngine(wrapRef.current!, canvasRef.current!, edRef.current!, store, readonly);
    e.onUI = setUi;
    if (me) e.me = me;
    e.mount();
    requestAnimationFrame(() => e.fit());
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
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  /* ---------- images: upload button, drag & drop, paste ---------- */
  const addImages = async (files: File[], at?: { x: number; y: number }) => {
    if (!eng || readonly) return;
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    setBusy(imgs.length > 1 ? `Uploading ${imgs.length} images…` : "Uploading image…");
    try {
      for (const [i, f] of imgs.entries()) {
        const { blob, w, h } = await prepareImage(f);
        const src = await uploader(blob);
        eng.addImage(src, w, h, at ? { x: at.x + i * 30, y: at.y + i * 30 } : undefined);
      }
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => {
    if (!eng || readonly) return;
    const el = wrapRef.current!;
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      if (files.length === 1 && /\.rtb$/i.test(files[0].name)) return void runRtb(files[0]);
      if (files.length === 1 && /\.json$/i.test(files[0].name)) return void files[0].text().then(loadJson);
      const r = canvasRef.current!.getBoundingClientRect();
      addImages(files, { x: (e.clientX - r.left - eng.view.x) / eng.view.z, y: (e.clientY - r.top - eng.view.y) / eng.view.z });
    };
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input,textarea")) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        addImages(files);
      }
    };
    el.addEventListener("dragover", over);
    el.addEventListener("drop", drop);
    window.addEventListener("paste", paste);
    return () => {
      el.removeEventListener("dragover", over);
      el.removeEventListener("drop", drop);
      window.removeEventListener("paste", paste);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eng, readonly]);

  /* ---------- imports ---------- */
  const loadJson = (text: string) => {
    const d = JSON.parse(text);
    const items = sanitize(Array.isArray(d) ? d : d.items);
    eng?.replaceAll(items);
    setModal(null);
    setToast(`Loaded ${items.length} items. Ctrl+Z undoes it.`);
  };
  const runRtb = async (file: File) => {
    if (!eng) return;
    setMenu(false);
    setBusy("Reading Miro backup…");
    try {
      const r = await importRtb(file, uploader, (d, t) => setBusy(`Importing images ${d} of ${t}…`));
      eng.insertCentered(r.items);
      setToast(r.encrypted ? `Imported "${r.name}": ${r.images} images. Miro encrypts the rest of an .rtb backup, so the layout couldn't be read.` : `Imported ${r.images} images from "${r.name}".`);
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /* ---------- context toolbar ---------- */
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
    setCtxPos({ left: Math.max(70, Math.min(W - cw - 12, r.x + r.w / 2 - cw / 2)), top: Math.max(70, Math.min(H - ch - 70, top)) });
  }, [ui]);

  const doExport = async (f: "png" | "jpg" | "pdf" | "json", selection: boolean) => {
    if (!eng) return;
    setMenu(false);
    const items = selection ? eng.selected() : store.list();
    if (!items.length) return setToast("Nothing to export yet.");
    setBusy("Exporting…");
    try {
      await exportBoard(f, items, (id) => store.get(id), title);
    } catch (err) {
      setToast((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const showCtx = ui && ui.selCount > 0 && !ui.editing && !ui.busy && ui.tool === "select";
  const types = ui?.selTypes ?? [];
  const lineSel = types.includes("line");
  const strokeSel = types.includes("path") || lineSel;
  const ln = ui?.selLine;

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
        <div className="sp" />
        <div className="bar panel">
          {right}
          {ai && !readonly && (
            <button className={"tb ai-btn" + (aiOpen ? " on" : "")} onClick={() => setAiOpen(!aiOpen)} aria-pressed={aiOpen} title="AI assistant">
              <Sparkle /> AI
            </button>
          )}
          <div className="menu-wrap">
            <button className="tb" onClick={() => setMenu(!menu)} aria-expanded={menu}>
              Import / Export
            </button>
            {menu && (
              <div className="menu panel" role="menu" onMouseLeave={() => setMenu(false)}>
                <p className="menu-h">Export whole board</p>
                <button onClick={() => doExport("png", false)}>PNG image</button>
                <button onClick={() => doExport("jpg", false)}>JPG image</button>
                <button onClick={() => doExport("pdf", false)}>PDF document</button>
                <button onClick={() => doExport("json", false)}>Board file (.json)</button>
                {!!ui?.selCount && (
                  <>
                    <p className="menu-h">Export selection</p>
                    <button onClick={() => doExport("png", true)}>PNG image</button>
                    <button onClick={() => doExport("jpg", true)}>JPG image</button>
                    <button onClick={() => doExport("pdf", true)}>PDF document</button>
                  </>
                )}
                {!readonly && (
                  <>
                    <p className="menu-h">Import</p>
                    <button onClick={() => (setMenu(false), setModal("file"))}>Tackboard file (.json)…</button>
                    <button onClick={() => rtbInput.current?.click()}>Miro backup (.rtb)…</button>
                    {miroImport && <button onClick={() => (setMenu(false), setModal("miro"))}>From a Miro board link…</button>}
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

      {!readonly && <Toolbar eng={eng} ui={ui} onUpload={() => imgInput.current?.click()} onTemplates={() => setModal("templates")} />}
      {aiOpen && ai && !readonly && <AiPanel eng={eng} ui={ui} bridge={ai} onClose={() => setAiOpen(false)} />}
      <input ref={imgInput} type="file" accept="image/*" multiple hidden onChange={(e) => (addImages([...(e.target.files ?? [])]), (e.target.value = ""))} />
      <input ref={rtbInput} type="file" accept=".rtb" hidden onChange={(e) => (e.target.files?.[0] && runRtb(e.target.files[0]), (e.target.value = ""))} />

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
        <div ref={ctxRef} className="ctx panel" style={{ visibility: showCtx && ctxPos ? "visible" : "hidden", left: ctxPos?.left ?? -9999, top: ctxPos?.top ?? -9999 }}>
          <ColorPicker
            color={ui?.selColor ?? null}
            opacity={ui?.selOp ?? 1}
            allowNone={types.includes("shape") || types.includes("frame")}
            onColor={(c) => eng?.setColor(c)}
            onOpacity={(op) => eng?.setOpacity(op)}
            onOpacityStart={() => eng?.beginChange()}
            onOpacityEnd={() => eng?.endChange()}
          />
          {!types.every((t) => t === "image") &&
            QUICK.map((c) => (
              <button key={c} className="sw" aria-label={`Colour ${c}`} aria-pressed={ui?.selColor === c} style={{ background: c === "ink" ? "var(--ink)" : c }} onClick={() => eng?.setColor(c)} />
            ))}
          {types.includes("shape") && (
            <>
              <span className="sep" />
              <select className="mini" value={ui?.selShape ?? "rect"} aria-label="Shape" onChange={(e) => eng?.updateSelected((i) => (i.type === "shape" ? { shape: e.target.value as ShapeKind } : null))}>
                {SHAPES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </>
          )}
          {lineSel && ln && (
            <>
              <span className="sep" />
              {(["straight", "elbow", "curve"] as const).map((r) => (
                <button key={r} className="ib sm" aria-pressed={ln.route === r} title={`${r} line`} aria-label={`${r} line`} onClick={() => eng?.updateSelected((i) => (i.type === "line" ? { route: r } : null))}>
                  <Icon name={`route-${r}`} size={18} />
                </button>
              ))}
              <span className="sep" />
              {(["none", "end", "both"] as const).map((a) => (
                <button key={a} className="ib sm" aria-pressed={ln.arrows === a} title={`Arrowheads: ${a}`} aria-label={`Arrowheads: ${a}`} onClick={() => eng?.updateSelected((i) => (i.type === "line" ? { arrows: a } : null))}>
                  <Icon name={`arrows-${a}`} size={18} />
                </button>
              ))}
              <button className="ib sm" aria-pressed={ln.dash} title="Dashed" aria-label="Dashed" onClick={() => eng?.updateSelected((i) => (i.type === "line" ? { dash: !ln.dash } : null))}>
                <Icon name="dash" size={18} />
              </button>
            </>
          )}
          {strokeSel && ln && (
            <>
              <span className="sep" />
              <button className="tb" title="Thinner" onClick={() => eng?.updateSelected((i) => (i.type === "line" || i.type === "path" ? { sw: Math.max(1, (i.sw || ln.sw) - 1) } : null))}>
                −
              </button>
              <span className="mini-num">{Math.round(ln.sw)}px</span>
              <button className="tb" title="Thicker" onClick={() => eng?.updateSelected((i) => (i.type === "line" || i.type === "path" ? { sw: Math.min(40, (i.sw || ln.sw) + 1) } : null))}>
                +
              </button>
            </>
          )}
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

      {busy && <div className="toast">{busy}</div>}
      {!busy && toast && <div className="toast">{toast}</div>}

      {modal === "help" && <HelpModal onClose={() => setModal(null)} />}
      {modal === "templates" && (
        <TemplateGallery
          onClose={() => setModal(null)}
          onPick={(t) => {
            eng?.insertCentered(t.build());
            setModal(null);
            setToast(`Added "${t.name}". Ctrl+Z removes it.`);
          }}
        />
      )}
      {modal === "file" && <FileModal onClose={() => setModal(null)} onLoad={loadJson} />}
      {modal === "miro" && miroImport && (
        <MiroModal
          onClose={() => setModal(null)}
          run={async (b, t) => {
            const r = await miroImport(b, t);
            eng?.insertCentered(sanitize(r.items));
            setModal(null);
            setToast(`Imported ${r.items.length} items from "${r.name}"${r.skipped ? ` (${r.skipped} couldn't be converted)` : ""}. Ctrl+Z undoes it.`);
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
    ["N  T  S", "Sticky note, text, shape. Click to place or drag to size"],
    ["C", "Connection line: drag from one item to another"],
    ["P  I  E", "Pen, highlighter, eraser"],
    ["K  F  M", "Comment, frame, mind map"],
    ["Mind map", "Tab adds a child, Enter adds a sibling while typing"],
    ["Images", "Upload button, drag files onto the board, or paste"],
    ["Enter / double-click", "Edit text. Esc or click away to finish"],
    ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo your own changes"],
    ["Ctrl+D  C  V  A", "Duplicate, copy, paste, select all"],
    ["Delete, arrows", "Delete, nudge (Shift for 10×)"],
    ["Wheel / pinch", "Mouse wheel zooms, trackpad scroll pans. Shift+1 fits the board"],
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

function MiroModal({ onClose, run }: { onClose: () => void; run: (board: string, token: string) => Promise<void> }) {
  const [board, setBoard] = useState("");
  const [token, setToken] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Import from Miro" onClose={onClose}>
      <p className="muted">Brings in stickies, shapes, text, frames, connectors and images, in their original positions. They're added to this board.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMsg("");
          try {
            await run(board, token);
          } catch (err) {
            setMsg((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="lbl">
          Miro board link
          <input className="field" required value={board} onChange={(e) => setBoard(e.target.value)} placeholder="https://miro.com/app/board/uXjV…=/" />
        </label>
        <label className="lbl">
          Miro access token
          <input className="field mono" required type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="eyJtaXJv…" autoComplete="off" />
        </label>
        <details className="how">
          <summary>How do I get an access token?</summary>
          <ol>
            <li>
              In Miro, open your profile → <b>Settings</b> → <b>Your apps</b> → <b>Create new app</b> (any name).
            </li>
            <li>
              Under <b>Permissions</b>, tick <code>boards:read</code>.
            </li>
            <li>
              Click <b>Install app and get OAuth token</b>, pick the team that owns the board, and copy the token.
            </li>
          </ol>
          <p className="muted small">The token is used once for this import and isn't saved.</p>
        </details>
        <div className="row">
          <span className="sp" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" disabled={busy}>
            {busy ? "Importing…" : "Import"}
          </button>
        </div>
        {msg && <p className="err">{msg}</p>}
      </form>
    </Modal>
  );
}
