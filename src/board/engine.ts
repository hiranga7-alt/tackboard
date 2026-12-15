import { arrow, bbox, drawItem, ends, hitTest, inside, intersects, textOn, union, fillOf } from "./draw";
import type { Store } from "./store";
import type { Box, Item, OtherUser, Pt, Theme, Tool } from "./types";
import { LIGHT_THEME } from "./types";

export interface UIState {
  tool: Tool;
  selCount: number;
  selColor: string | null;
  hasText: boolean;
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  editing: boolean;
  /** Screen rectangle of the selection, for placing the context toolbar. */
  selRect: Box | null;
  busy: boolean;
}

type Orig = { it: Item };
type Act =
  | { k: "pan"; sx: number; sy: number; v: View }
  | { k: "pinch"; d: number; m: Pt; v: View }
  | { k: "move"; p: Pt; o: Orig[]; started: boolean }
  | { k: "resize"; h: string; o: Item; started: boolean }
  | { k: "marq"; p: Pt; q: Pt; base: Set<string> }
  | { k: "pen"; pts: [number, number][] }
  | { k: "line"; from: Item["from"]; to: Item["to"] }
  | { k: "make"; p: Pt; q: Pt };
type View = { x: number; y: number; z: number };

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
const r2 = (x: number) => Math.round(x * 100) / 100;
const clampZ = (z: number) => Math.min(4, Math.max(0.05, z));
const DEFAULT_SIZE: Record<string, [number, number]> = { sticky: [160, 160], rect: [180, 110], ellipse: [170, 120], text: [240, 40], frame: [640, 420] };

export class BoardEngine {
  view: View = { x: 0, y: 0, z: 1 };
  tool: Tool = "select";
  sel = new Set<string>();
  editing: string | null = null;
  others: OtherUser[] = [];
  keysEnabled = true;
  stickyColor = "#ffe066";

  onUI?: (s: UIState) => void;
  /** cursor undefined = unchanged, null = off the board */
  onPresence?: (cursor: Pt | null | undefined, sel: string[]) => void;
  onChange?: () => void;
  onView?: (v: View) => void;

  private ctx: CanvasRenderingContext2D;
  private theme: Theme = LIGHT_THEME;
  private act: Act | null = null;
  private raf = 0;
  private ptrs = new Map<number, Pt>();
  private clip: Item[] | null = null;
  private pasteN = 0;
  private space = false;
  private lastUI = "";
  private lastSelKey = "";
  private cleanups: (() => void)[] = [];
  private get = (id: string) => this.store.get(id);

  constructor(
    private wrap: HTMLElement,
    private canvas: HTMLCanvasElement,
    private ed: HTMLTextAreaElement,
    public store: Store,
    public readonly: boolean,
  ) {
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
    on(this.ed, "keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        this.ed.blur();
      }
    });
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
    const off = this.store.subscribe(() => {
      for (const id of [...this.sel]) if (!this.get(id)) this.sel.delete(id);
      this.redraw();
      this.onChange?.();
    });
    this.cleanups.push(() => void off());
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
    const cs = getComputedStyle(this.wrap);
    const v = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
    this.theme = {
      ink: v("--ink", LIGHT_THEME.ink),
      bg: v("--bg", LIGHT_THEME.bg),
      frame: v("--frame", LIGHT_THEME.frame),
      line: v("--line", LIGHT_THEME.line),
      mute: v("--mute", LIGHT_THEME.mute),
      acc: v("--acc", LIGHT_THEME.acc),
      font: getComputedStyle(document.body).fontFamily || LIGHT_THEME.font,
    };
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
    if (!this.raf) this.raf = requestAnimationFrame(() => {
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

    // dot grid is a CSS background, so it costs nothing to draw
    let step = 24 * v.z;
    while (step < 12) step *= 2;
    this.wrap.style.backgroundSize = `${step}px ${step}px`;
    this.wrap.style.backgroundPosition = `${v.x}px ${v.y}px`;

    ctx.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * v.x, dpr * v.y);
    const vis = { x: -v.x / v.z, y: -v.y / v.z, w: W / v.z, h: H / v.z };
    const list = this.store.list();
    for (const it of list) {
      // only draw what's on screen
      if (!intersects(bbox(it, this.get), vis)) continue;
      drawItem(ctx, it, this.get, t, v.z, it.id === this.editing);
    }

    const px = 1 / v.z;
    // collaborators' selections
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
    // my selection
    ctx.strokeStyle = t.acc;
    ctx.lineWidth = 1.5 * px;
    for (const id of this.sel) {
      const it = this.get(id);
      if (!it) continue;
      const b = bbox(it, this.get);
      ctx.strokeRect(b.x - 4 * px, b.y - 4 * px, b.w + 8 * px, b.h + 8 * px);
    }
    const one = this.single();
    if (one && one.type !== "line" && !this.editing && !this.readonly) {
      const s = 11 * px;
      for (const [, x, y] of this.corners(one)) {
        ctx.beginPath();
        ctx.roundRect(x - s / 2, y - s / 2, s, s, 2.5 * px);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.stroke();
      }
    }

    // in-progress gestures
    const a = this.act;
    if (a?.k === "marq" || a?.k === "make") {
      const r = rectOf(a.p, a.q);
      ctx.fillStyle = a.k === "marq" ? "rgba(47,91,255,.08)" : "transparent";
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash(a.k === "make" ? [5 * px, 4 * px] : []);
      ctx.lineWidth = px;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([]);
    } else if (a?.k === "pen" && a.pts.length > 1) {
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = 3;
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(a.pts[0][0], a.pts[0][1]);
      for (const p of a.pts) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    } else if (a?.k === "line") {
      const [p, q] = ends(a, this.get);
      arrow(ctx, p, q, t.acc, 2.2);
    }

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
    const list = [...this.sel].map(this.get).filter(Boolean) as Item[];
    const u = union(list, this.get);
    const v = this.view;
    const state: UIState = {
      tool: this.tool,
      selCount: list.length,
      selColor: list[0]?.color ?? null,
      hasText: list.some((i) => !["line", "path", "frame"].includes(i.type)),
      canUndo: this.store.canUndo(),
      canRedo: this.store.canRedo(),
      zoom: v.z,
      editing: !!this.editing,
      selRect: u ? { x: u.x * v.z + v.x, y: u.y * v.z + v.y, w: u.w * v.z, h: u.h * v.z } : null,
      busy: !!this.act && this.act.k !== "marq",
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
    this.onView?.(v);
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
    this.canvas.style.cursor = this.act?.k === "pan" ? "grabbing" : this.space || t === "hand" ? "grab" : t === "select" ? "default" : "crosshair";
  }
  /** Selected items plus everything inside selected frames. */
  private moveSet(): Orig[] {
    const ids = new Set(this.sel);
    for (const id of this.sel) {
      const f = this.get(id);
      if (f?.type === "frame") {
        const fb = { x: f.x, y: f.y, w: f.w, h: f.h };
        for (const it of this.store.list()) if (it !== f && inside(bbox(it, this.get), fb)) ids.add(it.id);
      }
    }
    return [...ids].map((id) => this.get(id)).filter((it): it is Item => !!it).map((it) => ({ it }));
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
    if (this.readonly && t !== "select" && t !== "hand") return;
    this.tool = t;
    this.cursor();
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
    const z = clampZ(Math.min((W - 140) / Math.max(u.w, 1), (H - 170) / Math.max(u.h, 1), 1.4));
    this.view = { z, x: 30 + W / 2 - (u.x + u.w / 2) * z, y: 10 + H / 2 - (u.y + u.h / 2) * z };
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
  setColor(c: string) {
    if (this.readonly) return;
    const list = this.selected();
    this.store.set(list.map((i) => ({ ...i, color: c })));
    if (list.some((i) => i.type === "sticky")) this.stickyColor = c;
  }
  fontSize(up: boolean) {
    if (this.readonly) return;
    this.store.set(this.selected().filter((i) => i.fs).map((i) => ({ ...i, fs: Math.max(8, Math.min(120, Math.round((i.fs || 16) * (up ? 1.2 : 1 / 1.2)))) })));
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
    const gone = new Set(this.sel);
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
  private cloneIn(list: Item[], d: number) {
    if (this.readonly || !list.length) return;
    const map: Record<string, string> = {};
    const out = list.map((it) => {
      const c = structuredClone(it);
      map[it.id] = c.id = uid();
      return c;
    });
    let { max } = this.zRange();
    const re = (e: Item["from"]) => (e && "id" in e ? { id: map[e.id] ?? e.id } : e ? { x: e.x + d, y: e.y + d } : e);
    for (const c of out.sort((a, b) => a.z - b.z)) {
      c.z = ++max;
      if (c.type === "line") {
        c.from = re(c.from);
        c.to = re(c.to);
      } else {
        c.x += d;
        c.y += d;
      }
    }
    this.store.set(out);
    this.sel = new Set(out.map((c) => c.id));
    this.redraw();
  }
  duplicate() {
    this.cloneIn(this.picked(), 24);
  }
  copy() {
    if (this.sel.size) {
      this.clip = structuredClone(this.picked());
      this.pasteN = 0;
    }
  }
  paste() {
    if (this.clip) this.cloneIn(this.clip, 24 * ++this.pasteN);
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

  /* ================= text editing ================= */

  edit(it: Item | undefined) {
    if (!it || this.readonly || it.type === "line" || it.type === "path") return;
    this.editing = it.id;
    this.sel = new Set([it.id]);
    this.redraw();
    const v = this.view,
      z = v.z,
      fr = it.type === "frame";
    const fs = fr ? 15 : it.fs || 16,
      pad = fr ? 2 : it.type === "text" ? 4 : 12;
    const y = fr ? it.y - 32 : it.y,
      h = fr ? 30 : it.h;
    const s = this.ed.style;
    s.display = "block";
    s.left = it.x * z + v.x + "px";
    s.top = y * z + v.y + "px";
    s.width = it.w * z + "px";
    s.height = h * z + "px";
    s.fontSize = fs * z + "px";
    s.padding = pad * z + "px";
    s.fontFamily = this.theme.font;
    s.textAlign = fr || it.type === "text" ? "left" : "center";
    s.color = it.type === "text" ? fillOf(it.color, this.theme) : fr ? this.theme.mute : textOn(it.color, this.theme);
    Object.assign(this.ed.dataset, { c: fr || it.type === "text" ? "" : "1", pad, fs, h });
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
  commitEdit() {
    if (!this.editing) return;
    const it = this.get(this.editing);
    this.editing = null;
    this.ed.style.display = "none";
    if (it) {
      if (it.type === "text" && !this.ed.value.trim()) {
        this.store.remove([it.id]);
        this.sel.delete(it.id);
      } else if (this.ed.value !== it.text) this.store.set([{ ...it, text: this.ed.value }]);
    }
    this.redraw();
  }

  /* ================= pointer ================= */

  private down(e: PointerEvent) {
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
    if (e.button === 1 || this.space || this.tool === "hand") {
      e.preventDefault();
      this.act = { k: "pan", sx: e.clientX, sy: e.clientY, v: { ...this.view } };
      return this.cursor();
    }
    if (e.button !== 0) return;
    const list = this.store.list();

    if (this.tool === "select") {
      const one = this.single();
      if (one && one.type !== "line" && !this.readonly) {
        const tol = 9 / this.view.z;
        const c = this.corners(one).find(([, x, y]) => Math.abs(p.x - x) < tol && Math.abs(p.y - y) < tol);
        if (c) {
          this.act = { k: "resize", h: c[0], o: { ...one }, started: false };
          return;
        }
      }
      const hit = hitTest(list, p, this.get, this.view.z);
      if (hit) {
        if (e.shiftKey) this.sel.has(hit.id) ? this.sel.delete(hit.id) : this.sel.add(hit.id);
        else if (!this.sel.has(hit.id)) this.sel = new Set([hit.id]);
        if (!this.readonly) this.act = { k: "move", p, o: this.moveSet(), started: false };
        return this.redraw();
      }
      if (!e.shiftKey) this.sel.clear();
      this.act = { k: "marq", p, q: p, base: new Set(this.sel) };
      return this.redraw();
    }
    if (this.readonly) return;
    if (this.tool === "pen") {
      this.act = { k: "pen", pts: [[p.x, p.y]] };
      return;
    }
    if (this.tool === "line") {
      const hit = hitTest(list, p, this.get, this.view.z);
      this.act = { k: "line", from: hit && hit.type !== "line" ? { id: hit.id } : { x: p.x, y: p.y }, to: { x: p.x, y: p.y } };
      return;
    }
    this.act = { k: "make", p, q: p };
  }

  private move(e: PointerEvent) {
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = this.pt(e);
    this.onPresence?.(p, [...this.sel]);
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
        const dx = p.x - a.p.x,
          dy = p.y - a.p.y;
        if (!a.started) {
          if (Math.hypot(dx, dy) * v.z < 3) return;
          a.started = true;
          this.store.pause();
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
          m = 20;
        let x1 = o.x,
          y1 = o.y,
          x2 = o.x + o.w,
          y2 = o.y + o.h;
        if (a.h.includes("w")) x1 = Math.min(p.x, x2 - m);
        if (a.h.includes("e")) x2 = Math.max(p.x, x1 + m);
        if (a.h.includes("n")) y1 = Math.min(p.y, y2 - m);
        if (a.h.includes("s")) y2 = Math.max(p.y, y1 + m);
        if (e.shiftKey || o.type === "sticky") {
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
        for (const it of this.store.list()) {
          const b = bbox(it, this.get);
          if (it.type === "frame" ? inside(b, r) : intersects(b, r)) this.sel.add(it.id);
        }
        return this.redraw();
      }
      case "pen":
        a.pts.push([p.x, p.y]);
        return this.redraw();
      case "line": {
        const hit = hitTest(this.store.list(), p, this.get, v.z);
        const fromId = a.from && "id" in a.from ? a.from.id : null;
        a.to = hit && hit.type !== "line" && hit.id !== fromId ? { id: hit.id } : { x: p.x, y: p.y };
        return this.redraw();
      }
      case "make":
        a.q = p;
        return this.redraw();
    }
  }

  private endDrag() {
    const a = this.act;
    if ((a?.k === "move" || a?.k === "resize") && a.started) this.store.resume();
    this.act = null;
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
      const xs = a.pts.map((q) => q[0]),
        ys = a.pts.map((q) => q[1]);
      const x = Math.min(...xs),
        y = Math.min(...ys),
        w = Math.max(1, Math.max(...xs) - x),
        h = Math.max(1, Math.max(...ys) - y);
      // drop points closer than half a screen pixel to keep strokes light
      const pts: [number, number][] = [];
      let last: [number, number] | null = null;
      for (const q of a.pts) {
        if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) * this.view.z < 1.5) continue;
        pts.push([r2(q[0] - x), r2(q[1] - y)]);
        last = q;
      }
      this.store.set([{ id: uid(), type: "path", z: max + 1, x: r2(x), y: r2(y), w: r2(w), h: r2(h), w0: r2(w), h0: r2(h), pts, color: "ink" }]);
    }
    if (a.k === "line") {
      const [s, t] = ends(a, this.get);
      if ((a.to && "id" in a.to) || Math.hypot(s.x - t.x, s.y - t.y) * this.view.z > 12) {
        const l: Item = { id: uid(), type: "line", z: max + 1, x: 0, y: 0, w: 1, h: 1, from: a.from, to: a.to, color: "ink" };
        this.store.set([l]);
        this.sel = new Set([l.id]);
        this.setTool("select");
      }
    }
    if (a.k === "make") this.make(a.p, a.q, this.tool, max, min);
    this.redraw();
  }

  private make(p: Pt, q: Pt, T: Tool, max: number, min: number) {
    const def = DEFAULT_SIZE[T];
    if (!def) return;
    let { x, y, w, h } = rectOf(p, q);
    if (w * this.view.z < 10 || h * this.view.z < 10) {
      [w, h] = def;
      x = p.x - (T === "text" ? 4 : w / 2);
      y = p.y - h / 2;
    }
    const color = { sticky: this.stickyColor, rect: "#9fd3ff", ellipse: "#ffb366", text: "ink", frame: "#ffffff" }[T as "sticky"] ?? "ink";
    const it: Item = { id: uid(), type: T as Item["type"], z: T === "frame" ? min - 1 : max + 1, x: r2(x), y: r2(y), w: r2(w), h: r2(h), text: T === "frame" ? "Frame" : "", fs: T === "text" ? 20 : 16, color };
    this.store.set([it]);
    this.sel = new Set([it.id]);
    this.setTool("select");
    if (T !== "frame") this.edit(it);
  }

  private dbl(e: MouseEvent) {
    const p = this.pt(e);
    const hit = hitTest(this.store.list(), p, this.get, this.view.z);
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
    const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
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
    if (m && k === "c") return this.copy();
    if (m && k === "v") return this.paste();
    if (m && k === "a") {
      e.preventDefault();
      this.sel = new Set(this.store.list().map((i) => i.id));
      return this.redraw();
    }
    if (m) return;
    if (k === "delete" || k === "backspace") return e.preventDefault(), this.del();
    if (k === "escape") {
      this.sel.clear();
      this.setTool("select");
      return this.redraw();
    }
    if (k === "enter" && this.sel.size === 1) return e.preventDefault(), this.edit(this.single());
    if (k.startsWith("arrow") && this.sel.size && !this.readonly) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      const dx = k === "arrowleft" ? -d : k === "arrowright" ? d : 0,
        dy = k === "arrowup" ? -d : k === "arrowdown" ? d : 0;
      this.store.set(this.moveSet().map((o) => this.shifted(o.it, dx, dy)));
      return;
    }
    if (e.code === "Digit1" && e.shiftKey) return this.fit();
    if (k === "+" || k === "=") return this.zoomCenter(1.2);
    if (k === "-" || k === "_") return this.zoomCenter(1 / 1.2);
    const tools: Record<string, Tool> = { v: "select", h: "hand", n: "sticky", t: "text", r: "rect", o: "ellipse", c: "line", p: "pen", f: "frame" };
    if (tools[k]) this.setTool(tools[k]);
  }
}

function rectOf(a: Pt, b: Pt): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}
