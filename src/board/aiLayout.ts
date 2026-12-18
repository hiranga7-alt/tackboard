/**
 * Turns an AI "board plan" into positioned items. The model decides what to create;
 * this file decides where things go (flow layering, mind-map trees, columns, grids).
 * Everything coming from the model is validated here.
 */
import { SHAPES, toColor, type Item, type ShapeKind } from "./types";

type Node = { id: string; type: "sticky" | "shape" | "text" | "mind" | "icon"; shape?: ShapeKind; text: string; color?: string; group?: string; parent?: string; icon?: string; d?: string };
type Edge = { from: string; to: string; label?: string; style?: "arrow" | "line" | "dashed" };
type Group = { id: string; title: string; color?: string };
export type LaidOut = { reply: string; add: Item[]; update: { id: string; patch: Partial<Item> }[]; remove: string[] };

const str = (v: unknown, max = 600) => (typeof v === "string" ? v.slice(0, max) : "");
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const BRANCH = ["#9fd3ff", "#a8e6a1", "#ff9ec4", "#c9b6ff", "#ffb366", "#b8f2e6", "#ffd6a5", "#f3c4fb"];
const GROUP_TINT = ["#e9ecef", "#cfe3ff", "#b8f2e6", "#fff6b3", "#ffc9c9", "#f3c4fb"];

let seq = 0;
const nid = () => `ai${Date.now().toString(36)}${(seq++).toString(36)}`;

function size(n: Node, root = false): [number, number] {
  const len = n.text.length;
  switch (n.type) {
    case "icon":
      return [Math.max(64, Math.min(160, n.text.length * 8)), 64 + 44];
    case "sticky":
      return len > 90 ? [200, 200] : [160, 160];
    case "mind":
      return root ? [Math.min(300, Math.max(180, len * 11 + 48)), 68] : [Math.min(280, Math.max(120, len * 9 + 44)), 52];
    case "text": {
      const w = Math.min(420, Math.max(160, len * 9));
      return [w, Math.ceil((len * 9) / w + 1) * 26 + 8];
    }
    default: {
      const k = n.shape;
      if (k === "diamond") return [Math.max(170, Math.min(240, len * 8 + 90)), 120];
      if (k === "ellipse") return [Math.max(150, Math.min(240, len * 9 + 60)), 80];
      if (k === "cylinder") return [140, 120];
      return [Math.max(150, Math.min(260, len * 9 + 40)), len > 40 ? 100 : 80];
    }
  }
}

function toItem(n: Node, x: number, y: number, w: number, h: number, color: string, extra: Partial<Item> = {}): Item {
  if (n.type === "icon") return { id: n.id, type: "icon", z: 10, x: Math.round(x + (w - 64) / 2), y: Math.round(y), w: 64, h: 64, text: n.text, color: color === "#ffffff" ? "ink" : color, icon: n.icon, d: n.d, fs: 14 };
  return {
    id: n.id,
    type: n.type,
    z: 10,
    x: Math.round(x),
    y: Math.round(y),
    w,
    h,
    text: n.text,
    color,
    fs: n.type === "text" ? 20 : n.type === "mind" ? 18 : 16,
    ...(n.type === "shape" ? { shape: n.shape ?? "round" } : {}),
    ...extra,
  };
}

const defaultColor = (n: Node) => toColor(n.color, n.type === "sticky" ? "#ffe066" : n.type === "text" || n.type === "icon" ? "ink" : "#ffffff");

/** iconPath: looks up an icon's drawing by name (the AI panel loads the library first). */
export function planToItems(raw: unknown, existing: Set<string>, iconPath?: (name: string) => string | undefined): LaidOut {
  const p = (raw ?? {}) as Record<string, unknown>;
  const reply = str(p.reply, 1000) || "Done.";
  const layout = ["flow", "mindmap", "columns", "grid", "none"].includes(p.layout as string) ? (p.layout as string) : "grid";

  // ---- validate nodes / edges / groups
  const seen = new Set<string>();
  const nodes: Node[] = [];
  for (const r of arr(p.nodes).slice(0, 150)) {
    const o = (r ?? {}) as Record<string, unknown>;
    const id = str(o.id, 60) || nid();
    if (seen.has(id) || existing.has(id)) continue;
    seen.add(id);
    let type = (["sticky", "shape", "text", "mind", "icon"].includes(o.type as string) ? o.type : "sticky") as Node["type"];
    const icon = str(o.icon, 60).toLowerCase();
    const d = type === "icon" ? iconPath?.(icon) : undefined;
    if (type === "icon" && !d) type = "shape"; // unknown icon name: fall back to a box
    nodes.push({
      id,
      icon: d ? icon : undefined,
      d,
      type: layout === "mindmap" && type !== "text" ? "mind" : type,
      shape: SHAPES.includes(o.shape as ShapeKind) ? (o.shape as ShapeKind) : undefined,
      text: str(o.text, 2000),
      color: str(o.color, 40) || undefined,
      group: str(o.group, 60) || undefined,
      parent: str(o.parent, 60) || undefined,
    });
  }
  const known = (x: string) => seen.has(x) || existing.has(x);
  const edges: Edge[] = arr(p.edges)
    .slice(0, 300)
    .map((r) => (r ?? {}) as Record<string, unknown>)
    .map((o) => ({ from: str(o.from, 60), to: str(o.to, 60), label: str(o.label, 60) || undefined, style: (["arrow", "line", "dashed"].includes(o.style as string) ? o.style : "arrow") as Edge["style"] }))
    .filter((e) => e.from && e.to && e.from !== e.to && known(e.from) && known(e.to));
  const groups: Group[] = arr(p.groups)
    .slice(0, 20)
    .map((r) => (r ?? {}) as Record<string, unknown>)
    .map((o) => ({ id: str(o.id, 60), title: str(o.title, 120), color: str(o.color, 40) || undefined }))
    .filter((g) => g.id);

  const add: Item[] = [];
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // ---- layouts
  if (layout === "flow" && nodes.length) {
    const down = p.direction === "down";
    const inner = edges.filter((e) => byId.has(e.from) && byId.has(e.to));
    const out = new Map<string, string[]>();
    const indeg = new Map(nodes.map((n) => [n.id, 0]));
    for (const e of inner) {
      out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
      indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
    }
    // longest-path layering; back edges (cycles) are ignored
    const layer = new Map<string, number>();
    const visiting = new Set<string>();
    const visit = (id: string, d: number) => {
      if (visiting.has(id) || (layer.get(id) ?? -1) >= d) return;
      layer.set(id, d);
      visiting.add(id);
      for (const t of out.get(id) ?? []) visit(t, d + 1);
      visiting.delete(id);
    };
    const roots = nodes.filter((n) => !indeg.get(n.id));
    for (const r of roots.length ? roots : [nodes[0]]) visit(r.id, 0);
    for (const n of nodes) if (!layer.has(n.id)) visit(n.id, 0);
    const layers: Node[][] = [];
    for (const n of nodes) (layers[layer.get(n.id)!] ??= []).push(n);
    // keep children under their parents: order each layer by the average position of its parents
    const preds = new Map<string, string[]>();
    for (const e of inner) preds.set(e.to, [...(preds.get(e.to) ?? []), e.from]);
    const pos = new Map<string, number>();
    layers.forEach((L, li) => {
      if (!L) return;
      if (li > 0) {
        const key = (n: Node) => {
          const ps = (preds.get(n.id) ?? []).filter((q) => pos.has(q));
          return ps.length ? ps.reduce((a, q) => a + pos.get(q)!, 0) / ps.length : Infinity;
        };
        const order = new Map(L.map((n, i) => [n.id, i]));
        L.sort((a, b) => key(a) - key(b) || order.get(a.id)! - order.get(b.id)!);
      }
      L.forEach((n, i) => pos.set(n.id, i - (L.length - 1) / 2));
    });
    const GAP_MAIN = 110,
      GAP_CROSS = 60;
    let main = 0;
    for (const L of layers.filter(Boolean)) {
      const sizes = L.map((n) => size(n));
      const thick = Math.max(...sizes.map(([w, h]) => (down ? h : w)));
      const span = sizes.reduce((s, [w, h]) => s + (down ? w : h), 0) + GAP_CROSS * (L.length - 1);
      let cross = -span / 2;
      L.forEach((n, i) => {
        const [w, h] = sizes[i];
        const c = defaultColor(n);
        if (down) add.push(toItem(n, cross, main + (thick - h) / 2, w, h, c));
        else add.push(toItem(n, main + (thick - w) / 2, cross, w, h, c));
        cross += (down ? w : h) + GAP_CROSS;
      });
      main += thick + GAP_MAIN;
    }
  } else if (layout === "mindmap" && nodes.length) {
    const root = nodes.find((n) => !n.parent || !byId.has(n.parent)) ?? nodes[0];
    const kids = new Map<string, Node[]>();
    for (const n of nodes) if (n !== root && n.parent && byId.has(n.parent)) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
    // orphans hang off the root
    for (const n of nodes) if (n !== root && (!n.parent || !byId.has(n.parent))) kids.set(root.id, [...(kids.get(root.id) ?? []), n]);
    const placed = new Set<string>([root.id]);
    const ROW = 70,
      COL = 80;
    const hcache = new Map<string, number>();
    const stack = new Set<string>();
    const height = (n: Node): number => {
      if (hcache.has(n.id)) return hcache.get(n.id)!;
      if (stack.has(n.id)) return ROW; // parent cycle
      stack.add(n.id);
      const h = Math.max(ROW, (kids.get(n.id) ?? []).reduce((s, k) => s + height(k), 0));
      stack.delete(n.id);
      hcache.set(n.id, h);
      return h;
    };
    const [rw, rh] = size(root, true);
    add.push(toItem(root, -rw / 2, -rh / 2, rw, rh, toColor(root.color, "#ffe066"), { fs: 20 }));
    const first = kids.get(root.id) ?? [];
    const sides: [Node[], Node[]] = [[], []];
    first.forEach((k, i) => sides[first.length > 3 && i % 2 ? 1 : 0].push(k));
    const place = (n: Node, side: 1 | -1, x0: number, top: number, color: string) => {
      if (placed.has(n.id)) return;
      placed.add(n.id);
      const [w, h] = size(n);
      const hgt = height(n);
      const x = side === 1 ? x0 : x0 - w;
      add.push(toItem(n, x, top + hgt / 2 - h / 2, w, h, toColor(n.color, color)));
      let y = top;
      for (const k of kids.get(n.id) ?? []) {
        const kh = height(k);
        place(k, side, side === 1 ? x + w + COL : x - COL, y, color);
        y += kh;
      }
    };
    sides.forEach((list, s) => {
      const side = s === 0 ? 1 : -1;
      const total = list.reduce((a, k) => a + height(k), 0);
      let y = -total / 2;
      list.forEach((k) => {
        const kh = height(k);
        const color = BRANCH[first.indexOf(k) % BRANCH.length];
        place(k, side as 1 | -1, side === 1 ? rw / 2 + COL + 20 : -rw / 2 - COL - 20, y, color);
        y += kh;
      });
    });
    // anything unreachable (e.g. a parent cycle) goes in a row underneath
    let lx = -rw / 2;
    const below = Math.max(...add.map((i) => i.y + i.h)) + 80;
    for (const n of nodes)
      if (!placed.has(n.id)) {
        const [w, h] = size(n);
        add.push(toItem(n, lx, below, w, h, defaultColor(n)));
        lx += w + 30;
      }
    for (const n of nodes) {
      const parent = n === root ? null : n.parent && byId.has(n.parent) ? n.parent : root.id;
      if (parent && placed.has(n.id)) add.push(line(parent, n.id, { arrows: "none", route: "curve", sw: 2 }));
    }
  } else if (layout === "columns" && nodes.length) {
    const order: Group[] = [...groups];
    for (const n of nodes) if (n.group && !order.some((g) => g.id === n.group)) order.push({ id: n.group, title: n.group });
    if (nodes.some((n) => !n.group || !order.some((g) => g.id === n.group))) order.push({ id: "__other", title: "Other" });
    const COLW = 400,
      GAP = 30;
    order.forEach((g, gi) => {
      const members = nodes.filter((n) => (n.group && order.some((o) => o.id === n.group) ? n.group === g.id : g.id === "__other"));
      if (!members.length && g.id === "__other") return;
      const x0 = gi * (COLW + GAP);
      let y = 30,
        col = 0,
        rowH = 0;
      for (const n of members) {
        let [w, h] = size(n);
        if (n.type !== "text") {
          w = Math.min(w, 170);
          h = Math.min(h, 170);
        }
        const full = n.type === "text" || w > 170;
        if (full && col) {
          y += rowH + 20;
          col = 0;
          rowH = 0;
        }
        add.push(toItem(n, x0 + 25 + col * 185, y, full ? COLW - 50 : w, h, defaultColor(n)));
        rowH = Math.max(rowH, h);
        col = full ? 2 : col + 1;
        if (col >= 2) {
          y += rowH + 20;
          col = 0;
          rowH = 0;
        }
      }
      const H = Math.max(300, y + (col ? rowH + 20 : 0) + 20);
      add.push({ id: nid(), type: "frame", z: 0, x: x0, y: 0, w: COLW, h: H, text: g.title || "Group", color: toColor(g.color, GROUP_TINT[gi % GROUP_TINT.length]), op: 0.55 });
    });
  } else if (nodes.length) {
    // grid (also the fallback)
    const sizes = nodes.map((n) => size(n));
    const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length * 1.4)));
    const cw = Math.max(...sizes.map(([w]) => w)) + 30;
    let y = 0,
      rowH = 0;
    nodes.forEach((n, i) => {
      const [w, h] = sizes[i];
      add.push(toItem(n, (i % cols) * cw, y, w, h, defaultColor(n)));
      rowH = Math.max(rowH, h);
      if ((i + 1) % cols === 0) {
        y += rowH + 30;
        rowH = 0;
      }
    });
  }

  // ---- edges (mind maps already drew their tree)
  for (const e of edges) {
    if (layout === "mindmap" && byId.get(e.to)?.parent === e.from) continue;
    // icon-to-icon links (network/architecture diagrams) read best as straight lines
    const icons = byId.get(e.from)?.type === "icon" && byId.get(e.to)?.type === "icon";
    const route = layout === "flow" && !icons ? "elbow" : "straight";
    add.push(line(e.from, e.to, { arrows: e.style === "line" ? "none" : "end", dash: e.style === "dashed", text: e.label, route }));
  }

  // ---- optional title frame (columns get a heading instead)
  const title = str(p.title, 120);
  if (title && add.length) {
    const boxes = add.filter((i) => i.type !== "line");
    const x1 = Math.min(...boxes.map((i) => i.x)),
      y1 = Math.min(...boxes.map((i) => (i.type === "frame" ? i.y - 32 : i.y))),
      x2 = Math.max(...boxes.map((i) => i.x + i.w)),
      y2 = Math.max(...boxes.map((i) => i.y + i.h));
    if (layout === "columns") add.push({ id: nid(), type: "text", z: 11, x: x1, y: y1 - 70, w: Math.max(400, x2 - x1), h: 44, text: title, color: "ink", fs: 30 });
    else add.push({ id: nid(), type: "frame", z: -1, x: x1 - 60, y: y1 - 60, w: x2 - x1 + 120, h: y2 - y1 + 120, text: title, color: "#ffffff" });
  }

  // ---- edits to existing items
  const update = arr(p.update)
    .slice(0, 300)
    .map((r) => (r ?? {}) as Record<string, unknown>)
    .filter((o) => typeof o.id === "string" && existing.has(o.id))
    .map((o) => {
      const patch: Partial<Item> = {};
      if (typeof o.text === "string") patch.text = o.text.slice(0, 2000);
      if (typeof o.color === "string") {
        const c = toColor(o.color, "");
        if (c) patch.color = c;
      }
      return { id: o.id as string, patch };
    })
    .filter((u) => Object.keys(u.patch).length);
  const remove = arr(p.delete)
    .filter((x): x is string => typeof x === "string" && existing.has(x))
    .slice(0, 500);

  return { reply, add, update, remove };
}

function line(from: string, to: string, o: Partial<Item>): Item {
  const it: Item = { id: nid(), type: "line", z: 5, x: 0, y: 0, w: 1, h: 1, from: { id: from }, to: { id: to }, color: "ink", route: "elbow", arrows: "end", ...o };
  if (!it.text) delete it.text;
  if (!it.dash) delete it.dash;
  return it;
}
