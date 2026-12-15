import { ITEM_TYPES, type Box, type End, type Item, type Pt, type Theme } from "./types";

export type Getter = (id: string) => Item | undefined;

/* ---------- geometry ---------- */

export const center = (it: Box): Pt => ({ x: it.x + it.w / 2, y: it.y + it.h / 2 });

function clipTo(it: Item, p: Pt): Pt {
  const c = center(it);
  const dx = p.x - c.x,
    dy = p.y - c.y;
  if (!dx && !dy) return c;
  const hw = it.w / 2 + 5,
    hh = it.h / 2 + 5;
  let t = it.type === "ellipse" ? 1 / Math.hypot(dx / hw, dy / hh) : Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
  t = Math.min(t, 1);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

const endItem = (e: End | undefined, get: Getter) => (e && "id" in e ? get(e.id) : undefined);
const endPt = (e: End | undefined): Pt => (e && "x" in e ? e : { x: 0, y: 0 });

/** Start and end points of a connector, clipped to the edges of the items it joins. */
export function ends(l: Pick<Item, "from" | "to">, get: Getter): [Pt, Pt] {
  const A = endItem(l.from, get),
    B = endItem(l.to, get);
  const a = A ? center(A) : endPt(l.from),
    b = B ? center(B) : endPt(l.to);
  return [A ? clipTo(A, b) : a, B ? clipTo(B, a) : b];
}

export function bbox(it: Item, get: Getter): Box {
  if (it.type === "line") {
    const [a, b] = ends(it, get);
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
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

export function pathPoints(it: Item): Pt[] {
  const sx = it.w0 && it.w0 > 0 ? it.w / it.w0 : 1,
    sy = it.h0 && it.h0 > 0 ? it.h / it.h0 : 1;
  return (it.pts ?? []).map((p) => ({ x: it.x + p[0] * sx, y: it.y + p[1] * sy }));
}

/** Topmost item under a world point. `list` must be sorted bottom → top. */
export function hitTest(list: Item[], p: Pt, get: Getter, zoom: number): Item | null {
  const tol = 8 / zoom;
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i];
    switch (it.type) {
      case "frame":
        if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y - 32 && p.y <= it.y) return it;
        break;
      case "line": {
        const [a, b] = ends(it, get);
        if (distSeg(p, a, b) < tol) return it;
        break;
      }
      case "path": {
        if (p.x < it.x - tol || p.y < it.y - tol || p.x > it.x + it.w + tol || p.y > it.y + it.h + tol) break;
        const pts = pathPoints(it);
        for (let j = 1; j < pts.length; j++) if (distSeg(p, pts[j - 1], pts[j]) < tol) return it;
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

/* ---------- colours ---------- */

const DARK_FILLS = ["#e5484d", "#2f5bff"];
export const fillOf = (c: string, t: Theme) => (c === "ink" ? t.ink : c);
export const textOn = (c: string, t: Theme) => (c === "ink" ? t.bg : DARK_FILLS.includes(c) ? "#ffffff" : "#1d1d1f");

/* ---------- text ---------- */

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

function drawText(ctx: CanvasRenderingContext2D, it: Item, color: string, t: Theme, centered: boolean) {
  const fs = it.fs || 16,
    pad = centered ? 12 : 4,
    lh = fs * 1.3;
  const lines = wrap(ctx, it.text || "", it.w - pad * 2, fs, t.font);
  const max = Math.max(1, Math.floor((it.h - pad * 2) / lh + 0.2));
  const shown = lines.slice(0, max);
  ctx.font = `${fs}px ${t.font}`;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.textAlign = centered ? "center" : "left";
  const x = centered ? it.x + it.w / 2 : it.x + pad;
  let y = centered ? it.y + it.h / 2 - (shown.length * lh) / 2 + lh / 2 : it.y + pad + lh / 2;
  for (const l of shown) {
    ctx.fillText(l, x, y);
    y += lh;
  }
}

/* ---------- drawing ---------- */

export function arrow(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, color: string, width = 2.2) {
  const g = Math.atan2(b.y - a.y, b.x - a.x),
    L = 13;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x - Math.cos(g) * 6, b.y - Math.sin(g) * 6);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - L * Math.cos(g - 0.42), b.y - L * Math.sin(g - 0.42));
  ctx.lineTo(b.x - L * Math.cos(g + 0.42), b.y - L * Math.sin(g + 0.42));
  ctx.closePath();
  ctx.fill();
}

/**
 * Draws one item in world coordinates. `zoom` is used for level of detail:
 * text too small to read is skipped, which keeps zoomed-out boards fast.
 */
export function drawItem(ctx: CanvasRenderingContext2D, it: Item, get: Getter, t: Theme, zoom: number, hideText = false) {
  const c = fillOf(it.color, t);
  const showText = !hideText && !!it.text && (it.fs || 16) * zoom >= 3.5;
  switch (it.type) {
    case "sticky":
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      ctx.fillRect(it.x + 1, it.y + 3, it.w, it.h);
      ctx.fillStyle = c;
      ctx.fillRect(it.x, it.y, it.w, it.h);
      if (showText) drawText(ctx, it, textOn(it.color, t), t, true);
      break;
    case "rect":
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, Math.min(10, it.w / 2, it.h / 2));
      ctx.fillStyle = c;
      ctx.fill();
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      if (showText) drawText(ctx, it, textOn(it.color, t), t, true);
      break;
    case "ellipse":
      ctx.beginPath();
      ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, it.w / 2, it.h / 2, 0, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      if (showText) drawText(ctx, it, textOn(it.color, t), t, true);
      break;
    case "text":
      if (showText) drawText(ctx, it, c, t, false);
      break;
    case "frame":
      ctx.beginPath();
      ctx.roundRect(it.x, it.y, it.w, it.h, 6);
      ctx.fillStyle = it.color === "#ffffff" ? t.frame : c;
      ctx.fill();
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
      ctx.strokeStyle = c;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      break;
    }
    case "line": {
      const [a, b] = ends(it, get);
      arrow(ctx, a, b, c);
      break;
    }
  }
}

/* ---------- import ---------- */

/** Cleans items from a file, an old snapshot or the first prototype's JSON. */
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
      if (type === "line") {
        o.from = end(i.from);
        o.to = end(i.to);
        return o;
      }
      o.text = String(i.text ?? "").slice(0, 20000);
      o.fs = Math.min(200, Math.max(6, num(i.fs, 16)));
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
