/**
 * SVG export: a stand-in for CanvasRenderingContext2D that records the same drawing calls the board
 * uses and writes them out as SVG elements, so the SVG matches what's on screen.
 */
type M = [number, number, number, number, number, number];
type State = {
  m: M;
  fill: string;
  stroke: string;
  lw: number;
  cap: CanvasLineCap;
  join: CanvasLineJoin;
  dash: number[];
  alpha: number;
  font: string;
  align: CanvasTextAlign;
  base: CanvasTextBaseline;
  clip: string | null;
};
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => (Math.abs(v) < 1e-6 ? "0" : String(Math.round(v * 100) / 100));

/** A Path2D that remembers the SVG text it was made from (patched in while exporting). */
class RecPath {
  d: string;
  constructor(d?: string | RecPath) {
    this.d = typeof d === "string" ? d : d instanceof RecPath ? d.d : "";
  }
  addPath(p: RecPath) {
    this.d += " " + p.d;
  }
  moveTo(x: number, y: number) {
    this.d += ` M${n(x)} ${n(y)}`;
  }
  lineTo(x: number, y: number) {
    this.d += ` L${n(x)} ${n(y)}`;
  }
  closePath() {
    this.d += " Z";
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.d += ` C${n(a)} ${n(b)} ${n(c)} ${n(d)} ${n(e)} ${n(f)}`;
  }
  quadraticCurveTo(a: number, b: number, c: number, d: number) {
    this.d += ` Q${n(a)} ${n(b)} ${n(c)} ${n(d)}`;
  }
  rect(x: number, y: number, w: number, h: number) {
    this.d += ` M${n(x)} ${n(y)} h${n(w)} v${n(h)} h${n(-w)} Z`;
  }
}

export class SvgContext {
  private s: State;
  private stack: State[] = [];
  private path: string[] = [];
  private cur: [number, number] | null = null;
  private start: [number, number] | null = null;
  private out: string[] = [];
  private defs: string[] = [];
  private ids = 0;
  private measurer = document.createElement("canvas").getContext("2d")!;
  canvas = { width: 0, height: 0 };
  constructor(
    public width: number,
    public height: number,
  ) {
    this.s = { m: [1, 0, 0, 1, 0, 0], fill: "#000", stroke: "#000", lw: 1, cap: "butt", join: "miter", dash: [], alpha: 1, font: "10px sans-serif", align: "start", base: "alphabetic", clip: null };
    this.canvas = { width, height };
  }
  /* ---- state ---- */
  save() {
    this.stack.push({ ...this.s, dash: [...this.s.dash], m: [...this.s.m] as M });
  }
  restore() {
    const s = this.stack.pop();
    if (s) this.s = s;
  }
  setTransform(a: number | DOMMatrix2DInit, b = 0, c = 0, d = 1, e = 0, f = 0) {
    if (typeof a === "object") this.s.m = [a.a ?? 1, a.b ?? 0, a.c ?? 0, a.d ?? 1, a.e ?? 0, a.f ?? 0];
    else this.s.m = [a, b, c, d, e, f];
  }
  resetTransform() {
    this.s.m = [1, 0, 0, 1, 0, 0];
  }
  getTransform() {
    const [a, b, c, d, e, f] = this.s.m;
    return new DOMMatrix([a, b, c, d, e, f]);
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.s.m = mul(this.s.m, [a, b, c, d, e, f]);
  }
  translate(x: number, y: number) {
    this.transform(1, 0, 0, 1, x, y);
  }
  scale(x: number, y: number) {
    this.transform(x, 0, 0, y, 0, 0);
  }
  rotate(r: number) {
    const c = Math.cos(r),
      s = Math.sin(r);
    this.transform(c, s, -s, c, 0, 0);
  }
  set fillStyle(v: string | CanvasGradient | CanvasPattern) {
    this.s.fill = typeof v === "string" ? v : "#888";
  }
  get fillStyle() {
    return this.s.fill;
  }
  set strokeStyle(v: string | CanvasGradient | CanvasPattern) {
    this.s.stroke = typeof v === "string" ? v : "#888";
  }
  get strokeStyle() {
    return this.s.stroke;
  }
  set lineWidth(v: number) {
    this.s.lw = v;
  }
  get lineWidth() {
    return this.s.lw;
  }
  set lineCap(v: CanvasLineCap) {
    this.s.cap = v;
  }
  get lineCap() {
    return this.s.cap;
  }
  set lineJoin(v: CanvasLineJoin) {
    this.s.join = v;
  }
  get lineJoin() {
    return this.s.join;
  }
  set globalAlpha(v: number) {
    this.s.alpha = v;
  }
  get globalAlpha() {
    return this.s.alpha;
  }
  set font(v: string) {
    this.s.font = v;
  }
  get font() {
    return this.s.font;
  }
  set textAlign(v: CanvasTextAlign) {
    this.s.align = v;
  }
  get textAlign() {
    return this.s.align;
  }
  set textBaseline(v: CanvasTextBaseline) {
    this.s.base = v;
  }
  get textBaseline() {
    return this.s.base;
  }
  // unsupported extras are accepted and ignored
  shadowBlur = 0;
  shadowColor = "transparent";
  shadowOffsetX = 0;
  shadowOffsetY = 0;
  imageSmoothingEnabled = true;
  globalCompositeOperation = "source-over";
  setLineDash(d: number[]) {
    this.s.dash = [...d];
  }
  getLineDash() {
    return this.s.dash;
  }
  measureText(t: string) {
    this.measurer.font = this.s.font;
    return this.measurer.measureText(t);
  }
  /* ---- paths ---- */
  private tp(x: number, y: number): [number, number] {
    const m = this.s.m;
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }
  private scaleF() {
    const m = this.s.m;
    return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  }
  beginPath() {
    this.path = [];
    this.cur = this.start = null;
  }
  moveTo(x: number, y: number) {
    const p = this.tp(x, y);
    this.path.push(`M${n(p[0])} ${n(p[1])}`);
    this.cur = this.start = [x, y];
  }
  lineTo(x: number, y: number) {
    if (!this.cur) return this.moveTo(x, y);
    const p = this.tp(x, y);
    this.path.push(`L${n(p[0])} ${n(p[1])}`);
    this.cur = [x, y];
  }
  closePath() {
    this.path.push("Z");
    if (this.start) this.cur = this.start;
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number) {
    if (!this.cur) this.moveTo(a, b);
    const p1 = this.tp(a, b),
      p2 = this.tp(c, d),
      p3 = this.tp(e, f);
    this.path.push(`C${n(p1[0])} ${n(p1[1])} ${n(p2[0])} ${n(p2[1])} ${n(p3[0])} ${n(p3[1])}`);
    this.cur = [e, f];
  }
  quadraticCurveTo(a: number, b: number, c: number, d: number) {
    if (!this.cur) this.moveTo(a, b);
    const p1 = this.tp(a, b),
      p2 = this.tp(c, d);
    this.path.push(`Q${n(p1[0])} ${n(p1[1])} ${n(p2[0])} ${n(p2[1])}`);
    this.cur = [c, d];
  }
  /** Elliptical arc as cubic Béziers (works under any transform). */
  ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw = false) {
    let sweep = a1 - a0;
    if (!ccw && sweep < 0) sweep = (sweep % (Math.PI * 2)) + Math.PI * 2;
    if (ccw && sweep > 0) sweep = (sweep % (Math.PI * 2)) - Math.PI * 2;
    if (Math.abs(a1 - a0) >= Math.PI * 2 - 1e-9) sweep = ccw ? -Math.PI * 2 : Math.PI * 2;
    const cr = Math.cos(rot),
      sr = Math.sin(rot);
    const pt = (a: number): [number, number] => {
      const x = rx * Math.cos(a),
        y = ry * Math.sin(a);
      return [cx + x * cr - y * sr, cy + x * sr + y * cr];
    };
    const dpt = (a: number): [number, number] => {
      const x = -rx * Math.sin(a),
        y = ry * Math.cos(a);
      return [x * cr - y * sr, x * sr + y * cr];
    };
    const segs = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
    const step = sweep / segs;
    const k = (4 / 3) * Math.tan(step / 4);
    const s0 = pt(a0);
    if (this.cur) this.lineTo(s0[0], s0[1]);
    else this.moveTo(s0[0], s0[1]);
    for (let i = 0; i < segs; i++) {
      const t0 = a0 + i * step,
        t1 = t0 + step;
      const p0 = pt(t0),
        p1 = pt(t1),
        d0 = dpt(t0),
        d1 = dpt(t1);
      this.bezierCurveTo(p0[0] + k * d0[0], p0[1] + k * d0[1], p1[0] - k * d1[0], p1[1] - k * d1[1], p1[0], p1[1]);
    }
  }
  arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw = false) {
    this.ellipse(cx, cy, r, r, 0, a0, a1, ccw);
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number) {
    const [x0, y0] = this.cur ?? [x1, y1];
    const v1 = [x0 - x1, y0 - y1],
      v2 = [x2 - x1, y2 - y1];
    const l1 = Math.hypot(v1[0], v1[1]),
      l2 = Math.hypot(v2[0], v2[1]);
    const ang = Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2 || 1))));
    if (!r || !l1 || !l2 || ang < 1e-6 || Math.abs(ang - Math.PI) < 1e-6) return this.lineTo(x1, y1);
    const t = r / Math.tan(ang / 2);
    const p1 = [x1 + (v1[0] / l1) * t, y1 + (v1[1] / l1) * t],
      p2 = [x1 + (v2[0] / l2) * t, y1 + (v2[1] / l2) * t];
    const bis = [v1[0] / l1 + v2[0] / l2, v1[1] / l1 + v2[1] / l2];
    const bl = Math.hypot(bis[0], bis[1]);
    const dc = r / Math.sin(ang / 2);
    const c = [x1 + (bis[0] / bl) * dc, y1 + (bis[1] / bl) * dc];
    const s = Math.atan2(p1[1] - c[1], p1[0] - c[0]),
      e = Math.atan2(p2[1] - c[1], p2[0] - c[0]);
    const cross = v1[0] * v2[1] - v1[1] * v2[0];
    this.lineTo(p1[0], p1[1]);
    this.ellipse(c[0], c[1], r, r, 0, s, e, cross > 0);
  }
  rect(x: number, y: number, w: number, h: number) {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }
  roundRect(x: number, y: number, w: number, h: number, r: number | number[] = 0) {
    const rr = Math.min(Array.isArray(r) ? Number(r[0]) || 0 : r, Math.abs(w) / 2, Math.abs(h) / 2);
    if (!rr) return this.rect(x, y, w, h);
    this.moveTo(x + rr, y);
    this.arcTo(x + w, y, x + w, y + h, rr);
    this.arcTo(x + w, y + h, x, y + h, rr);
    this.arcTo(x, y + h, x, y, rr);
    this.arcTo(x, y, x + w, y, rr);
    this.closePath();
  }
  /* ---- painting ---- */
  private common() {
    const a = this.s.alpha < 1 ? ` opacity="${n(this.s.alpha)}"` : "";
    const c = this.s.clip ? ` clip-path="url(#${this.s.clip})"` : "";
    return a + c;
  }
  private strokeAttrs(scale: number) {
    const d = this.s.dash.length ? ` stroke-dasharray="${this.s.dash.map((v) => n(v * scale)).join(" ")}"` : "";
    return ` stroke="${esc(this.s.stroke)}" stroke-width="${n(this.s.lw * scale)}" stroke-linecap="${this.s.cap}" stroke-linejoin="${this.s.join}"${d}`;
  }
  private matrixAttr() {
    const m = this.s.m;
    return ` transform="matrix(${m.map(n).join(" ")})"`;
  }
  fill(a?: RecPath | CanvasFillRule, rule?: CanvasFillRule) {
    if (a instanceof RecPath) return this.out.push(`<path d="${a.d}"${this.matrixAttr()} fill="${esc(this.s.fill)}"${rule === "evenodd" ? ' fill-rule="evenodd"' : ""}${this.common()}/>`);
    if (!this.path.length) return;
    this.out.push(`<path d="${this.path.join(" ")}" fill="${esc(this.s.fill)}"${a === "evenodd" ? ' fill-rule="evenodd"' : ""}${this.common()}/>`);
  }
  stroke(p?: RecPath) {
    if (p instanceof RecPath) return this.out.push(`<path d="${p.d}"${this.matrixAttr()} fill="none"${this.strokeAttrs(1)}${this.common()}/>`);
    if (!this.path.length) return;
    this.out.push(`<path d="${this.path.join(" ")}" fill="none"${this.strokeAttrs(this.scaleF())}${this.common()}/>`);
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const keep = this.path;
    this.path = [];
    this.rect(x, y, w, h);
    this.fill();
    this.path = keep;
  }
  strokeRect(x: number, y: number, w: number, h: number) {
    const keep = this.path;
    this.path = [];
    this.rect(x, y, w, h);
    this.stroke();
    this.path = keep;
  }
  clearRect() {}
  clip(a?: RecPath | CanvasFillRule) {
    const id = `c${++this.ids}`;
    const d = a instanceof RecPath ? `<path d="${a.d}"${this.matrixAttr()}/>` : `<path d="${this.path.join(" ")}"/>`;
    this.defs.push(`<clipPath id="${id}"${this.s.clip ? ` clip-path="url(#${this.s.clip})"` : ""}>${d}</clipPath>`);
    this.s.clip = id;
  }
  /** The last text element, so the words of one line (drawn one run at a time) become one element. */
  private lastText: { i: number; key: string; tx: number; ty: number; end: number; text: string; head: string } | null = null;
  fillText(text: string, x: number, y: number) {
    if (!text) return;
    const m = mul(this.s.m, [1, 0, 0, 1, x, y]);
    const sc = this.scaleF();
    const width = this.measureText(text).width * sc;
    const key = `${this.s.font}|${this.s.fill}|${this.s.alpha}|${this.s.clip}|${this.s.base}|${this.s.align}|${n(m[0])},${n(m[1])},${n(m[2])},${n(m[3])}`;
    const L = this.lastText;
    if (L && L.key === key && this.s.align !== "center" && this.s.align !== "right" && this.s.align !== "end" && Math.abs(L.ty - m[5]) < 0.05 && Math.abs(L.end - m[4]) < 0.6 && L.i === this.out.length - 1) {
      L.text += text;
      L.end = m[4] + width;
      this.out[L.i] = `${L.head}${esc(L.text)}</text>`;
      return;
    }
    const anchor = this.s.align === "center" ? "middle" : this.s.align === "right" || this.s.align === "end" ? "end" : "start";
    const base = this.s.base === "middle" ? "central" : this.s.base === "top" || this.s.base === "hanging" ? "text-before-edge" : this.s.base === "bottom" ? "text-after-edge" : "alphabetic";
    const f = this.s.font.match(/^(.*?)(\d+(?:\.\d+)?)px\s+(.*)$/);
    const pre = f?.[1] ?? "";
    const weight = pre.match(/\b(bold|[1-9]00)\b/)?.[1];
    const italic = /italic/.test(pre);
    const head = `<text transform="matrix(${m.map(n).join(" ")})" font-size="${f ? n(+f[2]) : 10}" font-family="${esc(f?.[3] ?? "sans-serif")}"${weight ? ` font-weight="${weight}"` : ""}${italic ? ' font-style="italic"' : ""} text-anchor="${anchor}" dominant-baseline="${base}" fill="${esc(this.s.fill)}"${this.common()} xml:space="preserve">`;
    this.out.push(`${head}${esc(text)}</text>`);
    this.lastText = { i: this.out.length - 1, key, tx: m[4], ty: m[5], end: m[4] + width, text, head };
  }
  strokeText() {}
  drawImage(img: CanvasImageSource, ...a: number[]) {
    const src = imageHref(img);
    if (!src) return;
    const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 1,
      ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height || 1;
    let sx = 0,
      sy = 0,
      sw = iw,
      sh = ih,
      dx: number,
      dy: number,
      dw: number,
      dh: number;
    if (a.length >= 8) [sx, sy, sw, sh, dx, dy, dw, dh] = a;
    else if (a.length >= 4) [dx, dy, dw, dh] = a;
    else [dx, dy, dw, dh] = [a[0], a[1], iw, ih];
    const m = mul(this.s.m, [dw / sw, 0, 0, dh / sh, dx - (sx * dw) / sw, dy - (sy * dh) / sh]);
    const id = `ci${++this.ids}`;
    this.defs.push(`<clipPath id="${id}"><rect x="${n(sx)}" y="${n(sy)}" width="${n(sw)}" height="${n(sh)}"/></clipPath>`);
    this.out.push(`<g${this.s.clip ? ` clip-path="url(#${this.s.clip})"` : ""}><image href="${esc(src)}" x="0" y="0" width="${n(iw)}" height="${n(ih)}" transform="matrix(${m.map(n).join(" ")})" clip-path="url(#${id})" preserveAspectRatio="none"${this.s.alpha < 1 ? ` opacity="${n(this.s.alpha)}"` : ""}/></g>`);
  }
  createLinearGradient() {
    return { addColorStop() {} } as unknown as CanvasGradient;
  }
  /** The finished SVG document. */
  toString(background: string | null) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(this.width)}" height="${n(this.height)}" viewBox="0 0 ${n(this.width)} ${n(this.height)}">\n<defs>${this.defs.join("")}</defs>\n${background ? `<rect width="100%" height="100%" fill="${esc(background)}"/>\n` : ""}${this.out.join("\n")}\n</svg>\n`;
  }
}

/** Images are embedded as data so the SVG works on its own (falls back to a link if the image can't be read). */
function imageHref(img: CanvasImageSource): string | null {
  if (img instanceof HTMLImageElement) {
    if (img.src.startsWith("data:")) return img.src;
    try {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      return c.toDataURL("image/png");
    } catch {
      return new URL(img.src, location.href).href;
    }
  }
  if (img instanceof HTMLCanvasElement) return img.toDataURL("image/png");
  return null;
}

/** Runs `draw` with Path2D swapped for a recording version, so path-based drawings (icons) export too. */
export function withRecordingPaths<T>(draw: () => T): T {
  const g = globalThis as unknown as { Path2D: unknown };
  const real = g.Path2D;
  g.Path2D = RecPath;
  try {
    return draw();
  } finally {
    g.Path2D = real;
  }
}
