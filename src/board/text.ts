/**
 * Text: parsing Miro-style HTML into formatted paragraphs, laying them out with word wrap,
 * auto-fitting the font size to a box, and drawing them on a canvas.
 * Shared by the board, exports and (parsing only) the server-side Miro importer.
 */
import type { Para, Run } from "./types";

/* ================= fonts ================= */

/** Miro font keys → CSS font stacks (the named font is used when installed, else a close fallback). */
export const FONTS: Record<string, string> = {
  arial: "Arial, Helvetica, sans-serif",
  open_sans: '"Open Sans", Arial, sans-serif',
  roboto: "Roboto, Arial, sans-serif",
  roboto_condensed: '"Roboto Condensed", "Arial Narrow", sans-serif',
  roboto_mono: '"Roboto Mono", ui-monospace, monospace',
  roboto_slab: '"Roboto Slab", Georgia, serif',
  noto_sans: '"Noto Sans", Arial, sans-serif',
  pt_sans: '"PT Sans", Arial, sans-serif',
  pt_sans_narrow: '"PT Sans Narrow", "Arial Narrow", sans-serif',
  pt_serif: '"PT Serif", Georgia, serif',
  plex_sans: '"IBM Plex Sans", Arial, sans-serif',
  plex_serif: '"IBM Plex Serif", Georgia, serif',
  plex_mono: '"IBM Plex Mono", ui-monospace, monospace',
  georgia: "Georgia, serif",
  times_new_roman: '"Times New Roman", Times, serif',
  eb_garamond: '"EB Garamond", Garamond, Georgia, serif',
  tiempos_text: "Georgia, serif",
  formular: "Arial, sans-serif",
  spoof: "Arial, sans-serif",
  abril_fatface: '"Abril Fatface", Georgia, serif',
  bangers: 'Bangers, Impact, fantasy',
  graduate: "Graduate, Georgia, serif",
  gravitas_one: '"Gravitas One", Georgia, serif',
  fredoka_one: '"Fredoka One", "Arial Rounded MT Bold", sans-serif',
  nixie_one: '"Nixie One", Georgia, serif',
  permanent_marker: '"Permanent Marker", "Comic Sans MS", cursive',
  rammetto_one: '"Rammetto One", Impact, sans-serif',
  titan_one: '"Titan One", Impact, sans-serif',
  caveat: 'Caveat, "Comic Sans MS", cursive',
  lemon_tuesday: '"Lemon Tuesday", "Comic Sans MS", cursive',
};
export const fontStack = (ff: string | undefined, base: string) => (ff && FONTS[ff] ? FONTS[ff] : base);

/* ================= HTML → paragraphs ================= */

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] ?? m),
  );

/** Parses the small HTML subset Miro uses (p, br, b/strong, i/em, u, s, span color, a, ul/ol/li). No DOM needed. */
export function htmlToParas(html: string): Para[] {
  const paras: Para[] = [];
  let cur: Para = { r: [] };
  const style: { b: number; i: number; u: number; s: number; c: (string | undefined)[]; a: (string | undefined)[] } = { b: 0, i: 0, u: 0, s: 0, c: [], a: [] };
  const lists: { type: "ul" | "ol"; n: number }[] = [];
  const push = () => {
    // drop empty trailing runs, keep empty paragraphs (blank lines)
    paras.push(cur);
    cur = { r: [] };
  };
  const re = /<\/?([a-z0-9]+)([^>]*)>|([^<]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[3] !== undefined) {
      const t = decode(m[3]);
      if (!t) continue;
      const run: Run = { t };
      if (style.b) run.b = 1;
      if (style.i) run.i = 1;
      if (style.u) run.u = 1;
      if (style.s) run.s = 1;
      const c = style.c[style.c.length - 1];
      if (c) run.c = c;
      const a = style.a[style.a.length - 1];
      if (a) run.a = a;
      cur.r.push(run);
      continue;
    }
    const tag = m[1].toLowerCase(),
      close = m[0][1] === "/",
      attrs = m[2] || "";
    const color = () => {
      const c = attrs.match(/color\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/i);
      return c ? c[1] : undefined;
    };
    switch (tag) {
      case "p":
      case "div":
      case "h1":
      case "h2":
      case "h3":
        if (!close) {
          if (cur.r.length) push();
          if (tag[0] === "h") style.b++;
        } else {
          push();
          if (tag[0] === "h") style.b--;
        }
        break;
      case "br":
        push();
        break;
      case "li":
        if (!close) {
          if (cur.r.length) push();
          const l = lists[lists.length - 1];
          cur.li = l?.type ?? "ul";
          if (l) cur.n = ++l.n;
        } else if (cur.r.length) push();
        break;
      case "ul":
      case "ol":
        if (!close) lists.push({ type: tag, n: 0 });
        else lists.pop();
        break;
      case "b":
      case "strong":
        style.b += close ? -1 : 1;
        break;
      case "i":
      case "em":
        style.i += close ? -1 : 1;
        break;
      case "u":
        style.u += close ? -1 : 1;
        break;
      case "s":
      case "strike":
      case "del":
        style.s += close ? -1 : 1;
        break;
      case "span":
      case "font":
        if (close) style.c.pop();
        else style.c.push(color());
        break;
      case "a":
        if (close) style.a.pop();
        else style.a.push(attrs.match(/href\s*=\s*"([^"]*)"/i)?.[1]);
        break;
    }
    style.b = Math.max(0, style.b);
    style.i = Math.max(0, style.i);
    style.u = Math.max(0, style.u);
    style.s = Math.max(0, style.s);
  }
  if (cur.r.length) push();
  // trim trailing empty paragraphs
  while (paras.length && !paras[paras.length - 1].r.some((r) => r.t.trim())) paras.pop();
  return paras;
}

export const parasToText = (p: Para[]) => p.map((x) => (x.li === "ul" ? "• " : x.li === "ol" ? `${x.n ?? 1}. ` : "") + x.r.map((r) => r.t).join("")).join("\n");
export const textToParas = (t: string): Para[] => t.split("\n").map((l) => ({ r: l ? [{ t: l }] : [] }));
/** True when paragraphs carry formatting worth keeping (otherwise plain text is enough). */
export const isRich = (p: Para[]) => p.some((x) => x.li || x.r.some((r) => r.b || r.i || r.u || r.s || r.c || r.a));

/* ================= layout ================= */

type Seg = { t: string; font: string; color?: string; u?: 1; s?: 1; w: number };
export type Line = { segs: Seg[]; w: number; indent: number; bullet?: string };
const cache = new Map<string, Line[]>();

const fontOf = (r: Run, fs: number, family: string, weight = 400) => `${r.i ? "italic " : ""}${r.b ? 700 : weight} ${fs}px ${family}`;

/** Word-wraps formatted paragraphs to a width. */
export function layout(ctx: CanvasRenderingContext2D, paras: Para[], maxW: number, fs: number, family: string, weight = 400): Line[] {
  const key = `${fs}|${Math.round(maxW)}|${family}|${weight}|${JSON.stringify(paras)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const lines: Line[] = [];
  const measure = (t: string, font: string) => {
    ctx.font = font;
    return ctx.measureText(t).width;
  };
  for (const p of paras) {
    const bullet = p.li === "ul" ? "•" : p.li === "ol" ? `${p.n ?? 1}.` : undefined;
    const indent = bullet ? fs * 1.3 : 0;
    const width = Math.max(fs, maxW - indent);
    // split runs into words, keeping spaces attached to the preceding word
    const words: Seg[] = [];
    for (const r of p.r) {
      const font = fontOf(r, fs, family, weight);
      for (const piece of r.t.split(/(?<=\s)/)) if (piece) words.push({ t: piece, font, color: r.c, u: r.u, s: r.s, w: measure(piece, font) });
    }
    let line: Line = { segs: [], w: 0, indent, bullet };
    const flush = () => {
      lines.push(line);
      line = { segs: [], w: 0, indent };
    };
    for (const wd of words) {
      if (line.w + wd.w > width && line.segs.length && wd.t.trim()) flush();
      if (wd.w > width) {
        // break a long word by characters
        let chunk = "";
        for (const ch of wd.t) {
          const cw = measure(chunk + ch, wd.font);
          if (line.w + cw > width && (chunk || line.segs.length)) {
            if (chunk) line.segs.push({ ...wd, t: chunk, w: measure(chunk, wd.font) }), (line.w += measure(chunk, wd.font));
            flush();
            chunk = "";
          }
          chunk += ch;
        }
        if (chunk) {
          const w = measure(chunk, wd.font);
          line.segs.push({ ...wd, t: chunk, w });
          line.w += w;
        }
        continue;
      }
      line.segs.push(wd);
      line.w += wd.w;
    }
    // trailing spaces don't count for alignment
    const last = line.segs[line.segs.length - 1];
    if (last && /\s$/.test(last.t)) line.w -= measure(last.t, last.font) - measure(last.t.trimEnd(), last.font);
    lines.push(line);
  }
  if (cache.size > 3000) cache.clear();
  cache.set(key, lines);
  return lines;
}

/** Largest font size (≤ max) at which the text fits the box. */
export function fitSize(ctx: CanvasRenderingContext2D, paras: Para[], w: number, h: number, family: string, max = 64, min = 6) {
  const key = `fit|${Math.round(w)}|${Math.round(h)}|${family}|${max}|${JSON.stringify(paras)}`;
  const c = cache.get(key) as unknown as number | undefined;
  if (typeof c === "number") return c;
  let lo = min,
    hi = max;
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2;
    const L = layout(ctx, paras, w, mid, family);
    const tooWide = L.some((l) => l.w + l.indent > w + 0.5);
    if (L.length * mid * 1.3 <= h && !tooWide) lo = mid;
    else hi = mid;
  }
  const out = Math.floor(lo * 2) / 2;
  (cache as unknown as Map<string, number>).set(key, out);
  return out;
}

/** Draws laid-out text into a box with alignment. Lines that don't fit are cut unless `overflow`. */
export function drawLines(
  ctx: CanvasRenderingContext2D,
  lines: Line[],
  box: { x: number; y: number; w: number; h: number },
  fs: number,
  color: string,
  ta: "l" | "c" | "r" = "c",
  va: "t" | "m" | "b" = "m",
  overflow = false,
) {
  const lh = fs * 1.3;
  const max = overflow ? lines.length : Math.max(1, Math.floor(box.h / lh + 0.2));
  const shown = lines.slice(0, max);
  const total = shown.length * lh;
  let y = va === "t" ? box.y : va === "b" ? box.y + box.h - total : box.y + box.h / 2 - total / 2;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (const l of shown) {
    const lineW = l.w + l.indent;
    let x = ta === "l" ? box.x : ta === "r" ? box.x + box.w - lineW : box.x + (box.w - lineW) / 2;
    const cy = y + lh / 2;
    if (l.bullet) {
      ctx.font = `${fs}px ${l.segs[0]?.font.split("px ")[1] ?? "sans-serif"}`;
      ctx.fillStyle = color;
      ctx.fillText(l.bullet, x, cy);
    }
    x += l.indent;
    for (const s of l.segs) {
      ctx.font = s.font;
      ctx.fillStyle = s.color || color;
      ctx.fillText(s.t, x, cy);
      if (s.u || s.s) {
        const tw = ctx.measureText(s.t.trimEnd()).width;
        ctx.fillRect(x, s.u ? cy + fs * 0.45 : cy, tw, Math.max(1, fs / 14));
      }
      x += s.w;
    }
    y += lh;
  }
  return total;
}

/** Height the text needs at a width (for sizing imported text boxes). */
export function measureHeight(ctx: CanvasRenderingContext2D, paras: Para[], w: number, fs: number, family: string) {
  return layout(ctx, paras, w, fs, family).length * fs * 1.3;
}

/** After an import, size text boxes to their text (Miro text boxes size to their content). */
export function growTextBoxes(items: import("./types").Item[], baseFont: string) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  for (const it of items) {
    if (it.type !== "text" && !(it.type === "shape" && it.sw === 0 && it.va === "t")) continue;
    const paras = it.rich ?? textToParas(it.text || "");
    const fs = it.fs || 16;
    const need = measureHeight(ctx, paras, Math.max(8, it.w - 8), fs, fontStack(it.ff, baseFont)) + 8;
    if (need > it.h) {
      // grow around the centre, which is where Miro positions text
      it.y -= (Math.ceil(need) - it.h) / 2;
      it.h = Math.ceil(need);
    }
  }
  return items;
}
