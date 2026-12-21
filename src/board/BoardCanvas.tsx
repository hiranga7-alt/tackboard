"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BoardEngine, type UIState } from "./engine";
import { exportBoard, type ExportFormat } from "./export";
import { sanitize } from "./draw";
import { growTextBoxes } from "./text";
import { download } from "./export";
import { prepareImage, type Uploader } from "./images";
import { importRtb } from "./importRtb";
import type { Store } from "./store";
import { Toolbar } from "./Toolbar";
import { SHAPES, type Item, type ShapeKind } from "./types";
import { ColorPicker } from "./ColorPicker";
import { AiBar, AiPanel, Sparkle, type AiBridge } from "./AiPanel";
import { BoardsSidebar, EmbedModal, LivePreview, livePreviewUrl } from "./Extras";
import { TemplateGallery } from "./TemplateGallery";
import { loadIcons, ShapesPanel } from "./ShapesPanel";
import { BoardMenu, DEFAULT_PREFS, loadPrefs, savePrefs, type Prefs } from "./BoardMenu";
import { CommandPalette, FindBar, Presenter, type Command } from "./Overlays";
import { TEMPLATES, fillIcons, takeNew, showOnNew, takePendingPrompt, type Blueprint, type TemplateStore } from "./catalog";
import { TalktrackRecorder, VideoPlayer, type MediaUploader } from "./Talktrack";
import { A11yPanel, CatchUpPanel, DetailsModal, EngagePanel, EngageStrip, HistoryPanel, LinkPopover, STATUS, changesSince, rememberSeen, type FollowCtl, type HistoryBridge } from "./Panels";
import { FORMATS } from "./formats";

const QUICK = ["#ffe066", "#ff9ec4", "#9fd3ff", "#a8e6a1", "ink"];
import { Icon } from "./icons";
import { CommentsPanel, findMentions, type CommentHandler, type MentionHandler, type Person } from "./Comments";
import { ActivityPanel, DataPanel, LayersPanel, MoreMenu, ReactPopover, TextDiagramModal, applyInventory, inventoryCsv } from "./Panels2";

export type MiroReport = { imported: Record<string, number>; approximated: string[]; skipped: Record<string, number> };
export type MiroImporter = (board: string, token: string, raw?: boolean) => Promise<{ name: string; items: Item[]; skipped: number; report?: MiroReport; raw?: unknown }>;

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
  onNewBoard?: () => void;
  onDuplicateBoard?: () => void;
  onDeleteBoard?: () => void;
  /** Stable key for this board (catch-up memory) and this person (votes). */
  boardKey?: string;
  meId?: string;
  history?: HistoryBridge;
  /** Uploads Talktrack recordings (video). */
  mediaUploader?: MediaUploader;
  info?: { owner?: string; created?: string; updated?: string; location?: string };
  /** The person's own saved templates. */
  templates?: TemplateStore;
  /** Makes a space of boards from a blueprint. */
  onBlueprint?: (bp: Blueprint) => void;
  /** Lists other boards for the side panel. */
  boards?: BoardsNav;
  /** People who can be @mentioned in comments, and what to do when someone is. */
  people?: Person[];
  onMention?: MentionHandler;
  onComment?: CommentHandler;
  /** May add comments (and reactions) even though the board is read-only. */
  canComment?: boolean;
  /** Writes comments for people who may only comment. */
  commentWriter?: { set(items: Item[]): void; remove(ids: string[]): void };
  /** Board activity (web). */
  activity?: () => Promise<{ id: string; actor: string; kind: string; text: string; at: number }[]>;
  /** Following a presenter's view (live boards). */
  follow?: FollowCtl;
};
export type BoardsNav = { list(): Promise<{ id: string; name: string; starred?: boolean; space?: string | null }[]>; href(id: string): string; home: string };

type Modal = null | "help" | "file" | "miro" | "templates" | "report" | "engage" | "history" | "details" | "catchup" | "a11y" | "embed" | "code";

export function BoardCanvas({ store, readonly = false, name, onRename, left, right, onEngine, uploader, miroImport, me, ai, onNewBoard, onDuplicateBoard, onDeleteBoard, boardKey, meId, history, info, mediaUploader, templates, onBlueprint, boards, people = [], onMention, onComment, canComment, commentWriter, activity, follow }: Props) {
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
  const [report, setReport] = useState<{ name: string; count: number; report?: MiroReport; raw?: unknown } | null>(null);
  const [shapesOpen, setShapesOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [pop, setPop] = useState<null | "react" | "more">(null);
  const [side, setSide] = useState<null | "layers" | "data" | "comments" | "activity">(null);
  const [focusComment, setFocusComment] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const csvInput = useRef<HTMLInputElement>(null);
  // panels and the comment count refresh shortly after the board changes (not on every drag frame)
  useEffect(() => {
    if (!eng) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = eng.base.subscribe(() => {
      if (!t) t = setTimeout(() => ((t = null), setRev((r) => r + 1)), 200);
    });
    return () => {
      off();
      if (t) clearTimeout(t);
    };
  }, [eng]);
  const [recording, setRecording] = useState(false);
  const [playing, setPlaying] = useState<Item | null>(null);
  const [presentJump, setPresentJump] = useState<string | null>(null);
  const [catchUp, setCatchUp] = useState<ReturnType<typeof changesSince>>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [, bump] = useState(0);
  const setPrefs = (p: Prefs) => {
    setPrefsState(p);
    savePrefs(p);
  };
  useEffect(() => setPrefsState(loadPrefs()), []);
  const [aiPrompt, setAiPrompt] = useState<string | null>(null);
  // icons placed by older versions may carry a mis-drawn outline: refresh them from the library
  useEffect(() => {
    if (readonly || !store.list().some((i) => i.type === "icon" && i.icon)) return;
    loadIcons().then((lib) => {
      const fix = store.list().flatMap((i) => {
        const at = i.type === "icon" && i.icon ? lib.names[i.icon] : undefined;
        return at !== undefined && lib.paths[at] !== i.d ? [{ ...i, d: lib.paths[at] }] : [];
      });
      if (fix.length) store.set(fix);
    }, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);
  // a brand-new board opens the template gallery (or runs the prompt typed on the home page)
  useEffect(() => {
    if (!boardKey || readonly) return;
    const p = takePendingPrompt(boardKey);
    if (p && ai) {
      setAiPrompt(p);
      setAiOpen(true);
      return;
    }
    if (takeNew(boardKey) && showOnNew() && store.list().length === 0) setModal("templates");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!eng) return;
    eng.prefs = { wheel: prefs.wheel, snap: prefs.snap, gridSnap: prefs.gridSnap, singleKeys: prefs.singleKeys, precise: prefs.precise, colorNames: prefs.colorNames };
    eng.redraw();
    document.documentElement.classList.toggle("reduce-motion", prefs.reduceMotion);
  }, [eng, prefs]);
  // catch up: what changed since this person last had the board open
  useEffect(() => {
    if (!boardKey) return;
    const t = setTimeout(() => {
      const c = changesSince(boardKey, store.list());
      if (c && c.added.length + c.changed.length + c.removed > 0) setCatchUp(c);
    }, 600);
    const remember = () => rememberSeen(boardKey, store.list());
    addEventListener("pagehide", remember);
    return () => {
      clearTimeout(t);
      remember();
      removeEventListener("pagehide", remember);
    };
  }, [boardKey, store]);
  // links: frames inside the board, or web pages
  useEffect(() => {
    if (!eng) return;
    eng.onLink = (link) => {
      if (link.startsWith("#")) {
        const f = store.get(link.slice(1));
        if (!f) return setToast("That link points to a frame that no longer exists.");
        if (presenting) setPresentJump(f.id);
        else eng.zoomToBox({ x: f.x, y: f.y - 32, w: f.w, h: f.h + 32 }, 40, 2);
      } else window.open(link, "_blank", "noopener");
    };
    eng.linkMode = presenting;
    eng.onPlay = (it) => setPlaying(it);
  }, [eng, store, presenting]);
  // re-render when board settings (background, grid) change
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const [title, setTitle] = useState(name);
  useEffect(() => setTitle(name), [name]);

  useEffect(() => {
    const e = new BoardEngine(wrapRef.current!, canvasRef.current!, edRef.current!, store, readonly);
    e.onUI = setUi;
    if (me) e.me = me;
    e.meId = meId || me || "me";
    if (readonly && canComment) {
      e.commentOnly = true;
      if (commentWriter) e.vstore.writer = commentWriter;
    }
    e.onComment = (c) => {
      const who = findMentions(c.text ?? "", people);
      if (who.length) onMention?.(who, c.text ?? "", c.id);
      else onComment?.(c.text ?? "");
    };
    e.mount();
    requestAnimationFrame(() => e.fit());
    setEng(e);
    onEngine?.(e);
    return () => e.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  useEffect(() => eng?.setReadonly(readonly), [eng, readonly]);
  useEffect(() => {
    if (eng) eng.keysEnabled = !modal && !cmdOpen && !presenting;
  }, [eng, modal, cmdOpen, presenting]);
  // board-level shortcuts: find, commands, present
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const m = e.ctrlKey || e.metaKey;
      const typing = (e.target as HTMLElement).closest?.("input,textarea,select");
      if (m && e.key.toLowerCase() === "f") return e.preventDefault(), setFindOpen(true);
      if (m && e.key.toLowerCase() === "k") return e.preventDefault(), setCmdOpen((v) => !v);
      if (!m && !typing && !modal && e.key === "P" && e.shiftKey) startPresent();
      if (!m && !typing && !modal && e.key === "?") setModal("help");
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eng, modal, presenting, prefs]);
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
      if (e.dataTransfer?.types.includes("Files") || e.dataTransfer?.types.includes("application/x-tackboard")) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      const lib = e.dataTransfer?.getData("application/x-tackboard");
      if (lib) {
        e.preventDefault();
        const r = canvasRef.current!.getBoundingClientRect();
        const at = { x: (e.clientX - r.left - eng.view.x) / eng.view.z, y: (e.clientY - r.top - eng.view.y) / eng.view.z };
        try {
          const d = JSON.parse(lib);
          if (d.kind === "icon") eng.addIcon(d.name, d.d, at);
          if (d.kind === "shape") eng.addShape(d.shape, at);
        } catch {}
        return;
      }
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

  const doExport = async (f: ExportFormat, selection: boolean) => {
    if (!eng) return;
    setMenu(false);
    const view = eng.store;
    const items = selection ? eng.selected() : view.list();
    if (!items.length) return setToast("Nothing to export yet.");
    setBusy("Exporting…");
    try {
      await exportBoard(f, items, Object.assign((id: string) => view.get(id), { all: () => view.list() }), title);
    } catch (err) {
      setToast((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  function startPresent() {
    if (!eng) return;
    if (!eng.frames().length) return setToast("Add frames first: each frame becomes a slide (Formats → Slides).");
    setPresenting(true);
  }
  const insert = async (items: Item[], label: string) => {
    eng?.insertCentered(await fillIcons(items));
    setToast(`Added ${label}. Ctrl+Z removes it.`);
  };
  const commands: Command[] = !eng
    ? []
    : [
        ...(
          [
            ["select", "Select", "V"], ["hand", "Hand (pan)", "H"], ["sticky", "Sticky note", "N"], ["text", "Text", "T"], ["shape", "Shape", "S"], ["line", "Connection line", "C"],
            ["pen", "Pen", "P"], ["highlighter", "Highlighter", "I"], ["eraser", "Eraser", "E"], ["comment", "Comment", "K"], ["frame", "Frame", "F"], ["mind", "Mind map", "M"], ["laser", "Laser pointer", "G"],
          ] as const
        ).map(([t, l, k]) => ({ id: `tool-${t}`, label: l, group: "Tools", k, run: () => eng.setTool(t) })),
        ...FORMATS.flatMap((g) => (g.items ? g.items.map((f) => ({ id: `fmt-${f.id}`, label: f.name, group: `Insert · ${g.name}`, run: () => insert(f.build(), f.name) })) : g.build ? [{ id: `fmt-${g.id}`, label: g.name, group: "Insert", run: () => insert(g.build!(), g.name) }] : [])),
        ...TEMPLATES.map((t) => ({ id: `tpl-${t.id}`, label: t.name, group: `Template · ${t.category}`, run: () => void insert(t.build(), t.name) })),
        { id: "shapes", label: "Shapes and icons library", group: "Insert", run: () => setShapesOpen(true) },
        { id: "upload", label: "Upload image", group: "Insert", run: () => imgInput.current?.click() },
        { id: "templates", label: "Browse templates", group: "Insert", run: () => setModal("templates") },
        { id: "embed", label: "Embed a link or video", group: "Insert", run: () => setModal("embed") },
        { id: "code", label: "Diagram from Mermaid / PlantUML", group: "Insert", run: () => setModal("code") },
        { id: "tidy-tb", label: "Tidy up (auto-layout) top to bottom", group: "Arrange", run: () => setToast(eng?.autoLayout("TB") ? "Tidied up. Ctrl+Z undoes it." : "Select connected items (or nothing, for the whole board) first.") },
        { id: "tidy-lr", label: "Tidy up (auto-layout) left to right", group: "Arrange", run: () => setToast(eng?.autoLayout("LR") ? "Tidied up. Ctrl+Z undoes it." : "Select connected items (or nothing, for the whole board) first.") },
        { id: "layers", label: "Layers", group: "View", run: () => setSide("layers") },
        { id: "comments", label: "Comments", group: "View", run: () => setSide("comments") },
        { id: "private", label: store.getMeta().priv?.on ? "Reveal private items (end private mode)" : "Start private mode", group: "Engage", run: () => eng?.setPrivate(!store.getMeta().priv?.on) },
        { id: "lock", label: "Lock / unlock selection", group: "Arrange", run: () => eng?.setLock(!ui?.locked) },
        { id: "inv", label: "Export data / inventory (.csv)", group: "Board", run: () => eng && download(new Blob(["\uFEFF" + inventoryCsv(eng.base.list(), eng.layers())], { type: "text/csv" }), `${title || "board"} data.csv`) },
        { id: "aibar", label: `${prefs.aiBar ? "Hide" : "Show"} AI prompt bar`, group: "View", run: () => setPrefs({ ...prefs, aiBar: !prefs.aiBar }) },
        ...(boards ? [{ id: "sidebar", label: `${prefs.sidebar ? "Hide" : "Show"} boards sidebar`, group: "View", run: () => setPrefs({ ...prefs, sidebar: !prefs.sidebar }) }] : []),
        ...(ai ? [{ id: "ai", label: "AI assistant", group: "Create", run: () => setAiOpen(true) }] : []),
        { id: "find", label: "Find on board", group: "Edit", k: "Ctrl F", run: () => setFindOpen(true) },
        { id: "undo", label: "Undo", group: "Edit", k: "Ctrl Z", run: () => eng.undo() },
        { id: "redo", label: "Redo", group: "Edit", k: "Ctrl ⇧ Z", run: () => eng.redo() },
        { id: "selall", label: "Select all", group: "Edit", k: "Ctrl A", run: () => eng.selectAll() },
        { id: "fit", label: "Fit board", group: "View", k: "⇧ 1", run: () => eng.fit() },
        { id: "zoomsel", label: "Zoom to selection", group: "View", k: "⇧ 2", run: () => eng.zoomToSelection() },
        { id: "present", label: "Present frames", group: "View", k: "⇧ P", run: startPresent },
        { id: "grid-dots", label: "Grid: dots", group: "View", run: () => eng.setMeta({ grid: undefined }) },
        { id: "grid-lines", label: "Grid: lines", group: "View", run: () => eng.setMeta({ grid: "lines" }) },
        { id: "grid-none", label: "Grid: none", group: "View", run: () => eng.setMeta({ grid: "none" }) },
        { id: "snap", label: `${prefs.snap ? "Turn off" : "Turn on"} smart guides`, group: "Preferences", run: () => setPrefs({ ...prefs, snap: !prefs.snap }) },
        { id: "gridsnap", label: `${prefs.gridSnap ? "Turn off" : "Turn on"} snap to grid`, group: "Preferences", run: () => setPrefs({ ...prefs, gridSnap: !prefs.gridSnap }) },
        ...(["png", "jpg", "pdf", "svg", "vsdx", "frames-pdf", "frames-png", "json"] as const).map((f) => ({ id: `exp-${f}`, label: `Export as ${f === "json" ? "board file (.json)" : f === "vsdx" ? "Visio drawing (.vsdx)" : f === "frames-pdf" ? "PDF, one page per frame" : f === "frames-png" ? "PNG images, one per frame (.zip)" : f.toUpperCase()}`, group: "Board", run: () => doExport(f, false) })),
        ...(onNewBoard ? [{ id: "new", label: "New board", group: "Board", run: onNewBoard }] : []),
        ...(onDuplicateBoard ? [{ id: "dup", label: "Duplicate board", group: "Board", run: onDuplicateBoard }] : []),
        { id: "help", label: "Keyboard shortcuts", group: "Help", k: "?", run: () => setModal("help") },
        { id: "engage", label: "Timer and voting", group: "Engage", run: () => setModal("engage") },
        ...(mediaUploader && !readonly ? [{ id: "talktrack", label: "Record a Talktrack (screen + voice)", group: "Engage", run: () => setRecording(true) }] : []),
        { id: "details", label: "Board details", group: "Board", run: () => setModal("details") },
        ...(history ? [{ id: "history", label: "Version history", group: "Board", run: () => setModal("history") }] : []),
        { id: "a11y", label: "Accessibility checker", group: "Accessibility", run: () => setModal("a11y") },
      ];

  useEffect(() => setLinkOpen(false), [ui?.selCount]);
  const showCtx = ui && ui.selCount > 0 && !ui.editing && !ui.busy && ui.tool === "select";
  const types = ui?.selTypes ?? [];
  const lineSel = types.includes("line");
  const strokeSel = types.includes("path") || lineSel;
  const ln = ui?.selLine;

  return (
    <div className={"board-root" + (presenting ? " presenting" : "") + (boards && prefs.sidebar && !presenting ? " with-side" : "")}>
      <div ref={wrapRef} className="board">
        <canvas ref={canvasRef} className="board-canvas" />
        <textarea ref={edRef} className="board-ed" spellCheck={false} aria-label="Edit text" />
      </div>

      <header className="topbar">
        <div className="bar panel">
          {boards && (
            <button className={"ib" + (prefs.sidebar ? " on" : "")} onClick={() => setPrefs({ ...prefs, sidebar: !prefs.sidebar })} aria-pressed={prefs.sidebar} title="Boards sidebar" aria-label="Boards sidebar">
              <Icon name="sidebar" />
            </button>
          )}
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
          <BoardMenu
            eng={eng}
            ui={ui}
            readonly={readonly}
            meta={store.getMeta()}
            prefs={prefs}
            setPrefs={setPrefs}
            onExport={(f) => doExport(f, false)}
            onFind={() => setFindOpen(true)}
            onCommands={() => setCmdOpen(true)}
            onPresent={startPresent}
            onHelp={() => setModal("help")}
            onNewBoard={onNewBoard}
            onDuplicate={onDuplicateBoard}
            onDelete={readonly ? undefined : onDeleteBoard}
            onDetails={() => setModal("details")}
            onHistory={history && !readonly ? () => setModal("history") : undefined}
            onActivity={activity ? () => setSide("activity") : undefined}
            onCatchUp={() => {
              const c = boardKey ? changesSince(boardKey, store.list()) : null;
              if (!c) return setToast("Nothing to catch up on yet: changes are tracked from your next visit.");
              setCatchUp(c);
              setModal("catchup");
            }}
            onChecker={() => setModal("a11y")}
          />
          {readonly && <span className="badge">View only</span>}
          {store.getMeta().status && (
            <span className="badge status" style={{ background: STATUS[store.getMeta().status!].color }}>
              {STATUS[store.getMeta().status!].label}
            </span>
          )}
        </div>
        <div className="sp" />
        <div className="bar panel">
          {right}
          {!readonly && (
            <button className="ib" onClick={() => setModal("engage")} title="Engage: timer and voting" aria-label="Engage: timer and voting">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                <circle cx="12" cy="13" r="8" />
                <path d="M12 9v4l2 2M9 2h6" />
              </svg>
            </button>
          )}
          {eng && (
            <button className={"tb" + (side === "comments" ? " on" : "")} aria-pressed={side === "comments"} title="Comments" onClick={() => setSide(side === "comments" ? null : "comments")}>
              💬 {eng.base.list().filter((i) => i.type === "comment" && !i.resolved).length || ""}
            </button>
          )}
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
                <button onClick={() => doExport("svg", false)}>SVG (sharp at any size)</button>
                <button onClick={() => doExport("vsdx", false)}>Visio drawing (.vsdx)</button>
                <button onClick={() => doExport("frames-pdf", false)}>Frames as PDF pages</button>
                <button onClick={() => doExport("frames-png", false)}>Frames as PNG images (.zip)</button>
                <button onClick={() => doExport("json", false)}>Board file (.json)</button>
                <button
                  onClick={() => {
                    setMenu(false);
                    if (!eng) return;
                    download(new Blob(["\uFEFF" + inventoryCsv(eng.base.list(), eng.layers())], { type: "text/csv" }), `${title || "board"} data.csv`);
                  }}
                >
                  Data / inventory (.csv)
                </button>
                {!!ui?.selCount && (
                  <>
                    <p className="menu-h">Export selection</p>
                    <button onClick={() => doExport("png", true)}>PNG image</button>
                    <button onClick={() => doExport("jpg", true)}>JPG image</button>
                    <button onClick={() => doExport("pdf", true)}>PDF document</button>
                    <button onClick={() => doExport("svg", true)}>SVG</button>
                    <button onClick={() => doExport("vsdx", true)}>Visio drawing (.vsdx)</button>
                  </>
                )}
                {!readonly && (
                  <>
                    <p className="menu-h">Import</p>
                    <button onClick={() => (setMenu(false), setModal("file"))}>Tackboard file (.json)…</button>
                    <button onClick={() => rtbInput.current?.click()}>Miro backup (.rtb)…</button>
                    {miroImport && <button onClick={() => (setMenu(false), setModal("miro"))}>From a Miro board link…</button>}
                    <button onClick={() => (setMenu(false), setModal("code"))}>Diagram from Mermaid / PlantUML…</button>
                    <button onClick={() => (setMenu(false), csvInput.current?.click())}>Update data from CSV…</button>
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

      {readonly && canComment && eng && (
        <nav className="rail" aria-label="Tools">
          <div className="panel tools">
            {(
              [
                ["select", "Select (V)", "select"],
                ["hand", "Move the view (H)", "hand"],
                ["comment", "Comment (K)", "comment"],
              ] as const
            ).map(([t, label, icon]) => (
              <button key={t} className="ib" aria-pressed={ui?.tool === t} title={label} aria-label={label} onClick={() => eng.setTool(t)}>
                <Icon name={icon} />
              </button>
            ))}
          </div>
        </nav>
      )}
      {!readonly && (
        <Toolbar
          eng={eng}
          ui={ui}
          onUpload={() => imgInput.current?.click()}
          onTemplates={() => setModal("templates")}
          onShapesPanel={() => setShapesOpen(true)}
          onAi={ai ? () => setAiOpen(true) : undefined}
          onPresent={startPresent}
          onInserted={(n) => setToast(`Added ${n}. Ctrl+Z removes it.`)}
          onTalktrack={mediaUploader ? () => setRecording(true) : undefined}
          onAction={(a) => {
            if (a === "engage") setModal("engage");
            else if (a === "code") setModal("code");
            else if (a === "embed") setModal("embed");
            else if (mediaUploader) setRecording(true);
            else setToast("Talktrack needs file storage, which isn't set up for this board.");
          }}
        />
      )}
      {readonly && (
        <div className="rail">
          <nav className="tools panel" aria-label="Tools">
            <button className="tool" aria-pressed={ui?.tool === "select"} onClick={() => eng?.setTool("select")} title="Select (V)" aria-label="Select">
              <Icon name="select" />
            </button>
            <button className="tool" aria-pressed={ui?.tool === "hand"} onClick={() => eng?.setTool("hand")} title="Hand (H)" aria-label="Hand">
              <Icon name="hand" />
            </button>
            <button className="tool" aria-pressed={ui?.tool === "laser"} onClick={() => eng?.setTool("laser")} title="Laser pointer (G)" aria-label="Laser pointer">
              <Icon name="laser" />
            </button>
          </nav>
        </div>
      )}
      {shapesOpen && !readonly && <ShapesPanel eng={eng} onClose={() => setShapesOpen(false)} onUpload={() => imgInput.current?.click()} />}
      {findOpen && eng && <FindBar eng={eng} onClose={() => setFindOpen(false)} />}
      {eng && !presenting && (
        <div className="top-center">
          <EngageStrip eng={eng} meta={store.getMeta()} readonly={readonly} onOpen={() => setModal("engage")} />
          {store.getMeta().priv?.on && (
            <div className="chip-live priv">
              <b>🔒 Private mode</b> <span className="muted">what you add is hidden from others until revealed</span>
              {!readonly && (
                <button className="tb" onClick={() => eng.setPrivate(false)}>
                  Reveal all
                </button>
              )}
            </div>
          )}
          {follow?.leader && !follow.isMe && (
            <div className="chip-live">
              <b>{follow.following ? `Following ${follow.leader}` : `${follow.leader} is presenting`}</b>
              <button className="tb" onClick={() => follow.setFollowing(!follow.following)}>
                {follow.following ? "Stop following" : "Follow"}
              </button>
            </div>
          )}
          {follow?.isMe && (
            <div className="chip-live">
              <b>Everyone is following you</b>
              <button className="tb" onClick={follow.stopLead}>
                Stop
              </button>
            </div>
          )}
          {recording && mediaUploader && (
            <TalktrackRecorder
              eng={eng}
              upload={mediaUploader}
              uploadPoster={(b) => uploader(b)}
              onDone={() => setRecording(false)}
              onError={(m) => setToast(m)}
            />
          )}
          {catchUp && modal !== "catchup" && (
            <div className="chip-live">
              <b>
                {catchUp.added.length + catchUp.changed.length + catchUp.removed} changes since your last visit
              </b>
              <button className="link" onClick={() => setModal("catchup")}>
                Catch up
              </button>
              <button className="link" aria-label="Dismiss" onClick={() => setCatchUp(null)}>
                ✕
              </button>
            </div>
          )}
        </div>
      )}
      {modal === "engage" && eng && <EngagePanel eng={eng} meta={store.getMeta()} follow={follow} onClose={() => setModal(null)} />}
      {modal === "history" && history && eng && (
        <HistoryPanel
          bridge={history}
          onClose={() => setModal(null)}
          onRestore={(items, when) => {
            eng.replaceAll(sanitize(items));
            setToast(`Restored the version from ${when}. Ctrl+Z goes back.`);
          }}
        />
      )}
      {modal === "details" && eng && <DetailsModal eng={eng} name={title} info={info} onClose={() => setModal(null)} />}
      {modal === "catchup" && eng && catchUp && (
        <CatchUpPanel
          eng={eng}
          data={catchUp}
          onClose={() => {
            setModal(null);
            setCatchUp(null);
          }}
        />
      )}
      {modal === "a11y" && eng && <A11yPanel eng={eng} onClose={() => setModal(null)} />}
      {playing && <VideoPlayer it={playing} onClose={() => setPlaying(null)} />}
      {cmdOpen && <CommandPalette commands={commands} onClose={() => setCmdOpen(false)} />}
      {presenting && eng && <Presenter eng={eng} jumpTo={presentJump} onClose={() => (setPresenting(false), setPresentJump(null))} />}
      {aiOpen && ai && !readonly && (
        <AiPanel
          eng={eng}
          ui={ui}
          bridge={ai}
          initialPrompt={aiPrompt}
          onClose={() => {
            setAiOpen(false);
            setAiPrompt(null);
          }}
        />
      )}
      {!aiOpen && ai && !readonly && !presenting && prefs.aiBar && !showCtx && !ui?.editing && (
        <AiBar
          onAsk={(p) => {
            setAiPrompt(p);
            setAiOpen(true);
          }}
          onHide={() => {
            setPrefs({ ...prefs, aiBar: false });
            setToast("Prompt bar hidden. Turn it back on in ⋮ → View.");
          }}
        />
      )}
      {boards && prefs.sidebar && !presenting && <BoardsSidebar nav={boards} current={boardKey} onClose={() => setPrefs({ ...prefs, sidebar: false })} />}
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
          {ui?.table && (
            <>
              <span className="sep" />
              <button className="tb" title="Add row below the selected cell" onClick={() => eng?.tableOp("addRow")}>
                + Row
              </button>
              <button className="tb" title="Add column right of the selected cell" onClick={() => eng?.tableOp("addCol")}>
                + Column
              </button>
              <button className="tb" title="Delete the selected cell's row" disabled={ui.table.rows <= 1} onClick={() => eng?.tableOp("delRow")}>
                − Row
              </button>
              <button className="tb" title="Delete the selected cell's column" disabled={ui.table.cols <= 1} onClick={() => eng?.tableOp("delCol")}>
                − Column
              </button>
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
              {(["l", "c", "r"] as const).map((a) => (
                <button key={a} className="ib sm" aria-pressed={ui.selTa === a} title={`Align ${a === "l" ? "left" : a === "c" ? "centre" : "right"}`} aria-label={`Align ${a === "l" ? "left" : a === "c" ? "centre" : "right"}`} onClick={() => eng?.setAlign(a)}>
                  <Icon name={`align-${a}`} size={18} />
                </button>
              ))}
              <button className="tb" onClick={() => eng?.fontSize(false)} title="Smaller text">
                A−
              </button>
              <button className="tb" onClick={() => eng?.fontSize(true)} title="Larger text">
                A+
              </button>
              <span className="sep" />
            </>
          )}
          <div className="cp">
            <button className="tb" aria-expanded={linkOpen} onClick={() => setLinkOpen(!linkOpen)} title="Link to a frame or web page">
              Link
            </button>
            {linkOpen && eng && <LinkPopover eng={eng} current={eng.selected()[0]?.link} onClose={() => setLinkOpen(false)} />}
          </div>
          {ui?.canGroup && (
            <button className="tb" title="Group (Ctrl+G)" onClick={() => eng?.group()}>
              Group
            </button>
          )}
          {ui?.grouped && (
            <button className="tb" title="Ungroup (Ctrl+Shift+G)" onClick={() => eng?.ungroup()}>
              Ungroup
            </button>
          )}
          <div className="cp">
            <button className="tb" aria-expanded={pop === "react"} title="React" aria-label="React" onClick={() => setPop(pop === "react" ? null : "react")}>
              🙂
            </button>
            {pop === "react" && eng && <ReactPopover eng={eng} onClose={() => setPop(null)} />}
          </div>
          <button className="ib sm" aria-pressed={!!ui?.locked} title={ui?.locked ? "Unlock (Ctrl+Shift+L)" : "Lock (Ctrl+Shift+L)"} aria-label={ui?.locked ? "Unlock" : "Lock"} onClick={() => eng?.setLock(!ui?.locked)}>
            {ui?.locked ? "🔒" : "🔓"}
          </button>
          {ui?.oneId && livePreviewUrl(eng?.base.get(ui.oneId)?.link) && (
            <button className="tb" title="Open a live view of this file or video" onClick={() => setPreview(eng!.base.get(ui.oneId!)!.link!)}>
              ▶ Preview
            </button>
          )}
          {ui?.oneId && types.length === 1 && types[0] === "comment" && (
            <button
              className="tb"
              onClick={() => {
                setFocusComment(ui.oneId);
                setSide("comments");
              }}
            >
              Reply
            </button>
          )}
          {ui?.oneId && (
            <button className="tb" aria-pressed={side === "data"} title="Data fields (IP, model, owner…)" onClick={() => setSide(side === "data" ? null : "data")}>
              Data
            </button>
          )}
          <button className="tb" disabled={!!ui?.locked} onClick={() => eng?.del()}>
            Delete
          </button>
          <div className="cp">
            <button className="tb" aria-expanded={pop === "more"} aria-label="More actions" title="More actions" onClick={() => setPop(pop === "more" ? null : "more")}>
              ⋯
            </button>
            {pop === "more" && eng && ui && <MoreMenu eng={eng} ui={ui} onClose={() => setPop(null)} onData={() => setSide("data")} onLayers={() => setSide("layers")} />}
          </div>
        </div>
      )}

      {busy && <div className="toast">{busy}</div>}
      {!busy && toast && <div className="toast">{toast}</div>}

      {modal === "help" && <HelpModal onClose={() => setModal(null)} />}
      {modal === "report" && report && <ImportReportModal data={report} onClose={() => setModal(null)} />}
      {modal === "templates" && (
        <TemplateGallery
          onClose={() => setModal(null)}
          store={templates}
          onBlueprint={onBlueprint}
          current={() => {
            const sel = eng?.selected() ?? [];
            return { items: sel.length ? sel : store.list(), selection: sel.length > 0 };
          }}
          onPick={(items, label) => {
            eng?.insertCentered(items);
            setModal(null);
            setToast(`Added "${label}". Ctrl+Z removes it.`);
          }}
        />
      )}
      {side === "comments" && eng && (
        <CommentsPanel eng={eng} me={me || "Me"} people={people} onMention={onMention} onComment={onComment} focusId={focusComment} rev={rev} readonly={readonly && !canComment} onClose={() => setSide(null)} />
      )}
      {side === "activity" && activity && <ActivityPanel load={activity} onClose={() => setSide(null)} />}
      {side === "layers" && eng && <LayersPanel eng={eng} rev={rev} onClose={() => setSide(null)} />}
      {side === "data" && eng && ui?.oneId && eng.base.get(ui.oneId) && <DataPanel eng={eng} item={eng.base.get(ui.oneId)!} readonly={readonly} onClose={() => setSide(null)} />}
      <input
        ref={csvInput}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f || !eng) return;
          try {
            const n = applyInventory(eng, await f.text());
            setToast(n ? `Updated the data of ${n} item${n === 1 ? "" : "s"}. Ctrl+Z undoes it.` : "No rows matched items on this board (match by Id or Label).");
          } catch (err) {
            setToast((err as Error).message);
          }
        }}
      />
      {preview && <LivePreview link={preview} onClose={() => setPreview(null)} />}
      {modal === "code" && (
        <TextDiagramModal
          Modal={Modal}
          onClose={() => setModal(null)}
          onInsert={(items, kind) => {
            eng?.insertCentered(items);
            setModal(null);
            setToast(`Added the ${kind}. Ctrl+Z removes it.`);
          }}
        />
      )}
      {modal === "embed" && (
        <EmbedModal
          Modal={Modal}
          onClose={() => setModal(null)}
          onAdd={async (items) => {
            eng?.insertCentered(await fillIcons(items));
            setModal(null);
            setToast("Embedded. Ctrl+click the card to open it.");
          }}
        />
      )}
      {modal === "file" && <FileModal onClose={() => setModal(null)} onLoad={loadJson} />}
      {modal === "miro" && miroImport && (
        <MiroModal
          onClose={() => setModal(null)}
          run={async (b, t, raw) => {
            const r = await miroImport(b, t, raw);
            const items = growTextBoxes(sanitize(r.items), getComputedStyle(document.body).fontFamily);
            eng?.insertCentered(items);
            setReport({ name: r.name, count: items.length, report: r.report, raw: r.raw });
            setModal("report");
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
    ["Tables", "Double-click a cell; Tab / Enter move to the next cell (and add rows)"],
    ["G", "Laser pointer (collaborators see it)"],
    ["Ctrl+F / Ctrl+K", "Find on board / command palette"],
    ["Shift+P", "Present frames as slides (arrows to move, Esc to exit)"],
    ["Shift+2", "Zoom to selection"],
    ["Alt while dragging", "Ignore smart guides for this move"],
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

function MiroModal({ onClose, run }: { onClose: () => void; run: (board: string, token: string, raw: boolean) => Promise<void> }) {
  const [raw, setRaw] = useState(false);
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
            await run(board, token, raw);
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
        <label className="check">
          <input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} /> Also keep Miro's raw data so I can download it (for troubleshooting)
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

function ImportReportModal({ data, onClose }: { data: { name: string; count: number; report?: MiroReport; raw?: unknown }; onClose: () => void }) {
  const r = data.report;
  const skipped = r ? Object.entries(r.skipped) : [];
  return (
    <Modal title={`Imported "${data.name}"`} onClose={onClose}>
      <p className="muted">
        {data.count} items added to this board. Ctrl+Z removes them all in one step.
      </p>
      {r && (
        <>
          <h3>Brought across</h3>
          <ul className="rep">
            {Object.entries(r.imported).map(([k, n]) => (
              <li key={k}>
                <b>{n}</b> {k}
              </li>
            ))}
          </ul>
          {!!r.approximated.length && (
            <>
              <h3>Approximated</h3>
              <ul className="rep">
                {r.approximated.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </>
          )}
          {!!skipped.length && (
            <>
              <h3>Not imported</h3>
              <ul className="rep">
                {skipped.map(([k, n]) => (
                  <li key={k}>
                    <b>{n}</b> {k} (not available through Miro's API or not supported yet)
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <div className="row">
        {!!data.raw && (
          <button className="btn" onClick={() => download(new Blob([JSON.stringify(data.raw, null, 1)], { type: "application/json" }), `${data.name.replace(/[^\p{L}\p{N} _.-]+/gu, "") || "miro"}-raw-miro-data.json`)}>
            Download raw Miro data
          </button>
        )}
        <span className="sp" />
        <button className="btn pri" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
