/**
 * Converts the Lucide icon set (ISC licence) into one compact JSON file:
 *   { "router": "M2 16a2 2 0 0 1 2-2h16...", ... }
 * Each icon becomes a single SVG path string on a 24×24 grid, drawn as a stroke.
 * Run: node scripts/build-icons.mjs  (output: src/board/icon-data.json)
 */
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { icons } = require("lucide");

const n = (v) => +(+v).toFixed(2);
/**
 * Paths are joined into one, so a path that starts with a relative "m" would become relative to the
 * previous path's end. Its first move is absolute (SVG rule): write it as "M", and keep any
 * coordinate pairs that followed it as relative lines ("l").
 */
function absStart(d) {
  const t = d.trim();
  if (t[0] !== "m") return t;
  const num = /^[\s,]*(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)/i;
  let rest = t.slice(1);
  const a = rest.match(num);
  rest = rest.slice(a[0].length);
  const b = rest.match(num);
  rest = rest.slice(b[0].length).replace(/^[\s,]+/, "");
  return `M${a[1]} ${b[1]}${/^[-.\d]/.test(rest) ? "l" : ""}${rest}`;
}
function el([tag, a]) {
  switch (tag) {
    case "path":
      return absStart(a.d);
    case "circle": {
      const [cx, cy, r] = [n(a.cx), n(a.cy), n(a.r)];
      return `M${n(cx - r)} ${cy}a${r} ${r} 0 1 0 ${n(2 * r)} 0a${r} ${r} 0 1 0 ${n(-2 * r)} 0`;
    }
    case "ellipse": {
      const [cx, cy, rx, ry] = [n(a.cx), n(a.cy), n(a.rx), n(a.ry)];
      return `M${n(cx - rx)} ${cy}a${rx} ${ry} 0 1 0 ${n(2 * rx)} 0a${rx} ${ry} 0 1 0 ${n(-2 * rx)} 0`;
    }
    case "rect": {
      const x = n(a.x || 0), y = n(a.y || 0), w = n(a.width), h = n(a.height);
      const r = Math.min(n(a.rx || a.ry || 0), w / 2, h / 2);
      if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      return `M${n(x + r)} ${y}h${n(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n(-(w - 2 * r))}a${r} ${r} 0 0 1 ${-r} ${-r}v${n(-(h - 2 * r))}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    }
    case "line":
      return `M${n(a.x1)} ${n(a.y1)}L${n(a.x2)} ${n(a.y2)}`;
    case "polyline":
    case "polygon": {
      const p = a.points.trim().split(/[\s,]+/).map(Number);
      let d = `M${p[0]} ${p[1]}`;
      for (let i = 2; i < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`;
      return tag === "polygon" ? d + "Z" : d;
    }
  }
  return "";
}
const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").replace(/([a-zA-Z])([0-9])/g, "$1-$2").toLowerCase();
// { paths: [d, ...], names: { "router": 12, "home": 40, "house": 40, ... } } (aliases share a path)
const paths = [], names = {}, index = new Map();
for (const [name, node] of Object.entries(icons)) {
  const d = node.map(el).join("");
  if (!index.has(d)) {
    index.set(d, paths.length);
    paths.push(d);
  }
  names[kebab(name)] = index.get(d);
}
const json = JSON.stringify({ paths, names });
fs.writeFileSync(new URL("../src/board/icon-data.json", import.meta.url), json);
console.log(`${paths.length} icons, ${Object.keys(names).length} names, ${(json.length / 1024).toFixed(0)} KB`);
