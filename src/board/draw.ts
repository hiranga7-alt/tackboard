import { ITEM_TYPES, SHAPES, type Box, type End, type Item, type Pt, type ShapeKind, type Theme } from "./types";

export type Getter = (id: string) => Item | undefined;

/* ================= geometry ================= */

export const center = (it: Box): Pt => ({ x: it.x + it.w / 2, y: it.y + it.h / 2 });

function clipTo(it: Item, p: Pt): Pt {
  const c = center(it);
  const dx = p.x - c.x,
    dy = p.y - c.y;
  if (!dx && !dy) return c;
  const hw = it.w / 2 + 5,
    hh = it.h / 2 + 5;
  const round = it.type === "ellipse" || it.type === "comment" || (it.type === "shape" && it.shape === "ellipse");
  let t = round ? 1 / Math.hypot(dx / hw, dy / hh) : Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
  t = Math.min(t, 1);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

const endItem = (e: End | undefined, get: Getter) => (e && "id" in e ? get(e.id) : undefined);
const endPt = (e: End | undefined): Pt => (e && "x" in e ? e : { x: 0, y: 0 });

/** Straight-line start and end points, clipped to the edges of the items they join. */
export function ends(l: Pick<Item, "from" | "to">, get: Getter): [Pt, Pt] {
  const A = endItem(l.from, get),
    B = endItem(l.to, get);
  const a = A ? center(A) : endPt(l.from),
    b = B ? center(B) : endPt(l.to);
  return [A ? clipTo(A, b) : a, B ? clipTo(B, a) : b];
}

type Anchor = { p: Pt; d: Pt };
/** Midpoint of the side of `it` facing `toward`, and the outward direction. */
function sideAnchor(it: Item, toward: Pt, horizontal = false): Anchor {
  const c = center(it);
  const dx = toward.x - c.x,
    dy = toward.y - c.y,
    gap = 4;
  if (horizontal || Math.abs(dx) * it.h >= Math.abs(dy) * it.w) {
    const s = dx >= 0 ? 1 : -1;
    return { p: { x: c.x + s * (it.w / 2 + gap), y: c.y }, d: { x: s, y: 0 } };
  }
  const s = dy >= 0 ? 1 : -1;
  return { p: { x: c.x, y: c.y + s * (it.h / 2 + gap) }, d: { x: 0, y: s } };
}

export type LineGeom = { pts: Pt[]; bez?: [Pt, Pt, Pt, Pt] };

/** Full geometry of a connector: a polyline (sampled for curves) plus the bezier for drawing curves. */
export function lineGeom(l: Pick<Item, "from" | "to" | "route">, get: Getter): LineGeom {
  const route = l.route || "straight";
  if (route === "straight") return { pts: ends(l, get) };
  const A = endItem(l.from, get),
    B = endItem(l.to, get);
  const ca = A ? center(A) : endPt(l.from),
    cb = B ? center(B) : endPt(l.to);
  const dirTo = (p: Pt, q: Pt): Pt => (Math.abs(q.x - p.x) >= Math.abs(q.y - p.y) ? { x: Math.sign(q.x - p.x) || 1, y: 0 } : { x: 0, y: Math.sign(q.y - p.y) || 1 });
  // mind-map branches always leave and enter from the sides
  const mind = A?.type === "mind" && B?.type === "mind";
  const a: Anchor = A ? sideAnchor(A, cb, mind) : { p: ca, d: dirTo(ca, cb) };
  const b: Anchor = B ? sideAnchor(B, ca, mind) : { p: cb, d: dirTo(cb, ca) };
  if (route === "elbow") {
    const P = a.p,
      Q = b.p;
    let pts: Pt[];
    if (a.d.x && b.d.x) {
      const mx = (P.x + Q.x) / 2;
      pts = [P, { x: mx, y: P.y }, { x: mx, y: Q.y }, Q];
    } else if (a.d.y && b.d.y) {
      const my = (P.y + Q.y) / 2;
      pts = [P, { x: P.x, y: my }, { x: Q.x, y: my }, Q];
    } else if (a.d.x) pts = [P, { x: Q.x, y: P.y }, Q];
    else pts = [P, { x: P.x, y: Q.y }, Q];
    return { pts };
  }
  const k = Math.max(40, Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y) / 2.5);
  const bez: [Pt, Pt, Pt, Pt] = [a.p, { x: a.p.x + a.d.x * k, y: a.p.y + a.d.y * k }, { x: b.p.x + b.d.x * k, y: b.p.y + b.d.y * k }, b.p];
  const pts: Pt[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20,
      u = 1 - t;
    pts.push({
      x: u ** 3 * bez[0].x + 3 * u * u * t * bez[1].x + 3 * u * t * t * bez[2].x + t ** 3 * bez[3].x,
      y: u ** 3 * bez[0].y + 3 * u * u * t * bez[1].y + 3 * u * t * t * bez[2].y + t ** 3 * bez[3].y,
    });
  }
  return { pts, bez };
}

function ptsBox(pts: Pt[]): Box {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const p of pts) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function bbox(it: Item, get: Getter): Box {
  if (it.type === "line") return ptsBox(lineGeom(it, get).pts);
  if (it.type === "frame") return { x: it.x, y: it.y - 32, w: it.w, h: it.h + 32 };
  return { x: it.x, y: it.y, w: it.w, h: it.h };
}

export const inside = (b: Box, f: Box) => b.x >= f.x && b.y >= f.y && b.x + b.w <= f.x + f.w && b.y + b.h <= f.y + f.h;
export const intersects = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

export function union(list: Item[], get: Getter): Box | null {
  if (!list.length) return null;
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const it of list) {
    const b = bbox(it, get);
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w);
    y2 = Math.max(y2, b.y + b.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function distSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
const nearPolyline = (p: Pt, pts: Pt[], tol: number) => {
  for (let j = 1; j < pts.length; j++) if (distSeg(p, pts[j - 1], pts[j]) < tol) return true;
  return false;
};

export function pathPoints(it: Item): Pt[] {
  const sx = it.w0 && it.w0 > 0 ? it.w / it.w0 : 1,
    sy = it.h0 && it.h0 > 0 ? it.h / it.h0 : 1;
  return (it.pts ?? []).map((p) => ({ x: it.x + p[0] * sx, y: it.y + p[1] * sy }));
}

/** Topmost item under a world point. `list` must be sorted bottom → top. */
export function hitTest(list: Item[], p: Pt, get: Getter, zoom: number, filter?: (it: Item) => boolean): Item | null {
  const tol = 8 / zoom;
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i];
    if (filter && !filter(it)) continue;
    switch (it.type) {
      case "frame":
        if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y - 32 && p.y <= it.y) return it;
        break;
      case "line":
        if (nearPolyline(p, lineGeom(it, get).pts, tol + (it.sw || 2) / 2)) return it;
        break;
      case "path": {
        const t = tol + (it.sw || 3) / 2;
        if (p.x < it.x - t || p.y < it.y - t || p.x > it.x + it.w + t || p.y > it.y + it.h + t) break;
        if (nearPolyline(p, pathPoints(it), t)) return it;
        break;
      }
      case "ellipse": {
        const rx = it.w / 2,
          ry = it.h / 2;
        if (((p.x - it.x - rx) / rx) ** 2 + ((p.y - it.y - ry) / ry) ** 2 <= 1) return it;
        break;
      }
      default:
        if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) return it;
    }
  }
  return null;
}

/* ================= colours ================= */

export const fillOf = (c: string, t: Theme) => (c === "ink" ? t.ink : c);

/** Perceived lightness 0–1 of a #rgb / #rrggbb colour (null if not hex). */
export function lightness(c: string): number | null {
  const m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.replace(/./g, (x) => x + x);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Readable text colour on a fill: dark on light fills, white on dark ones. Faded fills count as lighter. */
export const textOn = (c: string, t: Theme, op = 1) => {
  if (c === "ink") return op < 0.5 ? t.ink : t.bg;
  if (c === "none") return t.ink;
  const L = lightness(c);
  if (L === null) return "#1d1d1f";
  const seen = L * op + 1 * (1 - op); // roughly what it looks like over a white board
  return seen < 0.36 ? "#ffffff" : "#1d1d1f";
};

/* ================= text ================= */

const wrapCache = new Map<string, string[]>();

export function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, fs: number, font: string): string[] {
  const key = `${fs}|${Math.round(maxW)}|${font}|${text}`;
  const hit = wrapCache.get(key);
  if (hit) return hit;
  ctx.font = `${fs}px ${font}`;
  const out: string[] = [];
  const fits = (s: string) => ctx.measureText(s).width <= maxW;
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const cand = line ? line + " " + word : word;
      if (fits(cand)) {
        line = cand;
        continue;
      }
      if (line) out.push(line);
      line = "";
      if (fits(word)) {
        line = word;
        continue;
      }
      for (const ch of word) {
        if (line && !fits(line + ch)) {
          out.push(line);
          line = "";
        }
        line += ch;
      }
    }
    out.push(line);
  }
  if (wrapCache.size > 4000) wrapCache.clear();
  wrapCache.set(key, out);
  return out;
}

/** Inner box that text sits in, for shapes whose outline cuts into the bounding box. */
export function textBox(it: Item): Box {
  const k = it.type === "shape" ? it.shape : undefined;
  const ins: Partial<Record<ShapeKind, [number, number, number, number]>> = {
    triangle: [0.25, 0.4, 0.25, 0.05],
    diamond: [0.2, 0.2, 0.2, 0.2],
    star: [0.3, 0.35, 0.3, 0.2],
    cylinder: [0, 0.15, 0, 0],
    bubble: [0, 0, 0, 0.2],
    pentagon: [0.12, 0.2, 0.12, 0],
    arrow: [0, 0.25, 0.3, 0.25],
    cross: [0.3, 0.3, 0.3, 0.3],
  };
  const [l, t, r, b] = (k && ins[k]) || [0, 0, 0, 0];
  return { x: it.x + it.w * l, y: it.y + it.h * t, w: it.w * (1 - l - r), h: it.h * (1 - t - b) };
}

function drawText(ctx: CanvasRenderingContext2D, it: Item, color: string, t: Theme, centered: boolean) {
  const fs = it.fs || 16,
    pad = centered ? 12 : 4,
    lh = fs * 1.3;
  const box = textBox(it);
  const lines = wrap(ctx, it.text || "", Math.max(10, box.w - pad * 2), fs, t.font);
  const max = Math.max(1, Math.floor((box.h - pad * 2) / lh + 0.2));
  const shown = lines.slice(0, max);
  ctx.font = `${fs}px ${t.font}`;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.textAlign = centered ? "center" : "left";
  const x = centered ? box.x + box.w / 2 : box.x + pad;
  let y = centered ? box.y + box.h / 2 - (shown.length * lh) / 2 + lh / 2 : box.y + pad + lh / 2;
  for (const l of shown) {
    ctx.fillText(l, x, y);
    y += lh;
  }
}

/* ================= shapes ================= */

export function shapePath(ctx: CanvasRenderingContext2D | Path2D, kind: ShapeKind, x: number, y: number, w: number, h: number) {
  const poly = (pts: number[][]) => {
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * w, y + py * h) : ctx.moveTo(x + px * w, y + py * h)));
    ctx.closePath();
  };
  switch (kind) {
    case "rect":
      return ctx.rect(x, y, w, h);
    case "round":
      return ctx.roundRect(x, y, w, h, Math.min(12, w / 4, h / 4));
    case "ellipse":
      return ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    case "triangle":
      return poly([[0.5, 0], [1, 1], [0, 1]]);
    case "diamond":
      return poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
    case "pentagon":
      return poly([[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]]);
    case "hexagon":
      return poly([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]);
    case "parallelogram":
      return poly([[0.2, 0], [1, 0], [0.8, 1], [0, 1]]);
    case "trapezoid":
      return poly([[0.2, 0], [0.8, 0], [1, 1], [0, 1]]);
    case "arrow":
      return poly([[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]]);
    case "cross":
      return poly([[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]]);
    case "star": {
      const pts: number[][] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5,
          r = i % 2 ? 0.2 : 0.5;
        pts.push([0.5 + Math.cos(a) * r, 0.53 + Math.sin(a) * r * 1.05]);
      }
      return poly(pts);
    }
    case "bubble": {
      const bh = h * 0.8,
        r = Math.min(12, w / 4, bh / 4);
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + bh, r);
      ctx.arcTo(x + w, y + bh, x, y + bh, r);
      ctx.lineTo(x + w * 0.35, y + bh);
      ctx.lineTo(x + w * 0.18, y + h);
      ctx.lineTo(x + w * 0.2, y + bh);
      ctx.arcTo(x, y + bh, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      return ctx.closePath();
    }
    case "cylinder": {
      const e = Math.min(h * 0.15, 30);
      ctx.moveTo(x, y + e);
      ctx.ellipse(x + w / 2, y + e, w / 2, e, 0, Math.PI, 0);
      ctx.lineTo(x + w, y + h - e);
      ctx.ellipse(x + w / 2, y + h - e, w / 2, e, 0, 0, Math.PI);
      return ctx.closePath();
    }
  }
}

/* ================= images ================= */

const imgCache = new Map<string, HTMLImageElement>();
const imgListeners = new Set<() => void>();
export function onImageLoad(fn: () => void) {
  imgListeners.add(fn);
  return () => imgListeners.delete(fn);
}
export function getImage(src: string) {
  let im = imgCache.get(src);
  if (!im) {
    im = new Image();
    if (!src.startsWith("data:")) im.crossOrigin = "anonymous";
    im.decoding = "async";
    im.onload = () => imgListeners.forEach((f) => f());
    im.src = src;
    imgCache.set(src, im);
  }
  return im;
}
/** Wait for all images in a list to load (used before exporting). */
export async function loadImages(items: Item[]) {
  await Promise.all(items.filter((i) => i.type === "image" && i.src).map((i) => getImage(i.src!).decode().catch(() => {})));
}

/* ================= drawing ================= */

function head(ctx: CanvasRenderingContext2D, tip: Pt, from: Pt, color: string, sw: number) {
  const g = Math.atan2(tip.y - from.y, tip.x - from.x),
    L = 10 + sw * 1.4;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x - L * Math.cos(g - 0.42), tip.y - L * Math.sin(g - 0.42));
  ctx.lineTo(tip.x - L * Math.cos(g + 0.42), tip.y - L * Math.sin(g + 0.42));
  ctx.closePath();
  ctx.fill();
}

export function drawLine(ctx: CanvasRenderingContext2D, geom: LineGeom, color: string, opts: { sw?: number; dash?: boolean; arrows?: Item["arrows"] } = {}) {
  const sw = opts.sw || 2.2,
    arrows = opts.arrows || "end";
  const { pts, bez } = geom;
  if (pts.length < 2) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = sw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(opts.dash ? [sw * 4, sw * 3] : []);
  ctx.beginPath();
  if (bez) {
    ctx.moveTo(bez[0].x, bez[0].y);
    ctx.bezierCurveTo(bez[1].x, bez[1].y, bez[2].x, bez[2].y, bez[3].x, bez[3].y);
  } else {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  const n = pts.length;
  if (arrows !== "none") head(ctx, pts[n - 1], bez ? bez[2] : pts[n - 2], color, sw);
  if (arrows === "both") head(ctx, pts[0], bez ? bez[1] : pts[1], color, sw);
}

/** The point halfway along a polyline. */
export function midpoint(pts: Pt[]): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let half = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (half <= d && d > 0) return { x: pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * half) / d, y: pts[i - 1].y + ((pts[i].y - pts[i - 1].y) * half) / d };
    half -= d;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

/** A label pill in the middle of a connector ("Yes", "No", "HTTPS"…). */
export function drawLineLabel(ctx: CanvasRenderingContext2D, pts: Pt[], text: string, t: Theme) {
  const m = midpoint(pts),
    fs = 13;
  ctx.font = `500 ${fs}px ${t.font}`;
  const label = text.split("\n")[0].slice(0, 60);
  const w = ctx.measureText(label).width + 14,
    h = fs + 10;
  ctx.fillStyle = t.ui;
  ctx.beginPath();
  ctx.roundRect(m.x - w / 2, m.y - h / 2, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = t.line;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = t.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, m.x, m.y + 0.5);
}

/** Back-compat helper used for previews. */
export function arrow(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, color: string, width = 2.2) {
  drawLine(ctx, { pts: [a, b] }, color, { sw: width });
}

export function drawComment(ctx: CanvasRenderingContext2D, it: Item, t: Theme) {
  const { x, y, w, h } = it;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + h / 2);
  ctx.arc(x + w / 2, y + h / 2, w / 2, Math.PI, 0);
  ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI / 2);
  ctx.closePath();
  ctx.fillStyle = fillOf(it.color, t);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.25)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.font = `700 ${h * 0.42}px ${t.font}`;
  ctx.fillStyle = textOn(it.color, t);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const ini = (it.author || "?")
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");
  ctx.fillText(ini || "?", x + w / 2, y + h / 2 + 1);
}

/** The text card shown next to a selected comment. */
export function drawCommentCard(ctx: CanvasRenderingContext2D, it: Item, t: Theme) {
  const W = 240,
    fs = 14,
    lh = fs * 1.35,
    pad = 12;
  const lines = wrap(ctx, it.text || "Empty comment", W - pad * 2, fs, t.font).slice(0, 12);
  const H = pad * 2 + lh * (lines.length + 1);
  const x = it.x + it.w + 10,
    y = it.y;
  ctx.fillStyle = "rgba(0,0,0,.12)";
  ctx.beginPath();
  ctx.roundRect(x + 1, y + 3, W, H, 10);
  ctx.fill();
  ctx.fillStyle = t.ui;
  ctx.beginPath();
  ctx.roundRect(x, y, W, H, 10);
  ctx.fill();
  ctx.strokeStyle = t.line;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${fs}px ${t.font}`;
  ctx.fillStyle = t.ink;
  ctx.fillText(it.author || "Comment", x + pad, y + pad + lh / 2, W - pad * 2);
  ctx.font = `${fs}px ${t.font}`;
  lines.forEach((l, i) => ctx.fillText(l, x + pad, y + pad + lh * (i + 1.5)));
}

/**
 * Draws one item in world coordinates. `zoom` is used for level of detail:
 * text too small to read is skipped, which keeps zoomed-out boards fast.
 */
export function drawItem(ctx: CanvasRenderingContext2D, it: Item, get: Getter, t: Theme, zoom: number, hideText = false) {
  const c = fillOf(it.color, t);
  const op = it.op ?? 1;
  const showText = !hideText && !!it.text && (it.fs || 16) * zoom >= 3.5;
  switch (it.type) {
    case "sticky":
      ctx.globalAlpha = op;
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      ctx.fillRect(it.x + 1, it.y + 3, it.w, it.h);
      ctx.fillStyle = c;
      ctx.fillRect(it.x, it.y, it.w, it.h);
      ctx.globalAlpha = 1;
      if (showText) drawText(ctx, it, textOn(it.color, t, op), t, true);
      break;
    case "rect":
    case "ellipse":
    case "shape": {
      const kind: ShapeKind = it.type === "shape" ? it.shape || "rect" : it.type === "rect" ? "round" : "ellipse";
      ctx.beginPath();
      shapePath(ctx, kind, it.x, it.y, it.w, it.h);
      if (it.color !== "none") {
        ctx.globalAlpha = op;
        ctx.fillStyle = c;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = it.sw ?? 1.6;
      ctx.setLineDash(it.dash ? [6, 5] : []);
      if (ctx.lineWidth > 0) ctx.stroke();
      ctx.setLineDash([]);
      if (kind === "cylinder") {
        const e = Math.min(it.h * 0.15, 30);
        ctx.beginPath();
        ctx.ellipse(it.x + it.w / 2, it.y + e, it.w / 2, e, 0, 0, Math.PI);
        ctx.stroke();
      }
      if (showText) drawText(ctx, it, textOn(it.color, t, op), t, true);
      break;
    }
    case "mind":
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, Math.min(it.h / 2, 24));
      ctx.globalAlpha = op;
      ctx.fillStyle = c;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      if (showText) drawText(ctx, it, textOn(it.color, t, op), t, true);
      break;
    case "text":
      ctx.globalAlpha = op;
      if (showText) drawText(ctx, it, c, t, false);
      ctx.globalAlpha = 1;
      break;
    case "frame":
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, 6);
      ctx.globalAlpha = op;
      ctx.fillStyle = it.color === "#ffffff" ? t.frame : c;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = t.line;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (!hideText && 15 * zoom >= 3.5) {
        ctx.font = `500 15px ${t.font}`;
        ctx.fillStyle = t.mute;
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(it.text || "Frame", it.x + 2, it.y - 11, it.w);
      }
      break;
    case "path": {
      const pts = pathPoints(it);
      if (pts.length < 2) break;
      ctx.globalAlpha = op;
      ctx.strokeStyle = c;
      ctx.lineWidth = it.sw || 3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case "line": {
      const g = lineGeom(it, get);
      ctx.globalAlpha = op;
      drawLine(ctx, g, c, it);
      ctx.globalAlpha = 1;
      if (!hideText && it.text && 13 * zoom >= 3.5) drawLineLabel(ctx, g.pts, it.text, t);
      break;
    }
    case "image": {
      const im = it.src ? getImage(it.src) : null;
      ctx.globalAlpha = op;
      if (im?.complete && im.naturalWidth) ctx.drawImage(im, it.x, it.y, it.w, it.h);
      else {
        ctx.fillStyle = t.line;
        ctx.fillRect(it.x, it.y, it.w, it.h);
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "comment":
      drawComment(ctx, it, t);
      break;
  }
}

/* ================= import ================= */

/** Cleans items from a file, an old snapshot or an importer. */
export function sanitize(list: unknown): Item[] {
  if (!Array.isArray(list)) throw new Error("No items list found.");
  const num = (v: unknown, d = 0) => (typeof v === "number" && isFinite(v) ? v : Number(v) || d);
  const end = (e: unknown): End => {
    const o = (e ?? {}) as Record<string, unknown>;
    return typeof o.id === "string" ? { id: o.id } : { x: num(o.x), y: num(o.y) };
  };
  return list
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object" && ITEM_TYPES.includes((i as Item).type))
    .map((i, idx) => {
      const type = i.type as Item["type"];
      const o: Item = {
        id: typeof i.id === "string" && i.id ? i.id : Math.random().toString(36).slice(2, 12),
        type,
        z: num(i.z, type === "frame" ? -1000 + idx : idx),
        x: num(i.x),
        y: num(i.y),
        w: Math.max(1, num(i.w, 1)),
        h: Math.max(1, num(i.h, 1)),
        color: typeof i.color === "string" ? i.color.slice(0, 32) : "ink",
      };
      if (typeof i.sw === "number") o.sw = Math.max(0, Math.min(80, i.sw));
      if (i.dash === true) o.dash = true;
      if (typeof i.op === "number") o.op = Math.max(0.05, Math.min(1, i.op));
      if (type === "line") {
        o.from = end(i.from);
        o.to = end(i.to);
        if (i.route === "elbow" || i.route === "curve") o.route = i.route;
        if (i.arrows === "none" || i.arrows === "both") o.arrows = i.arrows;
        if (typeof i.text === "string" && i.text) o.text = i.text.slice(0, 200);
        return o;
      }
      o.text = String(i.text ?? "").slice(0, 20000);
      o.fs = Math.min(200, Math.max(6, num(i.fs, 16)));
      if (type === "shape") o.shape = SHAPES.includes(i.shape as ShapeKind) ? (i.shape as ShapeKind) : "rect";
      if (type === "image" && typeof i.src === "string" && /^(https:|data:image\/)/.test(i.src)) o.src = i.src;
      if (type === "comment" && typeof i.author === "string") o.author = i.author.slice(0, 80);
      if (type === "path") {
        o.pts = (Array.isArray(i.pts) ? i.pts : []).slice(0, 20000).map((p: unknown) => {
          const a = p as number[];
          return [num(a?.[0]), num(a?.[1])] as [number, number];
        });
        o.w0 = num(i.w0, o.w);
        o.h0 = num(i.h0, o.h);
      }
      return o;
    });
}
