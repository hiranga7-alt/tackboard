import { routeAround } from "./route";
import { t as tr } from "../i18n/i18n";
import { ITEM_TYPES, SHAPES, type Box, type Cap, type End, type Item, type Para, type Pt, type ShapeKind, type Theme } from "./types";
import { drawLines, fitSize, fontStack, layout, textToParas } from "./text";

export type Getter = ((id: string) => Item | undefined) & {
  /** All items, when the caller wants elbow connectors to route around shapes. */
  all?: () => Item[];
};
/** Things a connector should go around (not lines, frames, drawings or free text). */
const OBSTACLE = new Set(["sticky", "rect", "ellipse", "shape", "image", "icon", "table", "mind", "video", "comment"]);
const routeCache = new WeakMap<Item[], Map<string, Pt[] | null>>();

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

/** Rotates a point around a centre by `deg` degrees (clockwise on screen). */
export function rotPt(p: Pt, c: Pt, deg: number): Pt {
  if (!deg) return p;
  const a = (deg * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  const dx = p.x - c.x,
    dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}
/** An exact attachment point given as 0–1 across an item (Miro's connector positions), with rotation. */
function relPoint(it: Item, px: number, py: number): Pt {
  return rotPt({ x: it.x + px * it.w, y: it.y + py * it.h }, center(it), it.rot ?? 0);
}
const relOf = (e: End | undefined) => (e && "id" in e && typeof e.px === "number" && typeof e.py === "number" ? { px: e.px, py: e.py } : null);
/** Outward direction for an attachment point near an edge. */
function relDir(px: number, py: number): Pt {
  const d = [
    [px, { x: -1, y: 0 }],
    [1 - px, { x: 1, y: 0 }],
    [py, { x: 0, y: -1 }],
    [1 - py, { x: 0, y: 1 }],
  ] as const;
  return [...d].sort((a, b) => a[0] - b[0])[0][1];
}

/** The box connectors attach to: an icon's box is extended to include its caption. */
const endItem = (e: End | undefined, get: Getter) => {
  const it = e && "id" in e ? get(e.id) : undefined;
  if (it?.type === "icon" && it.text) return { ...it, h: it.h + 8 + Math.min(3, Math.ceil(it.text.length / 18)) * (it.fs || 14) * 1.25 };
  return it;
};
const endPt = (e: End | undefined): Pt => (e && "x" in e ? e : { x: 0, y: 0 });

/** Straight-line start and end points, clipped to the edges of the items they join. */
export function ends(l: Pick<Item, "from" | "to">, get: Getter): [Pt, Pt] {
  const A = endItem(l.from, get),
    B = endItem(l.to, get);
  const ra = relOf(l.from),
    rb = relOf(l.to);
  const a = A ? (ra ? relPoint(A, ra.px, ra.py) : center(A)) : endPt(l.from),
    b = B ? (rb ? relPoint(B, rb.px, rb.py) : center(B)) : endPt(l.to);
  return [A && !ra ? clipTo(A, b) : a, B && !rb ? clipTo(B, a) : b];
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
  const ra = relOf(l.from),
    rb = relOf(l.to);
  const a: Anchor = A ? (ra ? { p: relPoint(A, ra.px, ra.py), d: relDir(ra.px, ra.py) } : sideAnchor(A, cb, mind)) : { p: ca, d: dirTo(ca, cb) };
  const b: Anchor = B ? (rb ? { p: relPoint(B, rb.px, rb.py), d: relDir(rb.px, rb.py) } : sideAnchor(B, ca, mind)) : { p: cb, d: dirTo(cb, ca) };
  if (route === "elbow") {
    const P = a.p,
      Q = b.p;
    if (get.all) {
      const all = get.all();
      let m = routeCache.get(all);
      if (!m) routeCache.set(all, (m = new Map()));
      const key = `${P.x},${P.y},${a.d.x},${a.d.y},${Q.x},${Q.y},${b.d.x},${b.d.y}`;
      let found = m.get(key);
      if (found === undefined) {
        const skip = new Set([A?.id, B?.id]);
        const boxes = all.filter((i) => OBSTACLE.has(i.type) && !skip.has(i.id)).map((i) => (i.rot ? bbox(i, get) : { x: i.x, y: i.y, w: i.w, h: i.h }));
        found = routeAround(P, a.d, Q, b.d, boxes);
        m.set(key, found);
      }
      if (found) return { pts: found };
    }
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
  if (it.rot) {
    const c = center(it);
    return ptsBox([rotPt({ x: it.x, y: it.y }, c, it.rot), rotPt({ x: it.x + it.w, y: it.y }, c, it.rot), rotPt({ x: it.x, y: it.y + it.h }, c, it.rot), rotPt({ x: it.x + it.w, y: it.y + it.h }, c, it.rot)]);
  }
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
let hitCtx: CanvasRenderingContext2D | null = null;
/** Exact test against a shape's outline (used in precise selection). */
function inShape(it: Item, p: Pt) {
  hitCtx ??= document.createElement("canvas").getContext("2d");
  if (!hitCtx) return true;
  const kind: ShapeKind = it.type === "shape" ? it.shape || "rect" : it.type === "rect" ? "round" : "ellipse";
  hitCtx.beginPath();
  shapePath(hitCtx, kind, it.x, it.y, it.w, it.h);
  const q = it.fh || it.fv ? { x: it.fh ? 2 * (it.x + it.w / 2) - p.x : p.x, y: it.fv ? 2 * (it.y + it.h / 2) - p.y : p.y } : p;
  return hitCtx.isPointInPath(q.x, q.y);
}
export function hitTest(list: Item[], pt: Pt, get: Getter, zoom: number, filter?: (it: Item) => boolean, precise = false): Item | null {
  const tol = (precise ? 3 : 8) / zoom;
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i];
    if (filter && !filter(it)) continue;
    const p = it.rot && it.type !== "line" ? rotPt(pt, center(it), -it.rot) : pt;
    switch (it.type) {
      case "frame":
        if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y - 32 && p.y <= it.y) return it;
        break;
      case "line":
        if (nearPolyline(pt, lineGeom(it, get).pts, tol + (it.sw || 2) / 2)) return it;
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
        if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h && (!precise || it.type !== "shape" || inShape(it, p))) return it;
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
    octagon: [0.08, 0.08, 0.08, 0.08],
    cloud: [0.15, 0.3, 0.12, 0.12],
    document: [0, 0, 0, 0.12],
    chevron: [0.22, 0, 0.2, 0],
  };
  let [l, t, r, b] = (k && ins[k]) || [0, 0, 0, 0];
  if (it.fv) [t, b] = [b, t];
  if (it.fh) [l, r] = [r, l];
  return { x: it.x + it.w * l, y: it.y + it.h * t, w: it.w * (1 - l - r), h: it.h * (1 - t - b) };
}

/** Draws an item's text (plain or formatted) inside its text box, honouring alignment, font, colour and auto-fit. */
function drawText(ctx: CanvasRenderingContext2D, it: Item, color: string, t: Theme, centered: boolean, zoom: number) {
  const paras: Para[] = it.rich ?? textToParas(it.text || "");
  const pad = centered ? 12 : 4;
  const tb = textBox(it);
  const box = { x: tb.x + pad, y: tb.y + pad, w: Math.max(8, tb.w - pad * 2), h: Math.max(8, tb.h - pad * 2) };
  const family = fontStack(it.ff, t.font);
  const fs = it.fit ? fitSize(ctx, paras, box.w, box.h, family, Math.min(64, it.fs && it.fs > 0 ? Math.max(it.fs, 12) * 3 : 64)) : it.fs || 16;
  if (fs * zoom < 3.5) return;
  const lines = layout(ctx, paras, box.w, fs, family);
  drawLines(ctx, lines, box, fs, it.tc ? fillOf(it.tc, t) : color, it.ta ?? (centered ? "c" : "l"), it.va ?? (centered ? "m" : "t"), it.type === "text");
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
    case "octagon":
      return poly([[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]]);
    case "chevron":
      return poly([[0, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0, 1], [0.25, 0.5]]);
    case "document": {
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + h * 0.85);
      ctx.bezierCurveTo(x + w * 0.75, y + h * 0.7, x + w * 0.5, y + h * 1.05, x + w * 0.25, y + h * 0.92);
      ctx.bezierCurveTo(x + w * 0.12, y + h * 0.86, x + w * 0.05, y + h * 0.85, x, y + h * 0.88);
      return ctx.closePath();
    }
    case "cloud": {
      const P = (px: number, py: number) => [x + px * w, y + py * h] as const;
      ctx.moveTo(...P(0.25, 0.9));
      ctx.bezierCurveTo(...P(0.02, 0.9), ...P(0.0, 0.6), ...P(0.18, 0.52));
      ctx.bezierCurveTo(...P(0.12, 0.25), ...P(0.4, 0.12), ...P(0.52, 0.3));
      ctx.bezierCurveTo(...P(0.62, 0.05), ...P(0.92, 0.12), ...P(0.85, 0.42));
      ctx.bezierCurveTo(...P(1.02, 0.48), ...P(1.02, 0.9), ...P(0.78, 0.9));
      return ctx.closePath();
    }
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

/* ================= icons & tables ================= */

const pathCache = new Map<string, Path2D>();
const RealPath2D = typeof Path2D === "undefined" ? null : Path2D;
function iconPath(d: string) {
  // while exporting SVG, Path2D is swapped for a recording version: don't use (or fill) the cache
  if (Path2D !== RealPath2D) return new Path2D(d);
  let p = pathCache.get(d);
  if (!p) {
    p = new Path2D(d);
    if (pathCache.size > 3000) pathCache.clear();
    pathCache.set(d, p);
  }
  return p;
}

/** An icon (24×24 stroke drawing) scaled into its box, with an optional caption underneath. */
export function drawIcon(ctx: CanvasRenderingContext2D, it: Item, t: Theme, zoom: number, hideText: boolean) {
  if (!it.d) return;
  const s = Math.min(it.w, it.h) / 24;
  ctx.save();
  ctx.translate(it.x + (it.w - 24 * s) / 2, it.y + (it.h - 24 * s) / 2);
  ctx.scale(s, s);
  ctx.globalAlpha = it.op ?? 1;
  ctx.strokeStyle = fillOf(it.color, t);
  ctx.lineWidth = it.sw ?? 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(iconPath(it.d));
  ctx.restore();
  if (it.text && !hideText && (it.fs || 14) * zoom >= 3.5) {
    const fs = it.fs || 14;
    const lines = wrap(ctx, it.text, Math.max(it.w * 1.8, 120), fs, t.font).slice(0, 3);
    ctx.font = `${fs}px ${t.font}`;
    ctx.fillStyle = t.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    lines.forEach((l, i) => ctx.fillText(l, it.x + it.w / 2, it.y + it.h + 6 + i * fs * 1.25));
  }
}

/** Column x-positions of a table, from its relative widths. */
export function tableCols(it: Item) {
  const rows = it.rows ?? [[""]];
  const n = Math.max(1, ...rows.map((r) => r.length));
  const cw = (it.cw && it.cw.length === n ? it.cw : Array(n).fill(1)).map((v) => (v > 0 ? v : 1));
  const total = cw.reduce((a, b) => a + b, 0);
  const xs = [it.x];
  for (const v of cw) xs.push(xs[xs.length - 1] + (v / total) * it.w);
  return xs;
}
/** Which cell a world point falls in, or null. */
export function tableCell(it: Item, p: Pt): [number, number] | null {
  const rows = it.rows ?? [];
  if (!rows.length || p.x < it.x || p.y < it.y || p.x > it.x + it.w || p.y > it.y + it.h) return null;
  const rh = it.h / rows.length;
  const r = Math.min(rows.length - 1, Math.floor((p.y - it.y) / rh));
  const xs = tableCols(it);
  let c = 0;
  while (c < xs.length - 2 && p.x > xs[c + 1]) c++;
  return [r, c];
}
export function cellBox(it: Item, r: number, c: number): Box {
  const xs = tableCols(it),
    rh = it.h / Math.max(1, (it.rows ?? []).length);
  return { x: xs[c], y: it.y + r * rh, w: xs[c + 1] - xs[c], h: rh };
}

export function drawTable(ctx: CanvasRenderingContext2D, it: Item, t: Theme, zoom: number, hideCell?: [number, number] | null) {
  const rows = it.rows ?? [[""]];
  const xs = tableCols(it),
    rh = it.h / rows.length,
    fs = it.fs || 14;
  ctx.fillStyle = t.frame;
  ctx.fillRect(it.x, it.y, it.w, it.h);
  ctx.globalAlpha = it.op ?? 1;
  ctx.fillStyle = fillOf(it.color || "#e9ecef", t);
  ctx.fillRect(it.x, it.y, it.w, rh);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = t.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let r = 0; r <= rows.length; r++) {
    ctx.moveTo(it.x, it.y + r * rh);
    ctx.lineTo(it.x + it.w, it.y + r * rh);
  }
  for (const x of xs) {
    ctx.moveTo(x, it.y);
    ctx.lineTo(x, it.y + it.h);
  }
  ctx.stroke();
  ctx.strokeStyle = t.mute;
  ctx.strokeRect(it.x, it.y, it.w, it.h);
  if (fs * zoom < 3.5) return;
  const lh = fs * 1.25,
    pad = 8;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  rows.forEach((row, r) => {
    ctx.font = `${r === 0 ? 600 : 400} ${fs}px ${t.font}`;
    ctx.fillStyle = r === 0 ? textOn(it.color || "#e9ecef", t, it.op ?? 1) : t.ink;
    row.forEach((cell, c) => {
      if (!cell || (hideCell && hideCell[0] === r && hideCell[1] === c) || c >= xs.length - 1) return;
      const w = xs[c + 1] - xs[c] - pad * 2;
      const max = Math.max(1, Math.floor((rh - 6) / lh));
      const lines = wrap(ctx, cell, Math.max(8, w), fs, t.font).slice(0, max);
      ctx.font = `${r === 0 ? 600 : 400} ${fs}px ${t.font}`;
      const y0 = it.y + r * rh + rh / 2 - ((lines.length - 1) * lh) / 2;
      lines.forEach((l, i) => ctx.fillText(l, xs[c] + pad, y0 + i * lh));
    });
  });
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

/** Draws a line-end decoration (arrow, diamond, circle, ERD crow's foot…) at `tip`, pointing away from `from`. */
function cap(ctx: CanvasRenderingContext2D, tip: Pt, from: Pt, kind: Cap, color: string, sw: number, bg: string) {
  if (kind === "none") return;
  const g = Math.atan2(tip.y - from.y, tip.x - from.x),
    L = 9 + sw * 1.6;
  const at = (d: number, side = 0) => ({ x: tip.x - Math.cos(g) * d - Math.sin(g) * side, y: tip.y - Math.sin(g) * d + Math.cos(g) * side });
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = sw;
  ctx.setLineDash([]);
  const poly = (pts: Pt[], fill: boolean | "bg") => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    if (fill === "bg") {
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
    } else if (fill) ctx.fill();
    else ctx.stroke();
  };
  const w = L * 0.45;
  switch (kind) {
    case "arrow": {
      ctx.beginPath();
      const a = at(L, w),
        b = at(L, -w);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      return;
    }
    case "triangle":
      return poly([tip, at(L, w), at(L, -w)], true);
    case "stealth":
      return poly([tip, at(L, w), at(L * 0.65, 0), at(L, -w)], true);
    case "diamond":
    case "diamond-open":
      return poly([tip, at(L * 0.6, w * 0.8), at(L * 1.2, 0), at(L * 0.6, -w * 0.8)], kind === "diamond" ? true : "bg");
    case "circle":
    case "circle-open": {
      const c = at(w * 0.9);
      ctx.beginPath();
      ctx.arc(c.x, c.y, w * 0.9, 0, Math.PI * 2);
      if (kind === "circle") ctx.fill();
      else {
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.stroke();
      }
      return;
    }
    case "bar": {
      const a = at(1, w),
        b = at(1, -w);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      return;
    }
    default: {
      // ERD (crow's foot) family
      const many = kind === "erd-many" || kind === "erd-one-many" || kind === "erd-zero-many";
      const one = kind === "erd-one" || kind === "erd-only-one" || kind === "erd-one-many";
      const zero = kind === "erd-zero-one" || kind === "erd-zero-many";
      ctx.beginPath();
      if (many) {
        const base = at(L);
        for (const side of [w, -w]) {
          const e = at(0, side);
          ctx.moveTo(base.x, base.y);
          ctx.lineTo(e.x, e.y);
        }
      }
      const bar = (d: number) => {
        const a = at(d, w),
          b = at(d, -w);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      };
      if (one || kind === "erd-zero-one") bar(L * (many ? 1.25 : 0.55));
      if (kind === "erd-only-one") bar(L * 0.95);
      ctx.stroke();
      if (zero) {
        const c = at(L * 1.7);
        ctx.beginPath();
        ctx.arc(c.x, c.y, w * 0.7, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.stroke();
      }
    }
  }
}

export function drawLine(ctx: CanvasRenderingContext2D, geom: LineGeom, color: string, opts: { sw?: number; dash?: boolean; bs?: Item["bs"]; arrows?: Item["arrows"]; cs?: Cap; ce?: Cap } = {}, bg = "#ffffff") {
  const sw = opts.sw || 2.2,
    arrows = opts.arrows || "end";
  const { pts, bez } = geom;
  if (pts.length < 2) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = sw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(opts.bs === "dotted" ? [sw, sw * 2] : opts.dash || opts.bs === "dashed" ? [sw * 4, sw * 3] : []);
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
  const endFrom = bez ? bez[2] : pts[n - 2],
    startFrom = bez ? bez[1] : pts[1];
  if (opts.ce || opts.cs) {
    cap(ctx, pts[n - 1], endFrom, opts.ce ?? "none", color, sw, bg);
    cap(ctx, pts[0], startFrom, opts.cs ?? "none", color, sw, bg);
    return;
  }
  if (arrows !== "none") head(ctx, pts[n - 1], endFrom, color, sw);
  if (arrows === "both") head(ctx, pts[0], startFrom, color, sw);
}

/** The point at fraction p (0–1) along a polyline. */
export function pointAt(pts: Pt[], p: number): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let d = total * Math.max(0, Math.min(1, p));
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (d <= seg && seg > 0) return { x: pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * d) / seg, y: pts[i - 1].y + ((pts[i].y - pts[i - 1].y) * d) / seg };
    d -= seg;
  }
  return pts[pts.length - 1] ?? { x: 0, y: 0 };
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
export function drawLineLabel(ctx: CanvasRenderingContext2D, pts: Pt[], text: string, t: Theme, at = 0.5, fs = 13) {
  const m = pointAt(pts, at);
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
  // reply count / resolved tick
  const n = it.replies?.length ?? 0;
  if (n || it.resolved) {
    const bx = x + w,
      by = y,
      r = h * 0.26;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = it.resolved ? "#2b8a3e" : "#e5484d";
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${r * 1.2}px ${t.font}`;
    ctx.fillText(it.resolved ? "✓" : String(n), bx, by + 0.5);
  }
}

/** The text card shown next to a selected comment. */
export function drawCommentCard(ctx: CanvasRenderingContext2D, it: Item, t: Theme) {
  const W = 240,
    fs = 14,
    lh = fs * 1.35,
    pad = 12;
  const lines = wrap(ctx, it.text || tr("Empty comment"), W - pad * 2, fs, t.font).slice(0, 12);
  const H = pad * 2 + lh * (lines.length + 1) + (it.replies?.length ? lh : 0);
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
  ctx.fillText(it.author || tr("Comment"), x + pad, y + pad + lh / 2, W - pad * 2);
  ctx.font = `${fs}px ${t.font}`;
  lines.forEach((l, i) => ctx.fillText(l, x + pad, y + pad + lh * (i + 1.5)));
  const n = it.replies?.length ?? 0;
  if (n) {
    ctx.fillStyle = t.mute;
    ctx.font = `${fs - 2}px ${t.font}`;
    ctx.fillText(n === 1 ? tr("1 reply · open the thread to read") : tr("{0} replies · open the thread to read", n), x + pad, y + pad + lh * (lines.length + 1.5));
  }
}

/**
 * Draws one item in world coordinates. `zoom` is used for level of detail:
 * text too small to read is skipped, which keeps zoomed-out boards fast.
 */
export function drawItem(ctx: CanvasRenderingContext2D, it: Item, get: Getter, t: Theme, zoom: number, hideText = false, hideCell?: [number, number] | null) {
  if (it.rot && it.type !== "line" && it.type !== "comment") {
    const c = center(it);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate((it.rot * Math.PI) / 180);
    ctx.translate(-c.x, -c.y);
    drawItemInner(ctx, it, get, t, zoom, hideText, hideCell);
    ctx.restore();
    return;
  }
  drawItemInner(ctx, it, get, t, zoom, hideText, hideCell);
}

/** Applies an item's border settings (colour, width, style, opacity) and strokes the current path. */
function border(ctx: CanvasRenderingContext2D, it: Item, t: Theme, defW: number, defColor: string) {
  const w = it.sw ?? defW;
  if (w <= 0) return;
  ctx.strokeStyle = it.bc ? fillOf(it.bc, t) : defColor;
  ctx.lineWidth = w;
  ctx.setLineDash(it.bs === "dotted" ? [w, w * 2] : it.dash || it.bs === "dashed" ? [Math.max(6, w * 3), Math.max(5, w * 2.5)] : []);
  ctx.globalAlpha = it.bop ?? 1;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

function drawItemInner(ctx: CanvasRenderingContext2D, it: Item, get: Getter, t: Theme, zoom: number, hideText: boolean, hideCell?: [number, number] | null) {
  const c = fillOf(it.color, t);
  const op = it.op ?? 1;
  const showText = !hideText && !!it.text && (it.fit || (it.fs || 16) * zoom >= 3.5);
  switch (it.type) {
    case "sticky":
      ctx.globalAlpha = op;
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      ctx.fillRect(it.x + 1, it.y + 3, it.w, it.h);
      ctx.fillStyle = c;
      ctx.fillRect(it.x, it.y, it.w, it.h);
      ctx.globalAlpha = 1;
      if (showText) drawText(ctx, it, textOn(it.color, t, op), t, true, zoom);
      break;
    case "rect":
    case "ellipse":
    case "shape": {
      const kind: ShapeKind = it.type === "shape" ? it.shape || "rect" : it.type === "rect" ? "round" : "ellipse";
      const flip = it.fh || it.fv;
      if (flip) {
        const c = center(it);
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.scale(it.fh ? -1 : 1, it.fv ? -1 : 1);
        ctx.translate(-c.x, -c.y);
      }
      ctx.beginPath();
      shapePath(ctx, kind, it.x, it.y, it.w, it.h);
      if (it.color !== "none") {
        ctx.globalAlpha = op;
        ctx.fillStyle = c;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      border(ctx, it, t, 1.6, t.ink);
      if (kind === "cylinder" && (it.sw ?? 1.6) > 0) {
        ctx.strokeStyle = it.bc ? fillOf(it.bc, t) : t.ink;
        const e = Math.min(it.h * 0.15, 30);
        ctx.beginPath();
        ctx.ellipse(it.x + it.w / 2, it.y + e, it.w / 2, e, 0, 0, Math.PI);
        ctx.stroke();
      }
      if (flip) ctx.restore();
      if (showText) drawText(ctx, it, textOn(it.color, t, op), t, true, zoom);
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
      if (showText) drawText(ctx, it, textOn(it.color, t, op), t, true, zoom);
      break;
    case "text":
      ctx.globalAlpha = op;
      if (showText) drawText(ctx, it, c, t, false, zoom);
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
        ctx.fillText(it.text || tr("Frame"), it.x + 2, it.y - 11, it.w);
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
      if (it.pr && it.pr.length === pts.length) {
        // pen pressure: each segment as wide as the pressure at its ends
        const base = it.sw || 3;
        for (let i = 1; i < pts.length; i++) {
          ctx.lineWidth = base * (0.35 + 1.3 * ((it.pr[i - 1] + it.pr[i]) / 2));
          ctx.beginPath();
          ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
          ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "line": {
      const g = lineGeom(it, get);
      ctx.globalAlpha = op;
      drawLine(ctx, g, c, it, t.bg);
      ctx.globalAlpha = 1;
      if (!hideText && 13 * zoom >= 3.5) {
        if (it.labels?.length) for (const l of it.labels) drawLineLabel(ctx, g.pts, l.t, t, l.p, it.fs || 13);
        else if (it.text) drawLineLabel(ctx, g.pts, it.text, t);
      }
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
    case "icon":
      drawIcon(ctx, it, t, zoom, hideText);
      break;
    case "video": {
      // a recorded walkthrough: poster frame, play button, title and length
      const im = it.src ? getImage(it.src) : null;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, 10);
      ctx.clip();
      ctx.fillStyle = "#1d1d1f";
      ctx.fillRect(it.x, it.y, it.w, it.h);
      if (im?.complete && im.naturalWidth) ctx.drawImage(im, it.x, it.y, it.w, it.h);
      ctx.fillStyle = "rgba(0,0,0,.35)";
      ctx.fillRect(it.x, it.y, it.w, it.h);
      ctx.restore();
      const r = Math.min(it.w, it.h) * 0.14,
        cx = it.x + it.w / 2,
        cy = it.y + it.h / 2;
      ctx.fillStyle = "rgba(255,255,255,.92)";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1d1d1f";
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.35, cy - r * 0.5);
      ctx.lineTo(cx + r * 0.55, cy);
      ctx.lineTo(cx - r * 0.35, cy + r * 0.5);
      ctx.closePath();
      ctx.fill();
      if (!hideText && 13 * zoom >= 3.5) {
        ctx.font = `600 14px ${t.font}`;
        ctx.fillStyle = "#fff";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(it.text || "Talktrack", it.x + 12, it.y + 10, it.w - 24);
        if (it.dur) {
          const d = `${Math.floor(it.dur / 60)}:${String(Math.round(it.dur % 60)).padStart(2, "0")}`;
          ctx.textAlign = "right";
          ctx.textBaseline = "bottom";
          ctx.fillText(d, it.x + it.w - 12, it.y + it.h - 10);
        }
      }
      break;
    }
    case "table":
      drawTable(ctx, it, t, zoom, hideCell);
      break;
  }
}

/* ================= import ================= */

const CAPS: Cap[] = ["none", "arrow", "triangle", "stealth", "diamond", "diamond-open", "circle", "circle-open", "bar", "erd-one", "erd-many", "erd-only-one", "erd-zero-one", "erd-one-many", "erd-zero-many"];
function cleanRich(list: unknown[]): Para[] {
  return list.slice(0, 500).map((p) => {
    const o = (p ?? {}) as Record<string, unknown>;
    const r = (Array.isArray(o.r) ? o.r : []).slice(0, 500).map((x: unknown) => {
      const q = (x ?? {}) as Record<string, unknown>;
      const run: Para["r"][number] = { t: String(q.t ?? "").slice(0, 5000) };
      if (q.b) run.b = 1;
      if (q.i) run.i = 1;
      if (q.u) run.u = 1;
      if (q.s) run.s = 1;
      if (typeof q.c === "string") run.c = q.c.slice(0, 40);
      if (typeof q.a === "string" && /^https?:/.test(q.a)) run.a = q.a.slice(0, 500);
      return run;
    });
    const para: Para = { r };
    if (o.li === "ul" || o.li === "ol") para.li = o.li;
    if (typeof o.n === "number") para.n = o.n;
    return para;
  });
}

/** Cleans items from a file, an old snapshot or an importer. */
export function sanitize(list: unknown): Item[] {
  if (!Array.isArray(list)) throw new Error("No items list found.");
  const num = (v: unknown, d = 0) => (typeof v === "number" && isFinite(v) ? v : Number(v) || d);
  const end = (e: unknown): End => {
    const o = (e ?? {}) as Record<string, unknown>;
    if (typeof o.id === "string") {
      // keep exact attachment points (0–1 across the shape), e.g. from Miro
      const at: End = { id: o.id };
      if (typeof o.px === "number" && typeof o.py === "number") Object.assign(at, { px: Math.max(0, Math.min(1, o.px)), py: Math.max(0, Math.min(1, o.py)) });
      return at;
    }
    return { x: num(o.x), y: num(o.y) };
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
      if (typeof i.rot === "number" && isFinite(i.rot) && i.rot % 360) o.rot = i.rot % 360;
      if (i.ta === "l" || i.ta === "c" || i.ta === "r") o.ta = i.ta;
      if (i.va === "t" || i.va === "m" || i.va === "b") o.va = i.va;
      if (typeof i.tc === "string") o.tc = i.tc.slice(0, 32);
      if (typeof i.ff === "string") o.ff = i.ff.slice(0, 40);
      if (i.fit === true) o.fit = true;
      if (typeof i.bc === "string") o.bc = i.bc.slice(0, 32);
      if (i.bs === "solid" || i.bs === "dashed" || i.bs === "dotted") o.bs = i.bs;
      if (typeof i.bop === "number") o.bop = Math.max(0, Math.min(1, i.bop));
      if (typeof i.g === "string") o.g = i.g.slice(0, 60);
      if (typeof i.link === "string" && /^(#[\w-]+|https?:\/\/)/.test(i.link)) o.link = i.link.slice(0, 1000);
      if (i.fh === true) o.fh = true;
      if (i.fv === true) o.fv = true;
      if (Array.isArray(i.rich)) o.rich = cleanRich(i.rich);
      if (i.dash === true) o.dash = true;
      if (typeof i.op === "number") o.op = Math.max(0.05, Math.min(1, i.op));
      if (i.lock === true) o.lock = true;
      if (typeof i.layer === "string" && i.layer) o.layer = i.layer.slice(0, 40);
      if (i.data && typeof i.data === "object" && !Array.isArray(i.data)) {
        const d: Record<string, string> = {};
        for (const [k, v] of Object.entries(i.data as Record<string, unknown>).slice(0, 50)) if (k.trim()) d[k.trim().slice(0, 60)] = String(v ?? "").slice(0, 500);
        if (Object.keys(d).length) o.data = d;
      }
      if (i.dshow === true) o.dshow = true;
      if (i.reacts && typeof i.reacts === "object") {
        const r: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(i.reacts as Record<string, unknown>).slice(0, 20)) if (Array.isArray(v) && v.length) r[k.slice(0, 16)] = v.slice(0, 200).map((x) => String(x).slice(0, 80));
        if (Object.keys(r).length) o.reacts = r;
      }
      if (typeof i.priv === "string") o.priv = i.priv.slice(0, 80);
      if (type === "line") {
        o.from = end(i.from);
        o.to = end(i.to);
        if (i.route === "elbow" || i.route === "curve") o.route = i.route;
        if (i.arrows === "none" || i.arrows === "both") o.arrows = i.arrows;
        if (typeof i.text === "string" && i.text) o.text = i.text.slice(0, 200);
        if (CAPS.includes(i.cs as Cap)) o.cs = i.cs as Cap;
        if (CAPS.includes(i.ce as Cap)) o.ce = i.ce as Cap;
        if (Array.isArray(i.labels)) o.labels = i.labels.slice(0, 20).map((l: { t?: unknown; p?: unknown }) => ({ t: String(l?.t ?? "").slice(0, 300), p: Math.max(0, Math.min(1, num(l?.p, 0.5))) }));
        if (typeof i.fs === "number") o.fs = Math.min(100, Math.max(6, i.fs));
        return o;
      }
      o.text = String(i.text ?? "").slice(0, 20000);
      o.fs = Math.min(200, Math.max(6, num(i.fs, 16)));
      if (type === "shape") o.shape = SHAPES.includes(i.shape as ShapeKind) ? (i.shape as ShapeKind) : "rect";
      // images: hosted (https), embedded (data:) or stored by the desktop app (/images/…)
      const okSrc = (v: unknown) => typeof v === "string" && /^(https:|data:image\/|\/images\/[\w.-]+$)/.test(v);
      if ((type === "image" || type === "video") && okSrc(i.src)) o.src = i.src as string;
      if (type === "video") {
        if (typeof i.media === "string" && /^(https:|\/images\/[\w.-]+$)/.test(i.media)) o.media = i.media;
        if (typeof i.dur === "number") o.dur = Math.max(0, i.dur);
      }
      if (type === "comment") {
        if (typeof i.author === "string") o.author = i.author.slice(0, 80);
        if (typeof i.at === "number") o.at = i.at;
        if (i.resolved === true) o.resolved = true;
        if (Array.isArray(i.replies)) o.replies = i.replies.slice(0, 300).map((r: { by?: unknown; at?: unknown; text?: unknown }) => ({ by: String(r?.by ?? "").slice(0, 80), at: num(r?.at), text: String(r?.text ?? "").slice(0, 5000) }));
      }
      if (type === "icon") {
        o.d = typeof i.d === "string" ? i.d.slice(0, 8000) : "";
        if (typeof i.icon === "string") o.icon = i.icon.slice(0, 60);
      }
      if (type === "table") {
        const rows = (Array.isArray(i.rows) ? i.rows : [[""]]).slice(0, 200).map((r: unknown) => (Array.isArray(r) ? r : []).slice(0, 40).map((c: unknown) => String(c ?? "").slice(0, 2000)));
        const n = Math.max(1, ...rows.map((r: string[]) => r.length));
        o.rows = rows.map((r: string[]) => [...r, ...Array(n - r.length).fill("")]);
        o.cw = Array.isArray(i.cw) && i.cw.length === n ? i.cw.map((v: unknown) => Math.max(0.1, num(v, 1))) : Array(n).fill(1);
        o.fs = Math.min(60, Math.max(8, num(i.fs, 14)));
      }
      if (type === "path" && Array.isArray(i.pr) && Array.isArray(i.pts) && i.pr.length === i.pts.length) o.pr = i.pr.slice(0, 20000).map((v: unknown) => Math.max(0, Math.min(1, num(v, 0.5))));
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
