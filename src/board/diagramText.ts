/**
 * Turns Mermaid or PlantUML text into editable board items.
 * Mermaid: flowchart / graph (all node shapes, edge styles and labels, subgraphs, chains, "&"),
 *          sequenceDiagram, mindmap. PlantUML: sequence diagrams and component/use-case style graphs.
 */
import { layered, type Dir } from "./layout";
import type { Item, ShapeKind } from "./types";

export type TextDiagram = { items: Item[]; kind: string; warnings: string[] };

let seq = 0;
const nid = (p: string) => `${p}${Date.now().toString(36)}${++seq}`;
const PALETTE = ["#cfe3ff", "#fff6b3", "#b8f2e6", "#f3c4fb", "#ffd6a5", "#d3f9d8"];

/** Width of a node box for its text (rough, but stable). */
function sizeFor(text: string, kind: ShapeKind) {
  const lines = text.split("\n");
  const longest = Math.max(4, ...lines.map((l) => l.length));
  let w = Math.min(320, Math.max(120, longest * 8.5 + 40));
  let h = Math.max(56, lines.length * 22 + 30);
  if (kind === "diamond") (w *= 1.35), (h = Math.max(h * 1.5, 90));
  if (kind === "ellipse") (w = Math.max(w, h * 1.2)), (h = Math.max(h, 70));
  if (kind === "hexagon") w += 30;
  return { w: Math.round(w), h: Math.round(h) };
}

export function parseDiagramText(src: string): TextDiagram {
  const text = src.replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error("Paste some Mermaid or PlantUML text first.");
  const body = text.replace(/^```\w*\n?|\n?```$/g, "").trim();
  if (/^@startuml/im.test(body) || /^@startmindmap/im.test(body)) return plantuml(body);
  const first = body.split("\n").find((l) => l.trim() && !l.trim().startsWith("%%"))?.trim() ?? "";
  if (/^sequenceDiagram/i.test(first)) return sequence(parseMermaidSeq(body), "Mermaid sequence diagram");
  if (/^mindmap/i.test(first)) return mindmap(body);
  if (/^(flowchart|graph)\b/i.test(first)) return flowchart(body);
  // no header: guess
  if (/->>|-->>/.test(body)) return sequence(parseMermaidSeq(body), "Mermaid sequence diagram");
  if (/-->|---|==>|-\.->/.test(body)) return flowchart(`flowchart TD\n${body}`);
  throw new Error("This doesn't look like Mermaid (flowchart, sequenceDiagram, mindmap) or PlantUML (@startuml … @enduml).");
}

/* ---------------- Mermaid flowchart ---------------- */
type GNode = { id: string; text: string; kind: ShapeKind; color?: string; group?: string };
type GEdge = { a: string; b: string; text?: string; dash?: boolean; thick?: boolean; arrows: "end" | "none" | "both" };

const SHAPES: [RegExp, ShapeKind][] = [
  [/^\(\[(.*)\]\)$/s, "round"], // stadium
  [/^\[\((.*)\)\]$/s, "cylinder"],
  [/^\(\(\((.*)\)\)\)$/s, "ellipse"],
  [/^\(\((.*)\)\)$/s, "ellipse"],
  [/^\{\{(.*)\}\}$/s, "hexagon"],
  [/^\[\[(.*)\]\]$/s, "rect"],
  [/^\[\/(.*)\/\]$/s, "parallelogram"],
  [/^\[\\(.*)\\\]$/s, "parallelogram"],
  [/^\[\/(.*)\\\]$/s, "trapezoid"],
  [/^\[\\(.*)\/\]$/s, "trapezoid"],
  [/^\((.*)\)$/s, "round"],
  [/^\{(.*)\}$/s, "diamond"],
  [/^>(.*)\]$/s, "chevron"],
  [/^\[(.*)\]$/s, "rect"],
];
const clean = (t: string) =>
  t
    .trim()
    .replace(/^"(.*)"$/s, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\\n/g, "\n")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .trim();

function flowchart(src: string): TextDiagram {
  const lines = src.split("\n");
  const header = lines.shift()!.trim();
  const dir = ((header.split(/\s+/)[1] || "TD").toUpperCase().replace("TD", "TB") as Dir) || "TB";
  const nodes = new Map<string, GNode>();
  const edges: GEdge[] = [];
  const groups: { id: string; title: string; members: Set<string> }[] = [];
  const styles = new Map<string, string>();
  const classes = new Map<string, string>();
  const warnings: string[] = [];
  const stack: (typeof groups)[number][] = [];

  // "A[Text]" → node; returns its id
  const nodeRe = /^([A-Za-z0-9_\-.$\u00C0-\uFFFF]+)\s*(\(\[.*?\]\)|\[\(.*?\)\]|\(\(\(.*?\)\)\)|\(\(.*?\)\)|\{\{.*?\}\}|\[\[.*?\]\]|\[\/.*?[\/\\]\]|\[\\.*?[\/\\]\]|\(.*?\)|\{.*?\}|>.*?\]|\[.*?\])?(:::[\w-]+)?/s;
  const takeNode = (s: string): [string, string] | null => {
    const m = s.match(nodeRe);
    if (!m) return null;
    const [all, id, shape, cls] = m;
    if (!nodes.has(id)) nodes.set(id, { id, text: id, kind: "rect" });
    const n = nodes.get(id)!;
    if (shape) {
      for (const [re, kind] of SHAPES) {
        const mm = shape.match(re);
        if (mm) {
          n.kind = kind;
          n.text = clean(mm[1]) || id;
          break;
        }
      }
    }
    if (cls) classes.set(id, cls.slice(3));
    if (stack.length && !groups.some((g) => g !== stack[stack.length - 1] && g.members.has(id))) stack[stack.length - 1].members.add(id);
    return [id, s.slice(all.length)];
  };
  // edge operators with optional text: -->|t|, -- t -->, -.->, -. t .->, ==>, == t ==>, ---, <-->, --o, --x
  const edgeRe = /^\s*(<)?(--+|-\.+-?|==+|~~~)(?:\s*([^|>]*?)\s*(--+|-?\.+-|==+))?(>|o|x)?\s*(?:\|([^|]*)\|)?\s*/;

  for (let raw of lines) {
    raw = raw.replace(/%%.*$/, "").trim().replace(/;$/, "");
    if (!raw) continue;
    let m: RegExpMatchArray | null;
    if ((m = raw.match(/^subgraph\s+(.+)$/i))) {
      const t = m[1].trim();
      const mm = t.match(/^([\w-]+)\s*\[(.*)\]$/);
      const g = { id: mm ? mm[1] : t, title: clean(mm ? mm[2] : t), members: new Set<string>() };
      groups.push(g);
      stack.push(g);
      continue;
    }
    if (/^end$/i.test(raw)) {
      stack.pop();
      continue;
    }
    if ((m = raw.match(/^style\s+([\w-]+)\s+(.*)$/i))) {
      const fill = m[2].match(/fill:\s*(#[0-9a-f]{3,8})/i);
      if (fill) styles.set(m[1], fill[1]);
      continue;
    }
    if ((m = raw.match(/^classDef\s+([\w-]+)\s+(.*)$/i))) {
      const fill = m[2].match(/fill:\s*(#[0-9a-f]{3,8})/i);
      if (fill) styles.set(`class:${m[1]}`, fill[1]);
      continue;
    }
    if ((m = raw.match(/^class\s+([\w,\s-]+)\s+([\w-]+)$/i))) {
      for (const id of m[1].split(",")) classes.set(id.trim(), m[2]);
      continue;
    }
    if (/^(direction|click|linkStyle|accTitle|accDescr)\b/i.test(raw)) continue;
    // a statement: node (& node)* (edge node (& node)*)*
    let rest = raw;
    let left: string[] = [];
    const takeGroup = () => {
      const got: string[] = [];
      for (;;) {
        const r = takeNode(rest.trim());
        if (!r) break;
        got.push(r[0]);
        rest = r[1];
        const amp = rest.match(/^\s*&\s*/);
        if (!amp) break;
        rest = rest.slice(amp[0].length);
      }
      return got;
    };
    left = takeGroup();
    if (!left.length) {
      warnings.push(`Skipped: ${raw.slice(0, 60)}`);
      continue;
    }
    while (rest.trim()) {
      const e = rest.match(edgeRe);
      if (!e || !e[0].trim()) {
        warnings.push(`Skipped part of: ${raw.slice(0, 60)}`);
        break;
      }
      const [all, lt, op1, midText, , head, pipeText] = e;
      rest = rest.slice(all.length);
      const right = takeGroup();
      if (!right.length) break;
      const label = clean(pipeText ?? midText ?? "");
      const dash = /\./.test(op1);
      const thick = /=/.test(op1);
      const arrows = lt && head ? "both" : head === ">" ? "end" : "none";
      for (const a of left) for (const b of right) edges.push({ a, b, text: label || undefined, dash, thick, arrows: op1 === "~~~" ? "none" : (arrows as GEdge["arrows"]) });
      left = right;
    }
  }
  for (const [id, cls] of classes) {
    const c = styles.get(`class:${cls}`);
    if (c && nodes.has(id)) nodes.get(id)!.color = c;
  }
  for (const [id, c] of styles) if (nodes.has(id)) nodes.get(id)!.color = c;
  return build([...nodes.values()], edges, groups, dir, warnings, "Mermaid flowchart");
}

function build(nodes: GNode[], edges: GEdge[], groups: { id: string; title: string; members: Set<string> }[], dir: Dir, warnings: string[], kind: string): TextDiagram {
  if (!nodes.length) throw new Error("No nodes found.");
  const map = new Map<string, Item>();
  const items: Item[] = [];
  nodes.forEach((n) => {
    const { w, h } = sizeFor(n.text, n.kind);
    const gi = groups.findIndex((g) => g.members.has(n.id));
    const it: Item = { id: nid("m"), type: "shape", shape: n.kind, z: 10, x: 0, y: 0, w, h, text: n.text, fs: 16, color: n.color ?? (gi >= 0 ? PALETTE[gi % PALETTE.length] : "#ffffff") };
    map.set(n.id, it);
    items.push(it);
  });
  const lines: Item[] = edges.map((e) => ({
    id: nid("l"),
    type: "line",
    z: 5,
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    color: "ink",
    from: { id: map.get(e.a)!.id },
    to: { id: map.get(e.b)!.id },
    route: "elbow",
    arrows: e.arrows,
    ...(e.text ? { text: e.text } : {}),
    ...(e.dash ? { dash: true } : {}),
    ...(e.thick ? { sw: 4 } : {}),
  }));
  const placed = layered(items, lines, dir, { rank: 80, node: 50 });
  const pos = new Map(placed.map((p) => [p.id, p]));
  const out: Item[] = items.map((i) => pos.get(i.id) ?? i);
  // a frame around each subgraph
  const frames: Item[] = [];
  groups.forEach((g, i) => {
    const ms = [...g.members].map((m) => map.get(m) && pos.get(map.get(m)!.id)).filter((x): x is Item => !!x);
    if (!ms.length) return;
    const x1 = Math.min(...ms.map((m) => m.x)) - 30,
      y1 = Math.min(...ms.map((m) => m.y)) - 30,
      x2 = Math.max(...ms.map((m) => m.x + m.w)) + 30,
      y2 = Math.max(...ms.map((m) => m.y + m.h)) + 30;
    frames.push({ id: nid("f"), type: "frame", z: -100 + i, x: x1, y: y1, w: x2 - x1, h: y2 - y1, color: "#ffffff", text: g.title });
  });
  return { items: [...frames, ...out, ...lines], kind, warnings };
}

/* ---------------- Mermaid mindmap ---------------- */
function mindmap(src: string): TextDiagram {
  const rows = src.split("\n").slice(1).filter((l) => l.trim() && !l.trim().startsWith("%%"));
  if (!rows.length) throw new Error("The mind map is empty.");
  const ind = (l: string) => l.match(/^\s*/)![0].replace(/\t/g, "  ").length;
  type N = { text: string; kids: N[]; depth: number };
  const root: N = { text: "", kids: [], depth: -1 };
  const stack: [number, N][] = [[-1, root]];
  for (const r of rows) {
    const d = ind(r);
    let t = r.trim().replace(/::icon\(.*?\)/, "").trim();
    const m = t.match(/^[\w-]*\s*(\(\(|\(|\[|\{\{|\)\)|\)|\{)(.*?)(\)\)|\)|\]|\}\}|\(\(|\(|\})$/);
    if (m) t = m[2];
    while (stack.length > 1 && stack[stack.length - 1][0] >= d) stack.pop();
    const n: N = { text: clean(t), kids: [], depth: stack.length - 1 };
    stack[stack.length - 1][1].kids.push(n);
    stack.push([d, n]);
  }
  const top = root.kids.length === 1 ? root.kids[0] : { text: "Mind map", kids: root.kids, depth: 0 };
  const items: Item[] = [];
  const lines: Item[] = [];
  const colors = ["#fff6b3", "#cfe3ff", "#b8f2e6", "#f3c4fb", "#ffd6a5", "#d3f9d8"];
  // right-hand tree: leaves stacked, parents centred on their children
  let yCursor = 0;
  const place = (n: N, depth: number, color: string): Item => {
    const { w } = sizeFor(n.text, "round");
    const it: Item = { id: nid("mm"), type: "mind", z: 10, x: depth * 260, y: 0, w: Math.min(w, 240), h: 44, text: n.text, fs: depth ? 15 : 18, color: depth ? color : "#ffe066" };
    if (!n.kids.length) {
      it.y = yCursor;
      yCursor += 64;
    } else {
      const ks = n.kids.map((k, i) => place(k, depth + 1, depth ? color : colors[i % colors.length]));
      it.y = (ks[0].y + ks[ks.length - 1].y) / 2;
      for (const k of ks) lines.push({ id: nid("ml"), type: "line", z: 5, x: 0, y: 0, w: 1, h: 1, color: "ink", from: { id: it.id }, to: { id: k.id }, route: "curve", arrows: "none" });
    }
    items.push(it);
    return it;
  };
  place(top, 0, "#ffe066");
  return { items: [...items, ...lines], kind: "Mermaid mind map", warnings: [] };
}

/* ---------------- sequence diagrams (Mermaid and PlantUML) ---------------- */
type Seq = { parts: { id: string; label: string; actor?: boolean }[]; msgs: { a: string; b: string; text: string; dash: boolean; arrow: boolean }[]; notes: { over: string; text: string; after: number }[] };

function parseMermaidSeq(src: string): Seq {
  const s: Seq = { parts: [], msgs: [], notes: [] };
  const part = (id: string, label?: string, actor?: boolean) => {
    let p = s.parts.find((x) => x.id === id);
    if (!p) s.parts.push((p = { id, label: label ?? id, actor }));
    else if (label) p.label = label;
    return p;
  };
  for (let l of src.split("\n").slice(1)) {
    l = l.replace(/%%.*$/, "").trim();
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^(participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i))) part(m[2], m[3] ? clean(m[3]) : undefined, /actor/i.test(m[1]));
    else if ((m = l.match(/^([^-+\s]+)\s*(--?>>|--?>|--?x|--?\))\s*[+-]?\s*([^:]+?)\s*:\s*(.*)$/))) {
      part(m[1]);
      part(m[3]);
      s.msgs.push({ a: m[1], b: m[3], text: clean(m[4]), dash: m[2].startsWith("--"), arrow: !/-?-\)$/.test(m[2]) });
    } else if ((m = l.match(/^note\s+(?:over|left of|right of)\s+([^:,]+)(?:,[^:]+)?\s*:\s*(.*)$/i))) s.notes.push({ over: m[1].trim(), text: clean(m[2]), after: s.msgs.length });
  }
  if (!s.parts.length) throw new Error("No participants or messages found.");
  return s;
}

function sequence(s: Seq, kind: string): TextDiagram {
  const items: Item[] = [];
  const gapX = 240,
    top = 0,
    step = 70;
  const xs = new Map<string, number>();
  s.parts.forEach((p, i) => xs.set(p.id, i * gapX + 90));
  const bottom = top + 110 + (s.msgs.length + s.notes.length) * step + 40;
  s.parts.forEach((p) => {
    const x = xs.get(p.id)!;
    items.push({ id: nid("p"), type: "shape", shape: p.actor ? "round" : "rect", z: 10, x: x - 80, y: top, w: 160, h: 56, text: (p.actor ? "👤 " : "") + p.label, fs: 16, color: p.actor ? "#fff6b3" : "#cfe3ff" });
    items.push({ id: nid("ll"), type: "line", z: 2, x: 0, y: 0, w: 1, h: 1, color: "#868e96", dash: true, from: { x, y: top + 56 }, to: { x, y: bottom }, route: "straight", arrows: "none" });
  });
  let y = top + 110;
  let ni = 0;
  s.msgs.forEach((m, i) => {
    while (ni < s.notes.length && s.notes[ni].after === i) {
      const n = s.notes[ni++];
      const x = xs.get(n.over) ?? 90;
      items.push({ id: nid("n"), type: "sticky", z: 12, x: x - 90, y: y - 22, w: 180, h: 50, text: n.text, fs: 13, color: "#fff6b3" });
      y += step;
    }
    const xa = xs.get(m.a)!,
      xb = xs.get(m.b)!;
    if (m.a === m.b) {
      items.push({ id: nid("s"), type: "line", z: 6, x: 0, y: 0, w: 1, h: 1, color: "ink", from: { x: xa, y }, to: { x: xa, y: y + 30 }, route: "curve", arrows: "end", text: m.text });
    } else items.push({ id: nid("msg"), type: "line", z: 6, x: 0, y: 0, w: 1, h: 1, color: "ink", from: { x: xa, y }, to: { x: xb, y }, route: "straight", arrows: m.arrow ? "end" : "none", ...(m.dash ? { dash: true } : {}), ...(m.text ? { text: m.text } : {}) });
    y += step;
  });
  for (; ni < s.notes.length; ni++) {
    const n = s.notes[ni];
    const x = xs.get(n.over) ?? 90;
    items.push({ id: nid("n"), type: "sticky", z: 12, x: x - 90, y: y - 22, w: 180, h: 50, text: n.text, fs: 13, color: "#fff6b3" });
    y += step;
  }
  return { items, kind, warnings: [] };
}

/* ---------------- PlantUML ---------------- */
function plantuml(src: string): TextDiagram {
  const body = src
    .split("\n")
    .map((l) => l.replace(/^\s*'.*$/, "").trim())
    .filter((l) => l && !/^@(start|end)\w+/i.test(l) && !/^(skinparam|title|left to right direction|top to bottom direction|hide|show|!|autonumber)/i.test(l));
  const lr = /left to right direction/i.test(src);
  const isSeq = body.some((l) => /^(participant|actor|boundary|control|entity|database|collections|queue)\s+/i.test(l)) && body.some((l) => /^\S+\s*-+>+\s*\S+\s*:/.test(l)) && !body.some((l) => /^\[.*\]|^\(.*\)|^(component|node|cloud|package|rectangle|usecase)\b/i.test(l));
  if (isSeq || (!body.some((l) => /[[(]/.test(l)) && body.some((l) => /^\S+\s*-+>\s*\S+\s*:/.test(l)))) {
    const s: Seq = { parts: [], msgs: [], notes: [] };
    const part = (id: string, label?: string, actor?: boolean) => {
      id = id.replace(/^"|"$/g, "");
      let p = s.parts.find((x) => x.id === id);
      if (!p) s.parts.push((p = { id, label: label ?? id, actor }));
      return p;
    };
    for (const l of body) {
      let m: RegExpMatchArray | null;
      if ((m = l.match(/^(participant|actor|boundary|control|entity|database|collections|queue)\s+("[^"]+"|\S+)(?:\s+as\s+(\S+))?/i))) {
        const label = m[2].replace(/^"|"$/g, "");
        part(m[3] ?? label, label, /actor/i.test(m[1]));
      } else if ((m = l.match(/^("[^"]+"|[^\s<>-]+)\s*(<?-+>*|<-+)\s*("[^"]+"|[^\s:]+)\s*(?::\s*(.*))?$/))) {
        const back = m[2].startsWith("<");
        const a = back ? m[3] : m[1],
          b = back ? m[1] : m[3];
        part(a);
        part(b);
        s.msgs.push({ a: a.replace(/^"|"$/g, ""), b: b.replace(/^"|"$/g, ""), text: clean(m[4] ?? ""), dash: /--/.test(m[2]), arrow: true });
      } else if ((m = l.match(/^note\s+(?:over|left of|right of)\s+([^:,]+)(?:,[^:]+)?\s*:\s*(.*)$/i))) s.notes.push({ over: m[1].trim(), text: clean(m[2]), after: s.msgs.length });
    }
    if (!s.parts.length) throw new Error("No participants found in this PlantUML diagram.");
    return sequence(s, "PlantUML sequence diagram");
  }
  // component / use case / deployment style graph
  const nodes = new Map<string, GNode>();
  const edges: GEdge[] = [];
  const groups: { id: string; title: string; members: Set<string> }[] = [];
  const stack: (typeof groups)[number][] = [];
  const KIND: Record<string, ShapeKind> = { database: "cylinder", node: "rect", cloud: "cloud", usecase: "ellipse", actor: "round", component: "rect", rectangle: "rect", queue: "cylinder", storage: "cylinder", file: "document", folder: "rect", artifact: "document", interface: "ellipse", agent: "rect", boundary: "rect", frame: "rect", card: "rect", hexagon: "hexagon" };
  const ref = (tok: string): string => {
    tok = tok.trim();
    let id = tok,
      text = tok,
      kind: ShapeKind = "rect";
    let m: RegExpMatchArray | null;
    if ((m = tok.match(/^\[(.+)\]$/))) (id = m[1]), (text = m[1]);
    else if ((m = tok.match(/^\((.+)\)$/))) (id = m[1]), (text = m[1]), (kind = "ellipse");
    else if ((m = tok.match(/^:(.+):$/))) (id = m[1]), (text = m[1]), (kind = "round");
    else if ((m = tok.match(/^"(.+)"$/))) (id = m[1]), (text = m[1]);
    if (!nodes.has(id)) nodes.set(id, { id, text: clean(text), kind });
    if (stack.length) stack[stack.length - 1].members.add(id);
    return id;
  };
  for (const l of body) {
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^(package|node|cloud|frame|rectangle|folder|together)\s+("[^"]+"|[^{\s]+)?.*\{$/i))) {
      const g = { id: `g${groups.length}`, title: clean((m[2] ?? m[1]).replace(/^"|"$/g, "")), members: new Set<string>() };
      groups.push(g);
      stack.push(g);
      continue;
    }
    if (l === "}") {
      stack.pop();
      continue;
    }
    if ((m = l.match(/^(\w+)\s+("[^"]+"|\[[^\]]+\]|\([^)]+\)|\S+)(?:\s+as\s+(\S+))?/i)) && KIND[m[1].toLowerCase()] && !/-[-.]*>|<-/.test(l)) {
      const label = m[2].replace(/^"|"$|^\[|\]$|^\(|\)$/g, "");
      const id = m[3] ?? label;
      nodes.set(id, { id, text: clean(label), kind: KIND[m[1].toLowerCase()] });
      if (stack.length) stack[stack.length - 1].members.add(id);
      continue;
    }
    if ((m = l.match(/^("[^"]+"|\[[^\]]+\]|\([^)]+\)|:[^:]+:|[\w.]+)\s*(<)?([-.]+)(?:\w+)?([-.]*)(>)?\s*("[^"]+"|\[[^\]]+\]|\([^)]+\)|:[^:]+:|[\w.]+)\s*(?::\s*(.*))?$/))) {
      const a = ref(m[1]),
        b = ref(m[6]);
      edges.push({ a, b, text: m[7] ? clean(m[7]) : undefined, dash: /\./.test(m[3] + m[4]), arrows: m[2] && m[5] ? "both" : m[2] || m[5] ? "end" : "none" });
      if (m[2] && !m[5]) [edges[edges.length - 1].a, edges[edges.length - 1].b] = [b, a];
      continue;
    }
  }
  if (!nodes.size) throw new Error("No elements found in this PlantUML diagram.");
  return build([...nodes.values()], edges, groups, lr ? "LR" : "TB", [], "PlantUML diagram");
}
