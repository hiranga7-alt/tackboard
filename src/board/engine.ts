import { bbox, cellBox, tableCell, midpoint, rotPt, center, drawCommentCard, drawItem, drawLine, hitTest, inside, type Getter, intersects, lineGeom, onImageLoad, shapePath, textBox, textOn, union, fillOf } from "./draw";
import { ViewStore, type Store } from "./store";
import { layered, type Dir } from "./layout";
import type { BoardMeta, Box, Item, OtherUser, Pt, Theme, Tool, ToolOpts } from "./types";
import { LIGHT_THEME } from "./types";
import { colorName } from "./a11y";
import { onLangChange, t as tr } from "../i18n/i18n";

export interface UIState {
  tool: Tool;
  selCount: number;
  selColor: string | null;
  /** Types of the selected items, de-duplicated. */
  selTypes: string[];
  /** Settings of the first selected connector / stroke, for the context bar. */
  selLine: { route: string; arrows: string; dash: boolean; sw: number } | null;
  selShape: string | null;
  /** Opacity of the first selected item (1 = solid). */
  selOp: number;
  /** grouping and text alignment of the selection */
  canGroup: boolean;
  grouped: boolean;
  selTa: string | null;
  /** A single selected table, for the table buttons. */
  table: { rows: number; cols: number } | null;
  hasText: boolean;
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  editing: boolean;
  /** Screen rectangle of the selection, for placing the context toolbar. */
  selRect: Box | null;
  busy: boolean;
  /** all selected items are locked / some are */
  locked: boolean;
  /** the single selected item's id (for the data and comments panels) */
  oneId: string | null;
  layer: string | null;
}

type Orig = { it: Item };
type View = { x: number; y: number; z: number };
type Act =
  | { k: "pan"; sx: number; sy: number; v: View }
  | { k: "pinch"; d: number; m: Pt; v: View }
  | { k: "pen"; pts: [number, number][]; hl: boolean; pr?: number[] }
  | { k: "move"; p: Pt; o: Orig[]; started: boolean; box?: Box; targets?: { xs: number[]; ys: number[] } }
  | { k: "resize"; h: string; o: Item; started: boolean }
  | { k: "marq"; p: Pt; q: Pt; base: Set<string> }
  | { k: "erase"; started: boolean }
  | { k: "line"; from: Item["from"]; to: Item["to"] }
  | { k: "make"; p: Pt; q: Pt };

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
const r2 = (x: number) => Math.round(x * 100) / 100;
const clampZ = (z: number) => Math.min(4, Math.max(0.05, z));
const DEFAULT_SIZE: Record<string, [number, number]> = {
  sticky: [160, 160],
  shape: [180, 120],
  text: [240, 40],
  frame: [640, 420],
  comment: [32, 32],
  mind: [170, 52],
};
const TEXT_TYPES = new Set(["sticky", "rect", "ellipse", "shape", "text", "frame", "mind", "comment", "line", "icon", "table"]);

export class BoardEngine {
  view: View = { x: 0, y: 0, z: 1 };
  tool: Tool = "select";
  opts: ToolOpts = {
    shape: "round",
    sticky: "#ffe066",
    pen: { color: "ink", width: 3 },
    highlighter: { color: "#ffe066", width: 18 },
    line: { route: "straight", arrows: "end" },
    frame: null,
  };
  sel = new Set<string>();
  editing: string | null = null;
  others: OtherUser[] = [];
  keysEnabled = true;
  /** Name shown on comments this user adds. */
  me = "You";
  /** Per-person preferences (saved by the UI). */
  prefs = { wheel: "auto" as "auto" | "zoom" | "pan", snap: true, gridSnap: false, singleKeys: true, precise: false, colorNames: false };
  /** Stable id of this person, for votes. */
  private _me = "me";
  /** Read-only, except that comments (and reactions) can be added: they go through vstore.writer. */
  commentOnly = false;
  get meId() {
    return this._me;
  }
  set meId(v: string) {
    this._me = v;
    this.vstore.invalidate();
    this.redraw();
  }
  /** New items go on this layer (undefined = base layer). */
  private _layer: string | undefined;
  get activeLayer() {
    return this._layer;
  }
  set activeLayer(v: string | undefined) {
    this._layer = v;
    this.vstore.invalidate();
    this.emitUI();
  }
  /** What this person sees: hidden layers and others' private items left out. */
  vstore: ViewStore;
  /** The whole board, including hidden items. */
  base: Store;
  /** While presenting, a click on a linked item follows the link. */
  linkMode = false;
  /** Called to play a video item. */
  onPlay?: (it: Item) => void;
  /** Called to follow an item's link ("#frameId" or a web address). */
  onLink?: (link: string) => void;
  /** Cell being worked on in a table: set by clicking a cell. */
  cell: { id: string; r: number; c: number } | null = null;
  private editingCell: [number, number] | null = null;
  private guides: { x?: number; y?: number } = {};
  private laser: { x: number; y: number; t: number }[] = [];
  /** Called with recent laser points (or null) so collaborators can see the pointer. */
  onLaser?: (pts: Pt[] | null) => void;

  onUI?: (s: UIState) => void;
  /** cursor undefined = unchanged, null = off the board */
  onPresence?: (cursor: Pt | null | undefined, sel: string[]) => void;
  onChange?: () => void;

  private ctx: CanvasRenderingContext2D;
  private theme: Theme = LIGHT_THEME;
  private act: Act | null = null;
  store: Store;
  private raf = 0;
  private ptrs = new Map<number, Pt>();
  private clip: Item[] | null = null;
  private pasteN = 0;
  private space = false;
  private lastUI = "";
  private lastSelKey = "";
  private cleanups: (() => void)[] = [];
  private get: Getter = Object.assign((id: string) => this.store.get(id), { all: () => this.store.list() });

  constructor(
    private wrap: HTMLElement,
    private canvas: HTMLCanvasElement,
    private ed: HTMLTextAreaElement,
    store: Store,
    public readonly: boolean,
  ) {
    this.base = store;
    this.vstore = new ViewStore(store, () => this._me, () => this._layer);
    this.store = this.vstore;
    this.ctx = canvas.getContext("2d")!;
  }

  /* ================= lifecycle ================= */

  mount() {
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.cleanups.push(() => el.removeEventListener(type, fn as EventListener, opts));
    };
    on(this.canvas, "pointerdown", (e) => this.down(e));
    on(this.canvas, "pointermove", (e) => this.move(e));
    on(this.canvas, "pointerup", (e) => this.up(e));
    on(this.canvas, "pointercancel", (e) => this.up(e));
    on(this.canvas, "pointerleave", () => this.onPresence?.(null, [...this.sel]));
    on(this.canvas, "dblclick", (e) => this.dbl(e));
    on(this.canvas, "wheel", (e) => this.wheel(e), { passive: false });
    on(window, "keydown", (e) => this.key(e));
    on(window, "keyup", (e) => {
      if (e.key === " ") {
        this.space = false;
        this.cursor();
      }
    });
    on(this.ed, "input", () => this.vcenter());
    on(this.ed, "blur", () => this.commitEdit());
    on(this.ed, "keydown", (e) => this.edKey(e));
    const ro = new ResizeObserver(() => this.redraw());
    ro.observe(this.canvas);
    this.cleanups.push(() => ro.disconnect());
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const th = () => {
      this.readTheme();
      this.redraw();
    };
    mq.addEventListener("change", th);
    this.cleanups.push(() => mq.removeEventListener("change", th));
    const offImg = onImageLoad(() => this.redraw());
    this.cleanups.push(() => void offImg());
    const off = this.store.subscribe(() => {
      for (const id of [...this.sel]) if (!this.get(id)) this.sel.delete(id);
      this.redraw();
      this.onChange?.();
    });
    this.cleanups.push(() => void off());
    const offLang = onLangChange(() => this.redraw());
    this.cleanups.push(() => void offLang());
    this.readTheme();
    document.fonts?.ready.then(() => this.redraw());
    this.cursor();
    this.redraw();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    for (const c of this.cleanups) c();
    this.cleanups = [];
  }

  private readTheme() {
    // Custom properties come back unresolved (e.g. "light-dark(#fff, #1f2125)"), which canvas can't use,
    // so resolve each one through a hidden element's computed colour.
    const probe = document.createElement("span");
    probe.style.display = "none";
    this.wrap.appendChild(probe);
    const v = (n: string, d: string) => {
      probe.style.color = d;
      probe.style.color = `var(${n}, ${d})`;
      return getComputedStyle(probe).color || d;
    };
    this.theme = {
      ink: v("--ink", LIGHT_THEME.ink),
      bg: v("--bg", LIGHT_THEME.bg),
      frame: v("--frame", LIGHT_THEME.frame),
      line: v("--line", LIGHT_THEME.line),
      mute: v("--mute", LIGHT_THEME.mute),
      acc: v("--acc", LIGHT_THEME.acc),
      ui: v("--ui", LIGHT_THEME.ui),
      font: getComputedStyle(document.body).fontFamily || LIGHT_THEME.font,
    };
    probe.remove();
  }

  setOthers(o: OtherUser[]) {
    this.others = o;
    this.redraw();
  }

  setReadonly(r: boolean) {
    this.readonly = r;
    if (r) this.setTool("select");
    this.redraw();
  }

  /* ================= rendering ================= */

  redraw() {
    if (!this.raf)
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.draw();
      });
  }

  private draw() {
    const { canvas, ctx, view: v, theme: t } = this;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth,
      H = canvas.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // the grid is a CSS background, so it costs nothing to draw
    const meta: BoardMeta = this.store.getMeta();
    let step = 24 * v.z;
    while (step < 12) step *= 2;
    const ws = this.wrap.style;
    ws.backgroundColor = meta.bg || "";
    ws.backgroundImage =
      meta.grid === "none"
        ? "none"
        : meta.grid === "lines"
          ? "linear-gradient(var(--dot) 1px, transparent 1px), linear-gradient(90deg, var(--dot) 1px, transparent 1px)"
          : "";
    ws.backgroundSize = `${step}px ${step}px`;
    ws.backgroundPosition = `${v.x}px ${v.y}px`;

    ctx.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * v.x, dpr * v.y);
    const vis = { x: -v.x / v.z, y: -v.y / v.z, w: W / v.z, h: H / v.z };
    for (const it of this.store.list()) {
      // only draw what's on screen
      if (!intersects(bbox(it, this.get), vis)) continue;
      drawItem(ctx, it, this.get, t, v.z, it.id === this.editing && !this.editingCell, it.id === this.editing ? this.editingCell : null);
    }

    const px = 1 / v.z;
    this.drawExtras(ctx, vis, px, t);
    if (this.onView) {
      const key = `${Math.round(vis.x + vis.w / 2)},${Math.round(vis.y + vis.h / 2)},${v.z.toFixed(3)}`;
      if (key !== this.lastView) {
        this.lastView = key;
        this.onView({ cx: vis.x + vis.w / 2, cy: vis.y + vis.h / 2, z: v.z });
      }
    }
    for (const o of this.others) {
      ctx.strokeStyle = o.color;
      ctx.lineWidth = 2 * px;
      for (const id of o.sel) {
        const it = this.get(id);
        if (!it) continue;
        const b = bbox(it, this.get);
        ctx.strokeRect(b.x - 6 * px, b.y - 6 * px, b.w + 12 * px, b.h + 12 * px);
      }
    }
    ctx.strokeStyle = t.acc;
    ctx.lineWidth = 1.5 * px;
    for (const id of this.sel) {
      const it = this.get(id);
      if (!it) continue;
      if (it.rot && it.type !== "line") {
        const c = center(it),
          q = 4 * px;
        const pts = [
          { x: it.x - q, y: it.y - q },
          { x: it.x + it.w + q, y: it.y - q },
          { x: it.x + it.w + q, y: it.y + it.h + q },
          { x: it.x - q, y: it.y + it.h + q },
        ].map((p) => rotPt(p, c, it.rot!));
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.stroke();
        continue;
      }
      const b = bbox(it, this.get);
      ctx.strokeRect(b.x - 4 * px, b.y - 4 * px, b.w + 8 * px, b.h + 8 * px);
    }
    const one = this.single();
    if (one && one.type !== "line" && one.type !== "comment" && !one.rot && !this.editing && !this.readonly) {
      const s = 11 * px;
      ctx.strokeStyle = t.acc;
      for (const [, x, y] of this.corners(one)) {
        ctx.beginPath();
        ctx.roundRect(x - s / 2, y - s / 2, s, s, 2.5 * px);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.stroke();
      }
    }
    // votes, links and (optionally) colour names
    const vote = this.store.getMeta().vote;
    const counts = vote ? this.voteCounts() : null;
    const mine = new Set(vote?.votes[this.meId] ?? []);
    const named = this.prefs.colorNames;
    if (counts?.size || named || this.store.list().some((i) => i.link)) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const it of this.store.list()) {
        if (!intersects(bbox(it, this.get), vis)) continue;
        if (it.link && it.type !== "line") {
          const x = it.x + it.w - 14 * px,
            y = it.y + 14 * px;
          ctx.fillStyle = t.acc;
          ctx.beginPath();
          ctx.arc(x, y, 9 * px, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1.6 * px;
          ctx.beginPath();
          ctx.moveTo(x - 3.5 * px, y + 3.5 * px);
          ctx.lineTo(x + 3.5 * px, y - 3.5 * px);
          ctx.moveTo(x - 1 * px, y - 3.5 * px);
          ctx.lineTo(x + 3.5 * px, y - 3.5 * px);
          ctx.lineTo(x + 3.5 * px, y + 1 * px);
          ctx.stroke();
        }
        const n = counts?.get(it.id);
        if (n || (vote?.active && it.type !== "frame" && it.type !== "line" && mine.has(it.id))) {
          const x = it.x + it.w,
            y = it.y;
          ctx.fillStyle = mine.has(it.id) ? t.acc : "#e5484d";
          ctx.beginPath();
          ctx.arc(x, y, 13 * px, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fff";
          ctx.font = `700 ${13 * px}px ${t.font}`;
          ctx.fillText(String(n ?? 0), x, y + 0.5 * px);
        }
        if (named && it.color && it.color !== "none" && it.color !== "ink" && ["sticky", "shape", "rect", "ellipse", "frame", "mind"].includes(it.type)) {
          const label = colorName(it.color);
          ctx.font = `600 ${10 * px}px ${t.font}`;
          const w = ctx.measureText(label).width + 8 * px;
          ctx.fillStyle = "rgba(0,0,0,.7)";
          ctx.fillRect(it.x + it.w - w - 2 * px, it.y + it.h - 16 * px, w, 14 * px);
          ctx.fillStyle = "#fff";
          ctx.fillText(label, it.x + it.w - w / 2 - 2 * px, it.y + it.h - 9 * px);
        }
      }
    }

    // text card for a selected comment
    if (one?.type === "comment" && this.editing !== one.id) drawCommentCard(ctx, one, t);
    // the table cell you're on
    if (one?.type === "table" && this.cell?.id === one.id && !this.editing) {
      const b = cellBox(one, this.cell.r, this.cell.c);
      ctx.strokeStyle = t.acc;
      ctx.lineWidth = 2 * px;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
    // alignment guides while dragging
    if (this.act?.k === "move" && (this.guides.x !== undefined || this.guides.y !== undefined)) {
      ctx.strokeStyle = "#e5484d";
      ctx.lineWidth = px;
      ctx.setLineDash([4 * px, 3 * px]);
      ctx.beginPath();
      if (this.guides.x !== undefined) {
        ctx.moveTo(this.guides.x, vis.y);
        ctx.lineTo(this.guides.x, vis.y + vis.h);
      }
      if (this.guides.y !== undefined) {
        ctx.moveTo(vis.x, this.guides.y);
        ctx.lineTo(vis.x + vis.w, this.guides.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // in-progress gestures
    const a = this.act;
    if (a?.k === "marq" || a?.k === "make") {
      const r = rectOf(a.p, a.q);
      ctx.strokeStyle = t.acc;
      ctx.lineWidth = px;
      if (a.k === "marq") {
        ctx.fillStyle = "rgba(47,91,255,.08)";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      } else {
        ctx.setLineDash([5 * px, 4 * px]);
        ctx.beginPath();
        if (this.tool === "shape") shapePath(ctx, this.opts.shape, r.x, r.y, r.w, r.h);
        else ctx.rect(r.x, r.y, r.w, r.h);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (a?.k === "pen" && a.pts.length > 1) {
      const o = a.hl ? this.opts.highlighter : this.opts.pen;
      ctx.globalAlpha = a.hl ? 0.35 : 1;
      ctx.strokeStyle = fillOf(o.color, t);
      ctx.lineWidth = o.width;
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(a.pts[0][0], a.pts[0][1]);
      for (const p of a.pts) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (a?.k === "line") {
      drawLine(ctx, lineGeom({ ...a, route: this.opts.line.route }, this.get), t.acc, { arrows: this.opts.line.arrows });
    }

    // laser pointers: mine fades over 0.8s; collaborators' come through presence
    const now = performance.now();
    this.laser = this.laser.filter((q) => now - q.t < 800);
    const trail = (pts: Pt[], color: string, ages?: number[]) => {
      if (pts.length < 1) return;
      ctx.lineCap = ctx.lineJoin = "round";
      for (let i = 1; i < pts.length; i++) {
        const a = ages ? Math.max(0, 1 - ages[i] / 800) : i / pts.length;
        ctx.strokeStyle = color;
        ctx.globalAlpha = a;
        ctx.lineWidth = (2 + 4 * a) * px;
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      const last = pts[pts.length - 1];
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 5 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    };
    if (this.laser.length) {
      trail(this.laser, "#ff2d55", this.laser.map((q) => now - q.t));
      this.redraw(); // keep fading
    }
    for (const o of this.others) if (o.laser?.length) trail(o.laser, o.color);
    ctx.globalAlpha = 1;

    // collaborators' cursors (screen space, constant size)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `600 12px ${t.font}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    for (const o of this.others) {
      if (!o.cursor) continue;
      const x = o.cursor.x * v.z + v.x,
        y = o.cursor.y * v.z + v.y;
      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 3, y + 16);
      ctx.lineTo(x + 7, y + 11);
      ctx.lineTo(x + 13, y + 11);
      ctx.closePath();
      ctx.fill();
      const tw = ctx.measureText(o.name).width;
      ctx.beginPath();
      ctx.roundRect(x + 10, y + 16, tw + 14, 20, 10);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(o.name, x + 17, y + 26.5);
    }

    this.emitUI();
  }

  private emitUI() {
    const list = this.selected();
    const u = union(list, this.get);
    const v = this.view;
    const ln = list.find((i) => i.type === "line" || i.type === "path");
    const sh = list.find((i) => i.type === "shape");
    const state: UIState = {
      tool: this.tool,
      selCount: list.length,
      selColor: list[0]?.color ?? null,
      selTypes: [...new Set(list.map((i) => i.type))],
      selLine: ln ? { route: ln.route || "straight", arrows: ln.arrows || "end", dash: !!ln.dash, sw: ln.sw || (ln.type === "path" ? 3 : 2.2) } : null,
      selShape: sh?.shape ?? null,
      selOp: list[0]?.op ?? 1,
      canGroup: list.length > 1 && !(list[0].g && list.every((i) => i.g === list[0].g)),
      grouped: list.some((i) => i.g),
      selTa: list.find((i) => i.text !== undefined && i.type !== "line")?.ta ?? null,
      table: list.length === 1 && list[0].type === "table" ? { rows: list[0].rows?.length ?? 0, cols: list[0].rows?.[0]?.length ?? 0 } : null,
      hasText: list.some((i) => TEXT_TYPES.has(i.type) && i.type !== "frame" && i.type !== "comment" && i.type !== "line"),
      canUndo: this.store.canUndo(),
      canRedo: this.store.canRedo(),
      zoom: v.z,
      editing: !!this.editing,
      selRect: u ? { x: u.x * v.z + v.x, y: u.y * v.z + v.y, w: u.w * v.z, h: u.h * v.z } : null,
      busy: !!this.act && this.act.k !== "marq",
      locked: list.length > 0 && list.every((i) => this.isLocked(i)),
      oneId: list.length === 1 ? list[0].id : null,
      layer: this._layer ?? null,
    };
    const key = JSON.stringify(state);
    if (key !== this.lastUI) {
      this.lastUI = key;
      this.onUI?.(state);
    }
    const sk = [...this.sel].join(",");
    if (sk !== this.lastSelKey) {
      this.lastSelKey = sk;
      this.onPresence?.(undefined, [...this.sel]);
    }
  }

  /* ================= helpers ================= */

  private single() {
    return this.sel.size === 1 ? this.get([...this.sel][0]) : undefined;
  }
  private corners(it: Item): [string, number, number][] {
    return [
      ["nw", it.x, it.y],
      ["ne", it.x + it.w, it.y],
      ["sw", it.x, it.y + it.h],
      ["se", it.x + it.w, it.y + it.h],
    ];
  }
  private pt(e: { clientX: number; clientY: number }): Pt {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.view.x) / this.view.z, y: (e.clientY - r.top - this.view.y) / this.view.z };
  }
  private zRange() {
    const l = this.store.list();
    return { min: l.length ? l[0].z : 0, max: l.length ? l[l.length - 1].z : 0 };
  }
  private cursor() {
    const t = this.tool;
    this.canvas.style.cursor =
      this.act?.k === "pan" ? "grabbing" : this.space || t === "hand" ? "grab" : t === "select" ? "default" : t === "eraser" ? "cell" : t === "laser" ? "none" : "crosshair";
  }
  /** World point at the centre of the screen. */
  viewCenter(): Pt {
    return { x: (this.canvas.clientWidth / 2 - this.view.x) / this.view.z, y: (this.canvas.clientHeight / 2 - this.view.y) / this.view.z };
  }
  /** Selected items plus everything inside selected frames. */
  /** Data labels, reactions, lock badges and private-mode placeholders. */
  private drawExtras(ctx: CanvasRenderingContext2D, vis: Box, px: number, t: Theme) {
    for (const it of this.vstore.privateItems) {
      if (!intersects(it, vis)) continue;
      ctx.save();
      ctx.fillStyle = "rgba(134,142,150,0.18)";
      ctx.strokeStyle = "rgba(134,142,150,0.5)";
      ctx.setLineDash([6 * px, 4 * px]);
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = t.mute;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `500 ${Math.min(16, it.h / 4)}px ${t.font}`;
      ctx.fillText("🔒 " + tr("Private"), it.x + it.w / 2, it.y + it.h / 2);
      ctx.restore();
    }
    for (const it of this.store.list()) {
      const hasData = it.dshow && it.data && Object.keys(it.data).length;
      const reacts = it.reacts && Object.entries(it.reacts).filter(([, w]) => w.length);
      const lockShown = this.sel.has(it.id) && this.isLocked(it);
      if (!hasData && !reacts?.length && !lockShown) continue;
      if (!intersects(bbox(it, this.get), { x: vis.x, y: vis.y - 200, w: vis.w, h: vis.h + 400 })) continue;
      const b = it.type === "line" ? bbox(it, this.get) : { x: it.x, y: it.y, w: it.w, h: it.h };
      let y = b.y + b.h + 6;
      // icons carry their label under them; start data below it
      if (it.type === "icon" && it.text) y += (it.fs || 14) * 1.5;
      if (hasData) {
        const lines = Object.entries(it.data!).map(([k, val]) => `${k}: ${val}`);
        const fs = 12;
        ctx.save();
        ctx.font = `${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
        const h = lines.length * (fs + 4) + 8;
        const x = b.x + b.w / 2 - w / 2;
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.strokeStyle = "rgba(0,0,0,0.12)";
        ctx.lineWidth = px;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#343a40";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        lines.forEach((l, i) => ctx.fillText(l, x + 6, y + 5 + i * (fs + 4)));
        ctx.restore();
        y += h + 4;
      }
      if (reacts?.length) {
        ctx.save();
        const fs = 13;
        ctx.font = `${fs}px ${t.font}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        let x = b.x;
        const ry = it.type === "line" ? y : b.y + b.h - 12;
        for (const [emo, who] of reacts) {
          const label = `${emo} ${who.length}`;
          const w = ctx.measureText(label).width + 12;
          ctx.fillStyle = who.includes(this.meId) ? "#e7f0ff" : "#ffffff";
          ctx.strokeStyle = who.includes(this.meId) ? t.acc : "rgba(0,0,0,0.15)";
          ctx.lineWidth = px;
          ctx.beginPath();
          ctx.roundRect(x, ry, w, 22, 11);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#1d1d1f";
          ctx.fillText(label, x + 6, ry + 11);
          x += w + 4;
        }
        ctx.restore();
      }
      if (lockShown) {
        const x = b.x - 4 * px,
          yy = b.y - 26 * px;
        ctx.save();
        ctx.fillStyle = "#1d1d1f";
        ctx.beginPath();
        ctx.roundRect(x, yy, 20 * px, 20 * px, 5 * px);
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.fillStyle = "#fff";
        ctx.lineWidth = 1.6 * px;
        ctx.beginPath();
        ctx.arc(x + 10 * px, yy + 8 * px, 3.5 * px, Math.PI, 0);
        ctx.stroke();
        ctx.fillRect(x + 5 * px, yy + 8.5 * px, 10 * px, 7 * px);
        ctx.restore();
      }
    }
  }
  /** Locked items (or items on a locked layer) can't be moved, resized, edited or deleted. */
  isLocked(it: Item) {
    return !!it.lock || (!!it.layer && this.vstore.lockedLayers.has(it.layer));
  }
  /* ---- layers ---- */
  layers() {
    return this.store.getMeta().layers ?? [];
  }
  addLayer(name: string) {
    const id = Math.random().toString(36).slice(2, 10);
    this.store.setMeta({ layers: [...this.layers(), { id, name: name.trim().slice(0, 40) || "Layer" }] });
    this.activeLayer = id;
    return id;
  }
  updateLayer(id: string, patch: Partial<{ name: string; hidden: boolean; locked: boolean }>) {
    this.store.setMeta({ layers: this.layers().map((l) => (l.id === id ? { ...l, ...patch, hidden: patch.hidden ?? l.hidden ?? undefined, locked: patch.locked ?? l.locked ?? undefined } : l)) });
    this.vstore.invalidate();
    if (patch.hidden) for (const it of this.base.list()) if (it.layer === id) this.sel.delete(it.id);
    this.redraw();
  }
  /** Removes a layer; its items move to the base layer. */
  deleteLayer(id: string) {
    const moved = this.base.list().filter((i) => i.layer === id).map((i) => ({ ...i, layer: undefined }));
    this.base.pause();
    this.base.set(moved);
    this.store.setMeta({ layers: this.layers().filter((l) => l.id !== id) });
    this.base.resume();
    if (this._layer === id) this.activeLayer = undefined;
    this.vstore.invalidate();
    this.redraw();
  }
  moveLayer(id: string, by: number) {
    const ls = [...this.layers()];
    const i = ls.findIndex((l) => l.id === id),
      j = i + by;
    if (i < 0 || j < 0 || j >= ls.length) return;
    [ls[i], ls[j]] = [ls[j], ls[i]];
    this.store.setMeta({ layers: ls });
  }
  /** Puts the selection on a layer (undefined = base). */
  toLayer(id: string | undefined) {
    if (this.readonly) return;
    this.store.set(this.selected().map((i) => ({ ...i, layer: id })));
    if (id && this.layers().find((l) => l.id === id)?.hidden) this.sel.clear();
    this.vstore.invalidate();
    this.redraw();
  }
  /** How many items each layer holds (key "" = base). */
  layerCounts() {
    const m = new Map<string, number>();
    for (const i of this.base.list()) m.set(i.layer ?? "", (m.get(i.layer ?? "") ?? 0) + 1);
    return m;
  }

  /* ---- comments ---- */
  get showResolved() {
    return this.vstore.showResolved;
  }
  setShowResolved(on: boolean) {
    this.vstore.showResolved = on;
    this.vstore.invalidate();
    this.redraw();
    this.emitUI();
  }

  /* ---- data fields, reactions, private mode ---- */
  setData(id: string, data: Record<string, string>, show?: boolean) {
    const it = this.base.get(id);
    if (!it || this.readonly) return;
    const clean = Object.fromEntries(Object.entries(data).filter(([k]) => k.trim()));
    this.store.set([{ ...it, data: Object.keys(clean).length ? clean : undefined, dshow: (show ?? it.dshow) || undefined }]);
    this.redraw();
  }
  /** Toggles my reaction on the selected items. */
  react(emoji: string) {
    const list = this.selected();
    if (!list.length) return;
    const on = !list.every((i) => i.reacts?.[emoji]?.includes(this.meId));
    this.store.set(
      list.map((i) => {
        const r = { ...(i.reacts ?? {}) };
        const who = new Set(r[emoji] ?? []);
        if (on) who.add(this.meId);
        else who.delete(this.meId);
        if (who.size) r[emoji] = [...who];
        else delete r[emoji];
        return { ...i, reacts: Object.keys(r).length ? r : undefined };
      }),
    );
    this.redraw();
  }
  /** Puts a stamp (a big emoji) on the selected item's corner, or the middle of the screen. */
  stamp(st: string) {
    if (this.readonly) return;
    const one = this.selected().find((i) => i.type !== "line");
    const { max } = this.zRange();
    const size = 56;
    let x: number, y: number;
    if (one) {
      x = one.x + one.w - size * 0.6;
      y = one.y - size * 0.4;
    } else {
      const r = this.canvas.getBoundingClientRect();
      x = (r.width / 2 - this.view.x) / this.view.z - size / 2;
      y = (r.height / 2 - this.view.y) / this.view.z - size / 2;
    }
    const id = Math.random().toString(36).slice(2, 12);
    this.store.set([{ id, type: "text", z: max + 1, x: Math.round(x), y: Math.round(y), w: size * (st.length > 2 ? 1.4 : 1), h: size, text: st, fs: 40, color: "ink", ta: "c", ...(one?.g ? {} : {}) }]);
    this.redraw();
  }

  /* ---- follow the presenter ---- */
  /** Called with my view (centre in board coordinates and zoom) when it changes. */
  onView?: (v: { cx: number; cy: number; z: number }) => void;
  private lastView = "";
  /** Sends my current view again (when I start leading). */
  announceView() {
    this.lastView = "";
    this.redraw();
  }
  /** Moves my view to show the same place as someone else's. */
  followView(v: { cx: number; cy: number; z: number }) {
    const r = this.canvas.getBoundingClientRect();
    this.view = { z: v.z, x: r.width / 2 - v.cx * v.z, y: r.height / 2 - v.cy * v.z };
    this.redraw();
  }

  /** Private mode: while on, everyone's new items are hidden from others; turning it off reveals them. */
  setPrivate(on: boolean) {
    if (on) this.store.setMeta({ priv: { on: true, by: this.meId } });
    else {
      const hidden = this.base.list().filter((i) => i.priv);
      this.base.pause();
      this.base.set(hidden.map((i) => ({ ...i, priv: undefined })));
      this.store.setMeta({ priv: undefined });
      this.base.resume();
    }
    this.vstore.invalidate();
    this.redraw();
  }

  /** Tidies connected items into a layered layout (the selection, or the whole board). Frames move with their contents. */
  autoLayout(dir: Dir) {
    if (this.readonly) return 0;
    const pool = (this.sel.size ? this.selected() : this.store.list()).filter((i) => i.type !== "line" && i.type !== "path" && i.type !== "comment" && !this.isLocked(i));
    const frames = pool.filter((i) => i.type === "frame");
    const box = (i: Item) => bbox(i, this.get);
    // innermost frame (in the pool) that holds each item
    const parentOf = new Map<string, Item>();
    for (const it of pool) {
      if (it.type === "frame" && !frames.length) continue;
      let best: Item | undefined;
      for (const f of frames) if (f !== it && inside(box(it), { x: f.x, y: f.y, w: f.w, h: f.h }) && (!best || f.w * f.h < best.w * best.h)) best = f;
      if (best) parentOf.set(it.id, best);
    }
    const top = (it: Item): Item => {
      let cur = it;
      for (let p = parentOf.get(cur.id); p; p = parentOf.get(cur.id)) cur = p;
      return cur;
    };
    const nodes = pool.filter((i) => !parentOf.has(i.id));
    if (nodes.length < 2) return 0;
    const byId = new Map(this.store.list().map((i) => [i.id, i]));
    const poolIds = new Set(pool.map((i) => i.id));
    // connectors between items count as links between their top-level frames
    const links: Item[] = [];
    const seen = new Set<string>();
    for (const l of this.store.list()) {
      if (l.type !== "line" || !l.from || !l.to || !("id" in l.from) || !("id" in l.to)) continue;
      const a = byId.get(l.from.id),
        b = byId.get(l.to.id);
      if (!a || !b || !poolIds.has(a.id) || !poolIds.has(b.id)) continue;
      const ta = top(a),
        tb = top(b);
      if (ta.id === tb.id || seen.has(ta.id + ">" + tb.id)) continue;
      seen.add(ta.id + ">" + tb.id);
      links.push({ ...l, from: { id: ta.id }, to: { id: tb.id } });
    }
    const moved = layered(nodes, links, dir);
    const out: Item[] = [...moved];
    // move each frame's contents along with it
    for (const m of moved) {
      if (m.type !== "frame") continue;
      const o = byId.get(m.id)!;
      const dx = m.x - o.x,
        dy = m.y - o.y;
      if (!dx && !dy) continue;
      for (const it of this.store.list()) {
        if (it.id === m.id || it.type === "line") continue;
        if (inside(box(it), { x: o.x, y: o.y, w: o.w, h: o.h })) out.push(this.shifted(it, dx, dy));
      }
    }
    const direct = this.store.list().filter((l) => l.type === "line" && l.from && l.to && "id" in l.from && "id" in l.to && nodes.some((n) => n.id === (l.from as { id: string }).id) && nodes.some((n) => n.id === (l.to as { id: string }).id));
    this.store.pause();
    this.store.set(out);
    // connectors look best as elbows after a tidy
    this.store.set(direct.filter((l) => !l.route || l.route === "straight").map((l) => ({ ...l, route: "elbow" as const })));
    this.store.resume();
    this.redraw();
    return moved.length;
  }

  /** Locks or unlocks the selection. */
  setLock(on: boolean) {
    if (this.readonly) return;
    this.store.set(this.selected().map((i) => ({ ...i, lock: on || undefined })));
    this.redraw();
  }
  private moveSet(): Orig[] {
    const ids = new Set(this.sel);
    for (const id of this.sel) {
      const f = this.get(id);
      if (f?.type === "frame") {
        const fb = { x: f.x, y: f.y, w: f.w, h: f.h };
        for (const it of this.store.list()) if (it !== f && inside(bbox(it, this.get), fb)) ids.add(it.id);
      }
    }
    return [...ids]
      .map((id) => this.get(id))
      .filter((it): it is Item => !!it && !this.isLocked(it))
      .map((it) => ({ it }));
  }
  private shifted(it: Item, dx: number, dy: number): Item {
    if (it.type === "line") {
      const mv = (e: Item["from"]) => (e && "x" in e ? { x: r2(e.x + dx), y: r2(e.y + dy) } : e);
      return { ...it, from: mv(it.from), to: mv(it.to) };
    }
    return { ...it, x: r2(it.x + dx), y: r2(it.y + dy) };
  }

  /* ================= public actions ================= */

  setTool(t: Tool) {
    if (this.readonly && t !== "select" && t !== "hand" && t !== "laser" && !(this.commentOnly && t === "comment")) return;
    if (this.tool === "laser" && t !== "laser") this.onLaser?.(null);
    this.commitEdit();
    this.tool = t;
    this.cursor();
    this.redraw();
  }
  setOpts(patch: Partial<ToolOpts>) {
    this.opts = { ...this.opts, ...patch };
    this.redraw();
  }
  zoomAt(cx: number, cy: number, f: number) {
    const v = this.view,
      z = clampZ(v.z * f);
    const wx = (cx - v.x) / v.z,
      wy = (cy - v.y) / v.z;
    this.view = { z, x: cx - wx * z, y: cy - wy * z };
    this.redraw();
  }
  zoomCenter(f: number) {
    this.zoomAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2, f);
  }
  zoomTo(z: number) {
    this.zoomCenter(z / this.view.z);
  }
  fit(items = this.store.list()) {
    const W = this.canvas.clientWidth,
      H = this.canvas.clientHeight;
    const u = union(items, this.get);
    if (!u) {
      this.view = { x: W / 2, y: H / 2, z: 1 };
      return this.redraw();
    }
    const z = clampZ(Math.min((W - 160) / Math.max(u.w, 1), (H - 170) / Math.max(u.h, 1), 1.4));
    this.view = { z, x: 40 + W / 2 - (u.x + u.w / 2) * z, y: 10 + H / 2 - (u.y + u.h / 2) * z };
    this.redraw();
  }
  undo() {
    this.commitEdit();
    this.store.undo();
  }
  redo() {
    this.commitEdit();
    this.store.redo();
  }
  selected(): Item[] {
    return [...this.sel].map(this.get).filter(Boolean) as Item[];
  }
  /** Apply a change to every selected item (one undo step). */
  updateSelected(fn: (it: Item) => Partial<Item> | null) {
    if (this.readonly) return;
    const out: Item[] = [];
    for (const it of this.selected()) {
      const p = fn(it);
      if (p) out.push({ ...it, ...p });
    }
    this.store.set(out);
  }
  setColor(c: string) {
    this.updateSelected(() => ({ color: c }));
    if (this.selected().some((i) => i.type === "sticky")) this.opts.sticky = c;
  }
  setOpacity(op: number) {
    const v = Math.round(Math.max(0.05, Math.min(1, op)) * 100) / 100;
    this.updateSelected(() => ({ op: v >= 1 ? undefined : v }));
  }
  /** Start/stop grouping changes into one undo step (e.g. while dragging a slider). */
  beginChange() {
    this.store.pause();
  }
  endChange() {
    this.store.resume();
  }
  /**
   * Applies what the AI assistant produced, as a single undo step:
   * new items (placed beside existing content), edits to existing items, and deletions.
   */
  applyPlan(add: Item[], update: { id: string; patch: Partial<Item> }[], remove: string[]) {
    if (this.readonly) return { added: 0, updated: 0, removed: 0 };
    this.commitEdit();
    this.store.pause();
    let updated = 0;
    const ups: Item[] = [];
    for (const u of update) {
      const it = this.get(u.id);
      if (it) {
        ups.push({ ...it, ...u.patch });
        updated++;
      }
    }
    if (ups.length) this.store.set(ups);
    const gone = remove.filter((id) => this.get(id));
    if (gone.length) {
      this.sel = new Set(gone);
      this.del();
    }
    if (add.length) this.insertCentered(add);
    this.store.resume();
    this.redraw();
    return { added: add.length, updated, removed: gone.length };
  }
  /** Compact description of the board (or the selection) for the AI assistant. */
  describeForAI(limit = 250) {
    const sel = this.selected();
    const src = sel.length ? sel : this.store.list();
    const items = src.slice(0, limit).map((i) => {
      const o: Record<string, unknown> = { id: i.id, type: i.type === "shape" ? `shape:${i.shape}` : i.type };
      if (i.text) o.text = i.text.slice(0, 240);
      if (i.color && i.color !== "ink" && i.type !== "line") o.color = i.color;
      if (i.type === "line") {
        o.from = i.from && "id" in i.from ? i.from.id : undefined;
        o.to = i.to && "id" in i.to ? i.to.id : undefined;
      } else {
        o.x = Math.round(i.x);
        o.y = Math.round(i.y);
      }
      return o;
    });
    return { scope: sel.length ? "selection" : "board", total: src.length, items };
  }
  /** Adds an icon from the shape library at the centre of the view (or a point). */
  addIcon(name: string, d: string, at?: Pt) {
    if (this.readonly) return;
    const c = at ?? this.viewCenter();
    const it: Item = { id: uid(), type: "icon", z: this.zRange().max + 1, x: r2(c.x - 32), y: r2(c.y - 32), w: 64, h: 64, color: "ink", icon: name, d, text: "", fs: 14 };
    this.store.set([it]);
    this.sel = new Set([it.id]);
    this.setTool("select");
    return it;
  }
  /** Adds a recorded video card at the centre of the view. */
  addVideo(media: string, poster: string, w: number, h: number, dur: number, title: string) {
    if (this.readonly) return;
    const s = Math.min(1, 480 / Math.max(w, h));
    const c = this.viewCenter();
    const it: Item = { id: uid(), type: "video", z: this.zRange().max + 1, x: r2(c.x - (w * s) / 2), y: r2(c.y - (h * s) / 2), w: r2(w * s), h: r2(h * s), color: "none", media, src: poster, dur, text: title };
    this.store.set([it]);
    this.sel = new Set([it.id]);
    this.setTool("select");
  }
  /** Adds a shape of a given kind at the centre of the view. */
  addShape(kind: Item["shape"], at?: Pt) {
    if (this.readonly) return;
    const c = at ?? this.viewCenter();
    const it: Item = { id: uid(), type: "shape", shape: kind, z: this.zRange().max + 1, x: r2(c.x - 90), y: r2(c.y - 60), w: 180, h: 120, color: "#9fd3ff", text: "", fs: 16 };
    this.store.set([it]);
    this.sel = new Set([it.id]);
    this.setTool("select");
  }

  /* ---------- tables ---------- */
  tableOp(op: "addRow" | "addCol" | "delRow" | "delCol") {
    const t = this.single();
    if (!t || t.type !== "table" || this.readonly) return;
    this.commitEdit();
    const rows = (t.rows ?? [[""]]).map((r) => [...r]);
    const cw = [...(t.cw ?? rows[0].map(() => 1))];
    const at = this.cell?.id === t.id ? this.cell : { r: rows.length - 1, c: rows[0].length - 1 };
    const rh = t.h / rows.length,
      colW = t.w / cw.reduce((a, b) => a + b, 0);
    let { w, h } = t;
    if (op === "addRow") {
      rows.splice(at.r + 1, 0, Array(rows[0].length).fill(""));
      h += rh;
    } else if (op === "delRow" && rows.length > 1) {
      rows.splice(Math.max(1, at.r), 1);
      h -= rh;
    } else if (op === "addCol") {
      rows.forEach((r) => r.splice(at.c + 1, 0, ""));
      cw.splice(at.c + 1, 0, cw[at.c] ?? 1);
      w += (cw[at.c] ?? 1) * colW;
    } else if (op === "delCol" && rows[0].length > 1) {
      rows.forEach((r) => r.splice(at.c, 1));
      w -= cw[at.c] * colW;
      cw.splice(at.c, 1);
    } else return;
    this.store.set([{ ...t, rows, cw, w: r2(w), h: r2(h) }]);
    this.cell = { id: t.id, r: Math.min(at.r, rows.length - 1), c: Math.min(at.c, rows[0].length - 1) };
  }
  private editCell(t: Item, r: number, c: number) {
    if (this.readonly) return;
    this.cell = { id: t.id, r, c };
    this.editing = t.id;
    this.editingCell = [r, c];
    this.sel = new Set([t.id]);
    this.redraw();
    const v = this.view,
      z = v.z,
      b = cellBox(t, r, c),
      fs = t.fs || 14;
    const s = this.ed.style;
    Object.assign(s, {
      display: "block",
      left: b.x * z + v.x + "px",
      top: b.y * z + v.y + "px",
      width: b.w * z + "px",
      height: b.h * z + "px",
      fontSize: fs * z + "px",
      padding: `${4 * z}px ${8 * z}px`,
      paddingTop: 4 * z + "px",
      fontFamily: this.theme.font,
      fontWeight: r === 0 ? "600" : "400",
      background: "var(--ui)",
      textAlign: "left",
      color: "var(--ink)",
      overflow: "auto",
    });
    this.ed.placeholder = "";
    this.ed.dataset.c = "";
    this.ed.value = t.rows?.[r]?.[c] ?? "";
    this.ed.focus();
    this.ed.select();
  }

  /* ---------- board settings, search, presenting ---------- */
  setMeta(patch: Partial<BoardMeta>) {
    if (this.readonly) return;
    this.store.setMeta(patch);
    this.redraw();
  }
  /** Items whose text contains the query (case-insensitive), in reading order. */
  find(q: string): Item[] {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const text = (i: Item) => (i.type === "table" ? (i.rows ?? []).flat().join(" ") : `${i.text ?? ""} ${i.icon ?? ""}`).toLowerCase();
    return this.store
      .list()
      .filter((i) => text(i).includes(s))
      .sort((a, b) => a.y - b.y || a.x - b.x);
  }
  /** Zooms so a box fills the screen with some padding. */
  zoomToBox(b: Box, pad = 80, maxZ = 2) {
    const W = this.canvas.clientWidth,
      H = this.canvas.clientHeight;
    const z = clampZ(Math.min((W - pad * 2) / Math.max(b.w, 1), (H - pad * 2) / Math.max(b.h, 1), maxZ));
    this.view = { z, x: W / 2 - (b.x + b.w / 2) * z, y: H / 2 - (b.y + b.h / 2) * z };
    this.redraw();
  }
  focusItem(id: string) {
    const it = this.get(id);
    if (!it) return;
    this.sel = new Set([id]);
    const b = bbox(it, this.get);
    this.zoomToBox({ x: b.x - 200, y: b.y - 150, w: b.w + 400, h: b.h + 300 }, 40, Math.max(this.view.z, 1));
  }
  zoomToSelection() {
    const u = union(this.selected(), this.get);
    if (u) this.zoomToBox(u, 80, 2);
  }
  /** Frames in reading order (rows top to bottom, then left to right): the slides when presenting. */
  frames(): Item[] {
    const f = this.store.list().filter((i) => i.type === "frame");
    return f.sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
  }
  /** Ids of everything in the same group as an item (or just the item). */
  groupOf(it: Item): string[] {
    if (!it.g) return [it.id];
    return this.store
      .list()
      .filter((i) => i.g === it.g)
      .map((i) => i.id);
  }
  group() {
    const list = this.selected();
    if (list.length < 2 || this.readonly) return;
    const g = uid();
    this.store.set(list.map((i) => ({ ...i, g })));
  }
  ungroup() {
    if (this.readonly) return;
    this.store.set(this.selected().filter((i) => i.g).map((i) => ({ ...i, g: undefined })));
  }
  setAlign(ta: "l" | "c" | "r") {
    this.updateSelected((i) => (i.text !== undefined && i.type !== "line" ? { ta } : null));
  }
  rotate(by: number) {
    this.updateSelected((i) => (i.type === "line" || this.isLocked(i) ? null : { rot: ((((i.rot ?? 0) + by) % 360) + 360) % 360 || undefined }));
  }
  /** Toggles my vote on an item in the running voting session. */
  castVote(id: string) {
    const meta = this.store.getMeta();
    const v = meta.vote;
    if (!v?.active) return;
    const mine = v.votes[this.meId] ?? [];
    let next: string[];
    if (mine.includes(id)) next = mine.filter((x) => x !== id);
    else if (mine.length < v.per) next = [...mine, id];
    else return;
    this.store.setMeta({ vote: { ...v, votes: { ...v.votes, [this.meId]: next } } });
    this.redraw();
  }
  /** Vote totals per item. */
  voteCounts(): Map<string, number> {
    const m = new Map<string, number>();
    const v = this.store.getMeta().vote;
    if (!v) return m;
    for (const ids of Object.values(v.votes)) for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }
  selectAll() {
    this.sel = new Set(this.store.list().map((i) => i.id));
    this.redraw();
  }
  clearSelection() {
    this.sel.clear();
    this.cell = null;
    this.redraw();
  }

  fontSize(up: boolean) {
    this.updateSelected((i) => (i.fs ? { fs: Math.max(8, Math.min(120, Math.round((i.fs || 16) * (up ? 1.2 : 1 / 1.2)))) } : null));
  }
  toFront() {
    const { max } = this.zRange();
    this.store.set(this.selected().sort((a, b) => a.z - b.z).map((i, k) => ({ ...i, z: max + 1 + k })));
  }
  toBack() {
    const { min } = this.zRange();
    const list = this.selected().sort((a, b) => a.z - b.z);
    this.store.set(list.map((i, k) => ({ ...i, z: min - list.length + k })));
  }
  del() {
    if (this.readonly || !this.sel.size) return;
    const gone = new Set([...this.sel].filter((id) => {
      const it = this.get(id);
      return it && !this.isLocked(it);
    }));
    for (const l of this.store.list())
      if (l.type === "line" && ((l.from && "id" in l.from && gone.has(l.from.id)) || (l.to && "id" in l.to && gone.has(l.to.id)))) gone.add(l.id);
    this.store.remove([...gone]);
    this.sel.clear();
  }
  /** Selected items plus connectors between them. */
  private picked() {
    const out = this.selected();
    for (const l of this.store.list())
      if (l.type === "line" && !this.sel.has(l.id) && l.from && "id" in l.from && this.sel.has(l.from.id) && l.to && "id" in l.to && this.sel.has(l.to.id)) out.push(l);
    return out;
  }
  /**
   * Adds copies of items with fresh ids, keeping links between them.
   * `at` = where the copies' top-left goes; otherwise they shift by `d`.
   */
  insertItems(list: Item[], opts: { d?: number; at?: Pt; select?: boolean } = {}) {
    if (this.readonly || !list.length) return [] as Item[];
    const map: Record<string, string> = {};
    const gmap: Record<string, string> = {};
    const out = list.map((it) => {
      const c = structuredClone(it);
      map[it.id] = c.id = uid();
      if (c.g) c.g = gmap[c.g] ??= uid();
      return c;
    });
    let dx = opts.d ?? 0,
      dy = opts.d ?? 0;
    if (opts.at) {
      const u = union(list, (id) => list.find((i) => i.id === id));
      if (u) {
        dx = opts.at.x - u.x;
        dy = opts.at.y - u.y;
      }
    }
    // links between copied items point at the copies
    for (const c of out) if (c.link?.startsWith("#") && map[c.link.slice(1)]) c.link = `#${map[c.link.slice(1)]}`;
    let { max } = this.zRange();
    const re = (e: Item["from"]) => (e && "id" in e ? { ...e, id: map[e.id] ?? e.id } : e ? { x: e.x + dx, y: e.y + dy } : e);
    for (const c of out.sort((a, b) => a.z - b.z)) {
      c.z = ++max;
      if (c.type === "line") {
        c.from = re(c.from);
        c.to = re(c.to);
      } else {
        c.x = r2(c.x + dx);
        c.y = r2(c.y + dy);
      }
    }
    this.store.set(out);
    if (opts.select !== false) this.sel = new Set(out.map((c) => c.id));
    this.redraw();
    return out;
  }
  /** Inserts items centred in the current view and zooms to them. */
  insertCentered(list: Item[]) {
    const u = union(list, (id) => list.find((i) => i.id === id));
    if (!u) return;
    const c = this.viewCenter();
    let at = { x: c.x - u.w / 2, y: c.y - u.h / 2 };
    // don't drop on top of existing content: go to the right of it instead
    const target = { ...at, w: u.w, h: u.h };
    const existing = this.store.list();
    if (existing.some((i) => intersects(bbox(i, this.get), target))) {
      const all = union(existing, this.get)!;
      at = { x: all.x + all.w + 160, y: all.y };
    }
    const out = this.insertItems(list, { at });
    this.setTool("select");
    const W = this.canvas.clientWidth,
      H = this.canvas.clientHeight;
    const nb = union(out, this.get)!;
    const onScreen = nb.x * this.view.z + this.view.x >= 0 && (nb.x + nb.w) * this.view.z + this.view.x <= W && nb.y * this.view.z + this.view.y >= 0 && (nb.y + nb.h) * this.view.z + this.view.y <= H;
    if (!onScreen) this.fit(out);
  }
  duplicate() {
    this.insertItems(this.picked(), { d: 24 });
  }
  copy() {
    if (this.sel.size) {
      this.clip = structuredClone(this.picked());
      this.pasteN = 0;
    }
  }
  paste() {
    if (this.clip) this.insertItems(this.clip, { d: 24 * ++this.pasteN });
  }
  /** Adds an image at the centre of the view, at most 480 units on its long side. */
  addImage(src: string, natW: number, natH: number, at?: Pt) {
    if (this.readonly) return;
    const s = Math.min(1, 480 / Math.max(natW, natH));
    const w = r2(natW * s),
      h = r2(natH * s);
    const c = at ?? this.viewCenter();
    const it: Item = { id: uid(), type: "image", z: this.zRange().max + 1, x: r2(c.x - w / 2), y: r2(c.y - h / 2), w, h, color: "none", src };
    this.store.set([it]);
    this.sel = new Set([it.id]);
    this.setTool("select");
  }
  /** Replace the whole board (import). One undo step. */
  replaceAll(items: Item[]) {
    if (this.readonly) return;
    this.store.pause();
    this.store.remove(this.store.list().map((i) => i.id));
    this.store.set(items);
    this.store.resume();
    this.sel.clear();
    this.fit(items);
  }

  /* ================= mind maps ================= */

  private mindParent(node: Item): Item | undefined {
    for (const l of this.store.list())
      if (l.type === "line" && l.to && "id" in l.to && l.to.id === node.id && l.from && "id" in l.from) {
        const p = this.get(l.from.id);
        if (p?.type === "mind") return p;
      }
  }
  private mindChildren(node: Item): Item[] {
    const out: Item[] = [];
    for (const l of this.store.list())
      if (l.type === "line" && l.from && "id" in l.from && l.from.id === node.id && l.to && "id" in l.to) {
        const c = this.get(l.to.id);
        if (c?.type === "mind") out.push(c);
      }
    return out;
  }
  /** Tab: add a child to the right of `node`. */
  mindChild(node: Item) {
    if (this.readonly) return;
    const kids = this.mindChildren(node);
    const below = kids.reduce((m, k) => Math.max(m, k.y + k.h), -Infinity);
    const [w, h] = DEFAULT_SIZE.mind;
    const x = node.x + node.w + 90,
      y = kids.length ? below + 22 : node.y + node.h / 2 - h / 2;
    const { max } = this.zRange();
    const child: Item = { id: uid(), type: "mind", z: max + 2, x: r2(x), y: r2(y), w, h, text: "", fs: 16, color: kids[0]?.color ?? node.color };
    const link: Item = { id: uid(), type: "line", z: max + 1, x: 0, y: 0, w: 1, h: 1, from: { id: node.id }, to: { id: child.id }, route: "curve", arrows: "none", color: "ink", sw: 2 };
    this.store.set([link, child]);
    this.edit(child);
  }
  /** Enter while editing: add a sibling under `node` (a child if it's the root). */
  mindSibling(node: Item) {
    const parent = this.mindParent(node);
    if (parent) this.mindChild(parent);
    else this.mindChild(node);
  }

  /* ================= text editing ================= */

  edit(it: Item | undefined) {
    if (!it || (this.readonly && !(this.commentOnly && it.type === "comment")) || !TEXT_TYPES.has(it.type)) return;
    if (it.type === "table") {
      const c = this.cell?.id === it.id ? this.cell : { r: 0, c: 0 };
      return this.editCell(it, c.r, c.c);
    }
    this.editing = it.id;
    this.sel = new Set([it.id]);
    this.redraw();
    const v = this.view,
      z = v.z,
      fr = it.type === "frame",
      cm = it.type === "comment";
    const ln = it.type === "line",
      ic = it.type === "icon";
    const mid = ln ? midpoint(lineGeom(it, this.get).pts) : null;
    const box = ic ? { x: it.x + it.w / 2 - 90, y: it.y + it.h + 4, w: 180, h: 30 } : mid ? { x: mid.x - 90, y: mid.y - 16, w: 180, h: 32 } : cm ? { x: it.x + it.w + 10, y: it.y, w: 240, h: 110 } : fr ? { x: it.x, y: it.y - 32, w: it.w, h: 30 } : textBox(it);
    const fs = fr ? 15 : cm ? 14 : ln ? 13 : ic ? it.fs || 14 : it.fs || 16,
      pad = fr ? 2 : it.type === "text" ? 4 : cm ? 10 : ln ? 6 : 12;
    const s = this.ed.style;
    s.display = "block";
    s.left = box.x * z + v.x + "px";
    s.top = box.y * z + v.y + "px";
    s.width = box.w * z + "px";
    s.height = box.h * z + "px";
    s.fontSize = fs * z + "px";
    s.padding = pad * z + "px";
    s.fontFamily = this.theme.font;
    s.background = cm || ln || ic ? "var(--ui)" : "transparent";
    s.fontWeight = "400";
    s.textAlign = it.ta === "l" ? "left" : it.ta === "r" ? "right" : it.ta === "c" ? "center" : fr || cm || it.type === "text" ? "left" : "center";
    s.color = it.type === "text" ? fillOf(it.color, this.theme) : fr ? this.theme.mute : cm || ln || ic ? "var(--ink)" : textOn(it.color, this.theme, it.op ?? 1);
    s.overflow = cm ? "auto" : "hidden";
    this.ed.placeholder = ln || ic ? "Label" : cm ? "Write a comment…" : it.type === "mind" ? "Idea  (Enter: sibling, Tab: child)" : "";
    Object.assign(this.ed.dataset, { c: fr || cm || ln || ic || it.type === "text" ? "" : "1", pad, fs, h: box.h });
    this.ed.value = it.text || "";
    this.vcenter();
    this.ed.focus();
    this.ed.select();
  }
  private vcenter() {
    const d = this.ed.dataset;
    if (!d.c) return;
    const lines = this.ed.value.split("\n").length;
    this.ed.style.paddingTop = Math.max(+d.pad!, (+d.h! - lines * +d.fs! * 1.3) / 2) * this.view.z + "px";
  }
  private edKey(e: KeyboardEvent) {
    e.stopPropagation();
    const it = this.editing ? this.get(this.editing) : undefined;
    if (it?.type === "table" && this.editingCell && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
      e.preventDefault();
      const [r, c] = this.editingCell;
      this.commitEdit();
      let t = this.get(it.id)!;
      const R = t.rows!.length,
        C = t.rows![0].length;
      let nr = r,
        nc = c;
      if (e.key === "Enter") nr = r + 1;
      else if (e.shiftKey) {
        nc = c - 1;
        if (nc < 0) {
          nc = C - 1;
          nr = Math.max(0, r - 1);
        }
      } else {
        nc = c + 1;
        if (nc >= C) {
          nc = 0;
          nr = r + 1;
        }
      }
      if (nr >= R) {
        this.cell = { id: t.id, r: R - 1, c };
        this.tableOp("addRow");
        t = this.get(it.id)!;
      }
      return this.editCell(t, nr, nc);
    }
    if (it?.type === "mind" && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
      e.preventDefault();
      this.commitEdit();
      const fresh = this.get(it.id);
      if (fresh) e.key === "Tab" ? this.mindChild(fresh) : this.mindSibling(fresh);
      return;
    }
    if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      this.ed.blur();
    }
  }
  commitEdit() {
    if (!this.editing) return;
    const it = this.get(this.editing);
    this.editing = null;
    this.ed.style.display = "none";
    if (this.editingCell) {
      const [r, c] = this.editingCell;
      this.editingCell = null;
      if (it?.type === "table" && it.rows?.[r] && it.rows[r][c] !== this.ed.value) {
        const rows = it.rows.map((row) => [...row]);
        rows[r][c] = this.ed.value;
        this.store.set([{ ...it, rows }]);
      }
      return this.redraw();
    }
    if (it) {
      const empty = !this.ed.value.trim();
      if ((it.type === "text" || it.type === "comment") && empty) {
        this.store.remove([it.id]);
        this.sel.delete(it.id);
      } else if (this.ed.value !== (it.text ?? "")) {
        this.store.set([{ ...it, text: this.ed.value, rich: undefined }]);
        if (it.type === "comment" && !it.text) this.onComment?.({ ...it, text: this.ed.value });
      }
    }
    this.redraw();
  }
  /** Called when a new comment is written on the board. */
  onComment?: (it: Item) => void;

  /* ================= pointer ================= */

  /** A stylus has been used: from then on fingers move the view and never draw (palm rejection). */
  private penSeen = false;
  private lastTap: { t: number; x: number; y: number } | null = null;
  private down(e: PointerEvent) {
    if (e.pointerType === "pen") this.penSeen = true;
    // finger double-tap = double-click (edit text, open a video…)
    if (e.pointerType === "touch") {
      const now = performance.now();
      const lt = this.lastTap;
      this.lastTap = { t: now, x: e.clientX, y: e.clientY };
      if (lt && now - lt.t < 320 && Math.hypot(lt.x - e.clientX, lt.y - e.clientY) < 24 && this.ptrs.size === 0) {
        this.lastTap = null;
        return this.dbl(e);
      }
    }
    if (this.editing) this.commitEdit();
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {}
    if (this.ptrs.size === 2) {
      this.endDrag();
      const [p, q] = [...this.ptrs.values()];
      this.act = { k: "pinch", d: Math.hypot(p.x - q.x, p.y - q.y) || 1, m: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, v: { ...this.view } };
      return this.redraw();
    }
    if (this.ptrs.size > 2) return;
    const p = this.pt(e);
    const fingerPans =
      e.pointerType === "touch" &&
      ((this.penSeen && this.tool !== "select") || (this.tool === "select" && !hitTest(this.store.list(), p, this.get, this.view.z, undefined, this.prefs.precise)));
    if (e.button === 1 || this.space || this.tool === "hand" || fingerPans) {
      e.preventDefault();
      this.act = { k: "pan", sx: e.clientX, sy: e.clientY, v: { ...this.view } };
      return this.cursor();
    }
    if (e.button !== 0) return;
    const list = this.store.list();

    if (this.tool === "select") {
      const one = this.single();
      if (one && one.type !== "line" && one.type !== "comment" && !one.rot && !this.readonly && !this.isLocked(one)) {
        const tol = 9 / this.view.z;
        const c = this.corners(one).find(([, x, y]) => Math.abs(p.x - x) < tol && Math.abs(p.y - y) < tol);
        if (c) {
          this.act = { k: "resize", h: c[0], o: { ...one }, started: false };
          return;
        }
      }
      const hit = hitTest(list, p, this.get, this.view.z, undefined, this.prefs.precise);
      if (hit?.link && (this.linkMode || e.ctrlKey || e.metaKey)) return this.onLink?.(hit.link);
      if (this.linkMode) return;
      const vote = this.store.getMeta().vote;
      if (vote?.active && hit && hit.type !== "frame" && hit.type !== "line") return this.castVote(hit.id);
      if (hit?.type === "table") {
        const cell = tableCell(hit, p);
        if (cell) this.cell = { id: hit.id, r: cell[0], c: cell[1] };
      } else this.cell = null;
      if (hit) {
        const members = this.groupOf(hit);
        if (e.shiftKey) {
          const on = this.sel.has(hit.id);
          for (const m of members) on ? this.sel.delete(m) : this.sel.add(m);
        } else if (!this.sel.has(hit.id)) this.sel = new Set(members);
        // dragging from a locked item draws a selection box instead of moving it
        if (!this.readonly) this.act = this.isLocked(hit) ? { k: "marq", p, q: p, base: new Set() } : { k: "move", p, o: this.moveSet(), started: false };
        return this.redraw();
      }
      if (!e.shiftKey) this.sel.clear();
      this.act = { k: "marq", p, q: p, base: new Set(this.sel) };
      return this.redraw();
    }
    if (this.tool === "laser") return;
    if (this.readonly && !(this.commentOnly && this.tool === "comment")) return;
    switch (this.tool) {
      case "pen":
      case "highlighter":
        this.act = { k: "pen", pts: [[p.x, p.y]], hl: this.tool === "highlighter", ...(e.pointerType === "pen" && e.pressure > 0 && !this.tool.startsWith("high") ? { pr: [e.pressure] } : {}) };
        return;
      case "eraser":
        this.act = { k: "erase", started: false };
        return this.eraseAt(p);
      case "line": {
        const hit = hitTest(list, p, this.get, this.view.z, (i) => i.type !== "line");
        this.act = { k: "line", from: hit ? { id: hit.id } : { x: p.x, y: p.y }, to: { x: p.x, y: p.y } };
        return;
      }
    }
    this.act = { k: "make", p, q: p };
  }

  private eraseAt(p: Pt) {
    const a = this.act;
    if (a?.k !== "erase") return;
    const hit = hitTest(this.store.list(), p, this.get, this.view.z / 1.5, (i) => i.type === "path");
    if (!hit) return;
    if (!a.started) {
      a.started = true;
      this.store.pause();
    }
    this.store.remove([hit.id]);
  }

  private move(e: PointerEvent) {
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = this.pt(e);
    this.onPresence?.(p, [...this.sel]);
    if (this.tool === "laser") {
      this.laser.push({ x: p.x, y: p.y, t: performance.now() });
      if (this.laser.length > 40) this.laser.shift();
      this.onLaser?.(this.laser.slice(-14).map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) })));
      this.redraw();
    }
    const a = this.act;
    if (!a) return;
    const v = this.view;
    switch (a.k) {
      case "pinch": {
        const [s, t] = [...this.ptrs.values()];
        if (!t) return;
        const r = this.canvas.getBoundingClientRect();
        const d = Math.hypot(s.x - t.x, s.y - t.y),
          m = { x: (s.x + t.x) / 2 - r.left, y: (s.y + t.y) / 2 - r.top },
          z = clampZ((a.v.z * d) / a.d);
        const wx = (a.m.x - r.left - a.v.x) / a.v.z,
          wy = (a.m.y - r.top - a.v.y) / a.v.z;
        this.view = { z, x: m.x - wx * z, y: m.y - wy * z };
        return this.redraw();
      }
      case "pan":
        this.view = { ...v, x: a.v.x + e.clientX - a.sx, y: a.v.y + e.clientY - a.sy };
        return this.redraw();
      case "move": {
        let dx = p.x - a.p.x,
          dy = p.y - a.p.y;
        if (!a.started) {
          if (Math.hypot(dx, dy) * v.z < 3) return;
          a.started = true;
          this.store.pause();
          this.prepareSnap(a);
        }
        this.guides = {};
        if (a.box && !e.altKey) {
          const tol = 6 / v.z;
          const b = { x: a.box.x + dx, y: a.box.y + dy, w: a.box.w, h: a.box.h };
          const best = (mine: number[], theirs: number[]) => {
            let d = Infinity,
              at: number | undefined;
            for (const m of mine)
              for (const t of theirs)
                if (Math.abs(t - m) < Math.abs(d) && Math.abs(t - m) <= tol) {
                  d = t - m;
                  at = t;
                }
            return { d: at === undefined ? 0 : d, at };
          };
          if (this.prefs.snap && a.targets) {
            const sx = best([b.x, b.x + b.w / 2, b.x + b.w], a.targets.xs),
              sy = best([b.y, b.y + b.h / 2, b.y + b.h], a.targets.ys);
            dx += sx.d;
            dy += sy.d;
            this.guides = { x: sx.at, y: sy.at };
          }
          if (this.prefs.gridSnap) {
            if (this.guides.x === undefined) dx += Math.round((a.box.x + dx) / 24) * 24 - (a.box.x + dx);
            if (this.guides.y === undefined) dy += Math.round((a.box.y + dy) / 24) * 24 - (a.box.y + dy);
          }
        }
        this.store.set(a.o.map((o) => this.shifted(o.it, dx, dy)));
        return;
      }
      case "resize": {
        if (!a.started) {
          a.started = true;
          this.store.pause();
        }
        const o = a.o,
          m = 16;
        let x1 = o.x,
          y1 = o.y,
          x2 = o.x + o.w,
          y2 = o.y + o.h;
        if (a.h.includes("w")) x1 = Math.min(p.x, x2 - m);
        if (a.h.includes("e")) x2 = Math.max(p.x, x1 + m);
        if (a.h.includes("n")) y1 = Math.min(p.y, y2 - m);
        if (a.h.includes("s")) y2 = Math.max(p.y, y1 + m);
        if (e.shiftKey || o.type === "sticky" || o.type === "image") {
          const ratio = o.w / o.h,
            w = x2 - x1,
            h = y2 - y1;
          if (w / h > ratio) {
            const nw = h * ratio;
            if (a.h.includes("w")) x1 = x2 - nw;
            else x2 = x1 + nw;
          } else {
            const nh = w / ratio;
            if (a.h.includes("n")) y1 = y2 - nh;
            else y2 = y1 + nh;
          }
        }
        this.store.set([{ ...o, x: r2(x1), y: r2(y1), w: r2(x2 - x1), h: r2(y2 - y1) }]);
        return;
      }
      case "marq": {
        a.q = p;
        const r = rectOf(a.p, p);
        this.sel = new Set(a.base);
        if (Math.abs(p.x - a.p.x) + Math.abs(p.y - a.p.y) < 4 / this.view.z) return;
        for (const it of this.store.list()) {
          if (this.isLocked(it)) continue;
          const b = bbox(it, this.get);
          if (it.type === "frame" ? inside(b, r) : intersects(b, r)) this.sel.add(it.id);
        }
        return this.redraw();
      }
      case "pen":
        a.pts.push([p.x, p.y]);
        if (a.pr) a.pr.push(e.pressure || 0.5);
        return this.redraw();
      case "erase":
        return this.eraseAt(p);
      case "line": {
        const hit = hitTest(this.store.list(), p, this.get, v.z, (i) => i.type !== "line");
        const fromId = a.from && "id" in a.from ? a.from.id : null;
        a.to = hit && hit.id !== fromId ? { id: hit.id } : { x: p.x, y: p.y };
        return this.redraw();
      }
      case "make":
        a.q = p;
        return this.redraw();
    }
  }

  /** Edges and centres of nearby items that a dragged selection can line up with. */
  private prepareSnap(a: Extract<Act, { k: "move" }>) {
    const moving = new Set(a.o.map((o) => o.it.id));
    const boxes = a.o.filter((o) => o.it.type !== "line").map((o) => o.it);
    a.box = union(boxes, this.get) ?? undefined;
    if (!a.box) return;
    const W = this.canvas.clientWidth / this.view.z,
      H = this.canvas.clientHeight / this.view.z;
    const vis = { x: -this.view.x / this.view.z - W / 2, y: -this.view.y / this.view.z - H / 2, w: W * 2, h: H * 2 };
    const xs: number[] = [],
      ys: number[] = [];
    for (const it of this.store.list()) {
      if (moving.has(it.id) || it.type === "line" || it.type === "path") continue;
      const b = { x: it.x, y: it.y, w: it.w, h: it.h };
      if (!intersects(b, vis)) continue;
      xs.push(b.x, b.x + b.w / 2, b.x + b.w);
      ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    }
    a.targets = { xs, ys };
  }

  private endDrag() {
    const a = this.act;
    if ((a?.k === "move" || a?.k === "resize" || a?.k === "erase") && a.started) this.store.resume();
    this.act = null;
    this.guides = {};
  }

  private up(e: PointerEvent) {
    this.ptrs.delete(e.pointerId);
    const a = this.act;
    if (!a) return;
    if (a.k === "pinch") {
      const rest = [...this.ptrs.values()][0];
      this.act = rest ? { k: "pan", sx: rest.x, sy: rest.y, v: { ...this.view } } : null;
      return;
    }
    this.endDrag();
    this.cursor();
    const { max, min } = this.zRange();
    if (a.k === "pen" && a.pts.length > 1) {
      const o = a.hl ? this.opts.highlighter : this.opts.pen;
      const xs = a.pts.map((q) => q[0]),
        ys = a.pts.map((q) => q[1]);
      const x = Math.min(...xs),
        y = Math.min(...ys),
        w = Math.max(1, Math.max(...xs) - x),
        h = Math.max(1, Math.max(...ys) - y);
      // drop points closer than 1.5 screen pixels to keep strokes light
      const pts: [number, number][] = [];
      const pr: number[] = [];
      let last: [number, number] | null = null;
      a.pts.forEach((q, i) => {
        if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) * this.view.z < 1.5) return;
        pts.push([r2(q[0] - x), r2(q[1] - y)]);
        if (a.pr) pr.push(Math.round((a.pr[i] ?? 0.5) * 100) / 100);
        last = q;
      });
      const stroke: Item = { id: uid(), type: "path", z: max + 1, x: r2(x), y: r2(y), w: r2(w), h: r2(h), w0: r2(w), h0: r2(h), pts, color: o.color, sw: o.width, ...(a.pr ? { pr } : {}) };
      if (a.hl) stroke.op = 0.35;
      this.store.set([stroke]);
    }
    if (a.k === "line") {
      const g = lineGeom({ ...a, route: "straight" }, this.get).pts;
      if ((a.to && "id" in a.to) || Math.hypot(g[0].x - g[1].x, g[0].y - g[1].y) * this.view.z > 12) {
        const l: Item = { id: uid(), type: "line", z: max + 1, x: 0, y: 0, w: 1, h: 1, from: a.from, to: a.to, color: "ink", route: this.opts.line.route, arrows: this.opts.line.arrows };
        this.store.set([l]);
        this.sel = new Set([l.id]);
        this.setTool("select");
      }
    }
    if (a.k === "make") this.make(a.p, a.q, this.tool, max, min);
    this.redraw();
  }

  private make(p: Pt, q: Pt, T: Tool, max: number, min: number) {
    let def = DEFAULT_SIZE[T];
    if (!def) return;
    if (T === "frame" && this.opts.frame) def = this.opts.frame;
    let { x, y, w, h } = rectOf(p, q);
    if (w * this.view.z < 10 || h * this.view.z < 10 || T === "comment") {
      [w, h] = def;
      x = p.x - (T === "text" ? 4 : T === "comment" ? 0 : w / 2);
      y = p.y - (T === "comment" ? h : h / 2);
    }
    const color: Record<string, string> = { sticky: this.opts.sticky, shape: "#9fd3ff", text: "ink", frame: "#ffffff", comment: "#ffd23f", mind: "#ffffff" };
    const it: Item = {
      id: uid(),
      type: T as Item["type"],
      z: T === "frame" ? min - 1 : max + 1,
      x: r2(x),
      y: r2(y),
      w: r2(w),
      h: r2(h),
      text: T === "frame" ? (this.opts.frame ? FRAME_NAME(this.opts.frame) : "Frame") : "",
      fs: T === "text" ? 20 : T === "mind" ? 18 : 16,
      color: color[T] ?? "ink",
    };
    if (T === "shape") it.shape = this.opts.shape;
    if (T === "comment") {
      it.author = this.me;
      it.at = Date.now();
    }
    this.store.set([it]);
    this.sel = new Set([it.id]);
    this.setTool("select");
    if (T !== "frame") this.edit(it);
  }

  private dbl(e: MouseEvent) {
    const p = this.pt(e);
    const hit = hitTest(this.store.list(), p, this.get, this.view.z, undefined, this.prefs.precise);
    if (hit?.type === "table") {
      const c = tableCell(hit, p);
      if (c) return this.editCell(hit, c[0], c[1]);
    }
    if (hit?.type === "video") return this.onPlay?.(hit);
    if (hit && this.isLocked(hit)) return;
    if (hit) return this.edit(hit);
    if (this.tool === "select" && !this.readonly) {
      const { max, min } = this.zRange();
      this.make(p, p, "sticky", max, min);
    }
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    if (this.editing) this.commitEdit();
    const r = this.canvas.getBoundingClientRect();
    const guess = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
    const mouse = this.prefs.wheel === "zoom" ? true : this.prefs.wheel === "pan" ? false : guess;
    if (e.ctrlKey || e.metaKey || mouse) {
      const d = Math.max(-60, Math.min(60, e.deltaY));
      this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-d * (e.ctrlKey && !mouse ? 0.012 : 0.0016)));
    } else {
      this.view = { ...this.view, x: this.view.x - e.deltaX, y: this.view.y - e.deltaY };
      this.redraw();
    }
  }

  /* ================= keyboard ================= */

  private key(e: KeyboardEvent) {
    const tgt = e.target as HTMLElement;
    if (!this.keysEnabled || tgt.closest?.("input,textarea,select,[contenteditable]")) return;
    const m = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase();
    if (k === " ") {
      e.preventDefault();
      if (!this.space) {
        this.space = true;
        this.cursor();
      }
      return;
    }
    if (m && k === "z") return e.preventDefault(), e.shiftKey ? this.redo() : this.undo();
    if (m && k === "y") return e.preventDefault(), this.redo();
    if (m && k === "d") return e.preventDefault(), this.duplicate();
    if (m && k === "g") return e.preventDefault(), e.shiftKey ? this.ungroup() : this.group();
    if (m && e.shiftKey && k === "l") return e.preventDefault(), this.setLock(!this.selected().every((i) => this.isLocked(i)));
    if (m && k === "c") return this.copy();
    if (m && k === "v") return this.paste();
    if (m && k === "a") {
      e.preventDefault();
      this.sel = new Set(this.store.list().map((i) => i.id));
      return this.redraw();
    }
    if (m) return;
    const one = this.single();
    if (k === "tab" && one?.type === "mind" && !this.readonly) return e.preventDefault(), this.mindChild(one);
    if (k === "delete" || k === "backspace") return e.preventDefault(), this.del();
    if (k === "escape") {
      this.sel.clear();
      this.setTool("select");
      return this.redraw();
    }
    if (k === "enter" && one) return e.preventDefault(), this.edit(one);
    if (k.startsWith("arrow") && this.sel.size && !this.readonly) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      const dx = k === "arrowleft" ? -d : k === "arrowright" ? d : 0,
        dy = k === "arrowup" ? -d : k === "arrowdown" ? d : 0;
      this.store.set(this.moveSet().map((o) => this.shifted(o.it, dx, dy)));
      return;
    }
    if (e.code === "Digit1" && e.shiftKey) return this.fit();
    if (e.code === "Digit2" && e.shiftKey) return this.zoomToSelection();
    if (!this.prefs.singleKeys || e.shiftKey || e.altKey) return;
    if (k === "+" || k === "=") return this.zoomCenter(1.2);
    if (k === "-" || k === "_") return this.zoomCenter(1 / 1.2);
    const tools: Record<string, Tool> = {
      v: "select",
      h: "hand",
      n: "sticky",
      t: "text",
      s: "shape",
      r: "shape",
      c: "line",
      l: "line",
      p: "pen",
      i: "highlighter",
      e: "eraser",
      f: "frame",
      m: "mind",
      k: "comment",
      g: "laser",
    };
    if (tools[k]) this.setTool(tools[k]);
  }
}

function FRAME_NAME([w, h]: [number, number]) {
  return `Frame ${w}×${h}`;
}

function rectOf(a: Pt, b: Pt): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}
