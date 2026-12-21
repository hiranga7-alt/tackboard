/**
 * Orthogonal connector routing that goes around shapes instead of through them.
 * Builds a sparse grid from the edges of nearby obstacles, then finds the shortest path with the
 * fewest bends (Dijkstra with a bend penalty). Falls back to a simple elbow when nothing is found.
 */
export type Pt = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

const PAD = 18; // how far a line leaves a shape before turning
const MARGIN = 14; // clearance around obstacles
const BEND = 36; // cost of a bend, in pixels
const MAX_OBSTACLES = 70;

export function routeAround(P: Pt, dp: Pt, Q: Pt, dq: Pt, boxes: Box[]): Pt[] | null {
  const S = { x: P.x + dp.x * PAD, y: P.y + dp.y * PAD };
  const E = { x: Q.x + dq.x * PAD, y: Q.y + dq.y * PAD };
  // only obstacles near the straight route matter
  const lo = { x: Math.min(S.x, E.x) - 260, y: Math.min(S.y, E.y) - 260 },
    hi = { x: Math.max(S.x, E.x) + 260, y: Math.max(S.y, E.y) + 260 };
  const obs: Box[] = [];
  for (const b of boxes) {
    const o = { x: b.x - MARGIN, y: b.y - MARGIN, w: b.w + MARGIN * 2, h: b.h + MARGIN * 2 };
    if (o.x > hi.x || o.y > hi.y || o.x + o.w < lo.x || o.y + o.h < lo.y) continue;
    // never treat something that contains an end point as an obstacle (e.g. a container)
    if (inside(S, o) || inside(E, o)) continue;
    obs.push(o);
    if (obs.length > MAX_OBSTACLES) return null;
  }
  if (!obs.length || !obs.some((o) => crossesBox(S, E, o) || crossesBox(S, { x: E.x, y: S.y }, o) || crossesBox(S, { x: S.x, y: E.y }, o))) {
    // nothing in the way: use the usual tidy elbow
    return null;
  }
  const xs = uniq([S.x, E.x, (S.x + E.x) / 2, ...obs.flatMap((o) => [o.x, o.x + o.w])]);
  const ys = uniq([S.y, E.y, (S.y + E.y) / 2, ...obs.flatMap((o) => [o.y, o.y + o.h])]);
  // a little room outside everything so paths can go around the far side
  const minX = Math.min(...xs) - 40,
    maxX = Math.max(...xs) + 40,
    minY = Math.min(...ys) - 40,
    maxY = Math.max(...ys) + 40;
  xs.unshift(minX);
  xs.push(maxX);
  ys.unshift(minY);
  ys.push(maxY);
  const W = xs.length,
    H = ys.length;
  const blocked = (x: number, y: number) => obs.some((o) => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h);
  const segBlocked = (x1: number, y1: number, x2: number, y2: number) => blocked((x1 + x2) / 2, (y1 + y2) / 2) || blocked(x1, y1) || blocked(x2, y2);
  const xi = (x: number) => xs.indexOf(x),
    yi = (y: number) => ys.indexOf(y);
  const si = xi(S.x),
    sj = yi(S.y),
    ei = xi(E.x),
    ej = yi(E.y);
  if (si < 0 || sj < 0 || ei < 0 || ej < 0) return null;
  // state = node × incoming direction (0 right, 1 left, 2 down, 3 up)
  const DIRS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const dirOf = (d: Pt) => (d.x > 0 ? 0 : d.x < 0 ? 1 : d.y > 0 ? 2 : 3);
  const N = W * H * 4;
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const heap = new Heap();
  const start = (sj * W + si) * 4 + dirOf(dp);
  dist[start] = 0;
  heap.push(0, start);
  const want = dirOf({ x: -dq.x, y: -dq.y }); // arrive heading into the target
  let best = -1;
  while (heap.size) {
    const [d, s] = heap.pop();
    if (d > dist[s]) continue;
    const node = s >> 2,
      dir = s & 3;
    const i = node % W,
      j = (node / W) | 0;
    if (i === ei && j === ej) {
      if (dir === want || best < 0) best = s;
      if (dir === want) break;
      continue;
    }
    for (let nd = 0; nd < 4; nd++) {
      if ((dir ^ 1) === nd && dir >> 1 === nd >> 1) continue; // no U-turns
      const ni = i + DIRS[nd][0],
        nj = j + DIRS[nd][1];
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      if (segBlocked(xs[i], ys[j], xs[ni], ys[nj])) continue;
      const len = Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]);
      let cost = d + len + (nd === dir ? 0 : BEND);
      if (ni === ei && nj === ej && nd !== want) cost += BEND;
      const ns = (nj * W + ni) * 4 + nd;
      if (cost < dist[ns]) {
        dist[ns] = cost;
        prev[ns] = s;
        heap.push(cost, ns);
      }
    }
  }
  if (best < 0) return null;
  const path: Pt[] = [];
  for (let s = best; s >= 0; s = prev[s]) {
    const node = s >> 2;
    path.push({ x: xs[node % W], y: ys[(node / W) | 0] });
  }
  path.reverse();
  return simplify([P, ...path, Q]);
}

function inside(p: Pt, o: Box) {
  return p.x > o.x && p.x < o.x + o.w && p.y > o.y && p.y < o.y + o.h;
}
/** Whether the axis-aligned path S → (E.x,S.y) → E style segment touches the box. */
function crossesBox(a: Pt, b: Pt, o: Box) {
  const x1 = Math.min(a.x, b.x),
    x2 = Math.max(a.x, b.x),
    y1 = Math.min(a.y, b.y),
    y2 = Math.max(a.y, b.y);
  return x2 > o.x && x1 < o.x + o.w && y2 > o.y && y1 < o.y + o.h;
}
function uniq(a: number[]) {
  return [...new Set(a.map((v) => Math.round(v * 10) / 10))].sort((p, q) => p - q);
}
function simplify(pts: Pt[]) {
  const out: Pt[] = [];
  for (const p of pts) {
    const n = out.length;
    if (n && out[n - 1].x === p.x && out[n - 1].y === p.y) continue;
    if (n >= 2) {
      const a = out[n - 2],
        b = out[n - 1];
      if ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y)) {
        out[n - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

/** A small binary min-heap of [cost, state]. */
class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const k = this.k,
      v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const k = this.k,
      v = this.v;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!,
      lv = v.pop()!;
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1,
          r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}
