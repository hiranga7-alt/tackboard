import type { Item } from "./types";

export type Dir = "TB" | "LR" | "BT" | "RL";

/**
 * Layered ("tidy tree / flow") layout for connected items: ranks by longest path from the sources,
 * orders each rank to reduce crossings (barycentre sweeps), then spaces everything evenly.
 * Items with no connections are laid out in a grid after the diagram.
 * Returns the moved items (lines are left alone; they follow their ends).
 */
export function layered(nodes: Item[], lines: Item[], dir: Dir = "TB", gap = { rank: 90, node: 50 }): Item[] {
  if (!nodes.length) return [];
  const ids = new Set(nodes.map((n) => n.id));
  const out = new Map<string, string[]>(),
    inc = new Map<string, string[]>();
  for (const n of nodes) {
    out.set(n.id, []);
    inc.set(n.id, []);
  }
  const edges: [string, string][] = [];
  for (const l of lines) {
    const a = l.from && "id" in l.from ? l.from.id : null,
      b = l.to && "id" in l.to ? l.to.id : null;
    if (!a || !b || a === b || !ids.has(a) || !ids.has(b)) continue;
    edges.push([a, b]);
  }
  // break cycles: drop edges that point back to a node on the current DFS path
  const state = new Map<string, number>();
  const keep: [string, string][] = [];
  const adj = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const [a, b] of edges) adj.get(a)!.push(b);
  const back = new Set<string>();
  const dfs = (u: string) => {
    state.set(u, 1);
    for (const v of adj.get(u)!) {
      if (state.get(v) === 1) back.add(`${u}>${v}`);
      else if (!state.get(v)) dfs(v);
    }
    state.set(u, 2);
  };
  for (const n of nodes) if (!state.get(n.id)) dfs(n.id);
  for (const [a, b] of edges) {
    if (back.has(`${a}>${b}`)) keep.push([b, a]);
    else keep.push([a, b]);
  }
  for (const [a, b] of keep) {
    out.get(a)!.push(b);
    inc.get(b)!.push(a);
  }
  const connected = nodes.filter((n) => out.get(n.id)!.length || inc.get(n.id)!.length);
  const loose = nodes.filter((n) => !out.get(n.id)!.length && !inc.get(n.id)!.length);

  // ranks: longest path from a source (Kahn order)
  const rank = new Map<string, number>();
  const indeg = new Map(connected.map((n) => [n.id, inc.get(n.id)!.length]));
  const queue = connected.filter((n) => !indeg.get(n.id)).map((n) => n.id);
  for (const id of queue) rank.set(id, 0);
  while (queue.length) {
    const u = queue.shift()!;
    for (const v of out.get(u)!) {
      rank.set(v, Math.max(rank.get(v) ?? 0, rank.get(u)! + 1));
      indeg.set(v, indeg.get(v)! - 1);
      if (!indeg.get(v)) queue.push(v);
    }
  }
  // pull sources down next to their first child so trees look balanced
  for (const n of connected) if (!inc.get(n.id)!.length && out.get(n.id)!.length) rank.set(n.id, Math.max(0, Math.min(...out.get(n.id)!.map((c) => rank.get(c)!)) - 1));

  const byRank: string[][] = [];
  for (const n of connected) (byRank[rank.get(n.id)!] ??= []).push(n.id);
  for (let r = 0; r < byRank.length; r++) byRank[r] ??= [];
  // order: keep the current visual order first, then barycentre sweeps
  const horiz = dir === "TB" || dir === "BT";
  const item = new Map(nodes.map((n) => [n.id, n]));
  for (const row of byRank) row.sort((a, b) => (horiz ? item.get(a)!.x - item.get(b)!.x : item.get(a)!.y - item.get(b)!.y));
  const pos = new Map<string, number>();
  const index = () => byRank.forEach((row) => row.forEach((id, i) => pos.set(id, i)));
  index();
  for (let sweep = 0; sweep < 6; sweep++) {
    const down = sweep % 2 === 0;
    const order = down ? byRank.map((_, i) => i) : byRank.map((_, i) => byRank.length - 1 - i);
    for (const r of order) {
      const nb = down ? inc : out;
      const bc = new Map(byRank[r].map((id) => {
        const ns = nb.get(id)!;
        return [id, ns.length ? ns.reduce((s, x) => s + pos.get(x)!, 0) / ns.length : pos.get(id)!];
      }));
      byRank[r].sort((a, b) => bc.get(a)! - bc.get(b)!);
      byRank[r].forEach((id, i) => pos.set(id, i));
    }
  }

  // sizes along / across the flow
  const along = (n: Item) => (horiz ? n.h : n.w),
    across = (n: Item) => (horiz ? n.w : n.h);
  const x0 = Math.min(...nodes.map((n) => n.x)),
    y0 = Math.min(...nodes.map((n) => n.y));
  const rankSize = byRank.map((row) => Math.max(0, ...row.map((id) => along(item.get(id)!))));
  const rowWidth = byRank.map((row) => row.reduce((s, id) => s + across(item.get(id)!), 0) + gap.node * Math.max(0, row.length - 1));
  const widest = Math.max(0, ...rowWidth);
  const moved: Item[] = [];
  let a = 0;
  const flip = dir === "BT" || dir === "RL";
  const order = flip ? [...byRank.keys()].reverse() : [...byRank.keys()];
  for (const r of order) {
    let c = (widest - rowWidth[r]) / 2;
    for (const id of byRank[r]) {
      const n = item.get(id)!;
      const offA = a + (rankSize[r] - along(n)) / 2;
      moved.push(horiz ? { ...n, x: Math.round(x0 + c), y: Math.round(y0 + offA) } : { ...n, x: Math.round(x0 + offA), y: Math.round(y0 + c) });
      c += across(n) + gap.node;
    }
    a += rankSize[r] + gap.rank;
  }
  // loose items in a grid after the diagram
  if (loose.length) {
    const startA = connected.length ? a : 0;
    const cols = Math.max(1, Math.ceil(Math.sqrt(loose.length)));
    const cw = Math.max(...loose.map((n) => n.w)) + gap.node,
      ch = Math.max(...loose.map((n) => n.h)) + gap.node;
    loose.forEach((n, i) => {
      const cx = (i % cols) * cw,
        cy = Math.floor(i / cols) * ch;
      moved.push(horiz ? { ...n, x: Math.round(x0 + cx), y: Math.round(y0 + startA + cy) } : { ...n, x: Math.round(x0 + startA + cy), y: Math.round(y0 + cx) });
    });
  }
  return moved;
}
