/** Accessibility helpers: colour names (for "differentiate without colour") and a board checker. */
import { lightness, union, type Getter } from "./draw";
import { NAMED_COLORS, PALETTE, type Item } from "./types";

const NAMES: [string, string][] = [
  ...Object.entries(NAMED_COLORS).filter(([n, c]) => c.startsWith("#") && n !== "grey"),
  ["#fff6b3", "light yellow"],
  ["#ffd6a5", "peach"],
  ["#f3c4fb", "lilac"],
  ["#5c7cfa", "indigo"],
  ["#339af0", "blue"],
  ["#20c997", "teal"],
  ["#51cf66", "green"],
  ["#94d82d", "lime"],
  ["#e67700", "dark orange"],
  ["#d9480f", "rust"],
  ["#c2255c", "crimson"],
  ["#9c36b5", "purple"],
  ["#5f3dc4", "deep purple"],
  ["#0b7285", "dark teal"],
  ["#087f5b", "dark green"],
  ["#5c940d", "olive"],
].map(([a, b]) => (a.startsWith("#") ? [a, b] : [b, a])) as [string, string][];
const rgb = (c: string) => {
  let h = c.replace("#", "");
  if (h.length === 3) h = h.replace(/./g, (x) => x + x);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
/** The nearest plain-English colour name for a hex colour. */
export function colorName(c: string) {
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return c;
  const [r, g, b] = rgb(c);
  let best = "colour",
    d = Infinity;
  for (const [hex, name] of NAMES) {
    const [R, G, B] = rgb(hex);
    const dd = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2;
    if (dd < d) {
      d = dd;
      best = name;
    }
  }
  return best[0].toUpperCase() + best.slice(1);
}
void PALETTE;

/** WCAG contrast ratio between two hex colours. */
export function contrast(a: string, b: string) {
  const la = lightness(a),
    lb = lightness(b);
  if (la === null || lb === null) return 21;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export type Issue = { id: string; kind: "contrast" | "small" | "unlabelled" | "colour-only"; text: string };

/** Finds common accessibility problems on a board. */
export function checkBoard(items: Item[], get: Getter): Issue[] {
  const out: Issue[] = [];
  const label = (i: Item) => (i.text || i.icon || i.type).split("\n")[0].slice(0, 40);
  for (const i of items) {
    const hasText = !!i.text?.trim();
    const fill = i.type === "sticky" || i.type === "shape" || i.type === "mind" ? i.color : i.type === "text" ? "#ffffff" : null;
    const fg = i.tc ?? (i.type === "text" ? i.color : null);
    if (hasText && fill && fill.startsWith("#") && fg && fg.startsWith("#")) {
      const r = contrast(fill, fg);
      if (r < 4.5) out.push({ id: i.id, kind: "contrast", text: `Low text contrast (${r.toFixed(1)}:1, aim for 4.5:1): "${label(i)}"` });
    }
    if (hasText && !i.fit && (i.fs ?? 16) < 12 && i.type !== "line") out.push({ id: i.id, kind: "small", text: `Small text (${i.fs}px): "${label(i)}"` });
    if (i.type === "image" && !i.text) out.push({ id: i.id, kind: "unlabelled", text: "Image without a description (add a comment or caption nearby)" });
    if (i.type === "icon" && !i.text) out.push({ id: i.id, kind: "unlabelled", text: `Icon "${i.icon ?? "icon"}" has no label` });
  }
  // stickies that differ only by colour within a frame-less board area
  const stickies = items.filter((i) => i.type === "sticky");
  const colours = new Set(stickies.map((s) => s.color));
  if (colours.size > 2 && stickies.length > 6 && !items.some((i) => i.type === "text" && /legend|key/i.test(i.text ?? "")))
    out.push({ id: stickies[0].id, kind: "colour-only", text: `${colours.size} sticky colours are used without a legend. If colour carries meaning, add a key or tags.` });
  void union;
  void get;
  return out;
}
