import type { Item, ShapeKind } from "./types";

/** Ready-made boards. Coordinates are relative; they're placed at the centre of the view. */

let n = 0;
const id = () => `t${++n}`;
const sticky = (x: number, y: number, text: string, color: string): Item => ({ id: id(), type: "sticky", z: 10, x, y, w: 160, h: 160, text, color, fs: 16 });
const text = (x: number, y: number, w: number, t: string, fs = 24): Item => ({ id: id(), type: "text", z: 10, x, y, w, h: fs * 1.6, text: t, color: "ink", fs });
const frame = (x: number, y: number, w: number, h: number, t: string, color = "#ffffff"): Item => ({ id: id(), type: "frame", z: 0, x, y, w, h, text: t, color });
const shape = (x: number, y: number, w: number, h: number, kind: ShapeKind, t: string, color = "#ffffff"): Item => ({ id: id(), type: "shape", shape: kind, z: 10, x, y, w, h, text: t, color, fs: 16 });
const link = (a: Item, b: Item, route: Item["route"] = "elbow", label?: string): Item => ({
  id: id(),
  type: "line",
  z: 5,
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  from: { id: a.id },
  to: { id: b.id },
  route,
  arrows: "end",
  color: "ink",
  text: label,
});

export type Template = { id: string; name: string; desc: string; build: () => Item[] };

export const TEMPLATES: Template[] = [
  {
    id: "retro",
    name: "Retrospective",
    desc: "Went well, to improve, action items",
    build: () => {
      const cols: [string, string][] = [
        ["Went well", "#a8e6a1"],
        ["To improve", "#ff9ec4"],
        ["Action items", "#ffe066"],
      ];
      return [
        frame(0, 0, 1140, 560, "Retrospective"),
        ...cols.flatMap(([t, c], i) => [text(40 + i * 370, 30, 330, t), sticky(40 + i * 370, 90, "", c), sticky(220 + i * 370, 90, "", c)]),
      ];
    },
  },
  {
    id: "kanban",
    name: "Kanban",
    desc: "To do, doing, done columns",
    build: () => {
      const out: Item[] = [];
      ["To do", "Doing", "Done"].forEach((t, i) => {
        out.push(frame(i * 300, 0, 260, 640, t, "#f4f4f0"));
        out.push(sticky(i * 300 + 50, 30, i === 0 ? "New task" : "", "#9fd3ff"));
      });
      return out;
    },
  },
  {
    id: "swot",
    name: "SWOT analysis",
    desc: "Strengths, weaknesses, opportunities, threats",
    build: () => {
      const q: [string, string][] = [
        ["Strengths", "#a8e6a1"],
        ["Weaknesses", "#ff9ec4"],
        ["Opportunities", "#9fd3ff"],
        ["Threats", "#ffb366"],
      ];
      return q.flatMap(([t, c], i) => {
        const x = (i % 2) * 520,
          y = Math.floor(i / 2) * 420;
        return [frame(x, y, 480, 380, t), sticky(x + 30, y + 30, "", c)];
      });
    },
  },
  {
    id: "flow",
    name: "Flowchart",
    desc: "Start, steps, a decision and two outcomes",
    build: () => {
      const s = shape(0, 40, 160, 70, "ellipse", "Start", "#a8e6a1");
      const a = shape(240, 40, 180, 70, "round", "Do the thing", "#9fd3ff");
      const d = shape(500, 15, 170, 120, "diamond", "Worked?", "#ffe066");
      const y = shape(760, -60, 180, 70, "round", "Ship it", "#9fd3ff");
      const nn = shape(760, 140, 180, 70, "round", "Fix and retry", "#ff9ec4");
      const e = shape(1020, -60, 160, 70, "ellipse", "End", "#a8e6a1");
      return [s, a, d, y, nn, e, link(s, a), link(a, d), link(d, y), link(d, nn), link(y, e)];
    },
  },
  {
    id: "mind",
    name: "Mind map",
    desc: "A central idea with four branches",
    build: () => {
      const root: Item = { id: id(), type: "mind", z: 10, x: 0, y: 160, w: 200, h: 64, text: "Central idea", color: "#ffe066", fs: 20 };
      const kids = ["Goals", "People", "Risks", "Next steps"].map((t, i): Item => ({ id: id(), type: "mind", z: 10, x: 300, y: i * 90, w: 170, h: 52, text: t, color: "#ffffff", fs: 18 }));
      return [root, ...kids, ...kids.map((k) => ({ ...link(root, k, "curve"), arrows: "none" as const, sw: 2 }))];
    },
  },
  {
    id: "week",
    name: "Weekly plan",
    desc: "Monday to Friday columns",
    build: () => ["Mon", "Tue", "Wed", "Thu", "Fri"].flatMap((d, i) => [frame(i * 220, 0, 200, 520, d, "#f4f4f0"), sticky(i * 220 + 20, 20, "", "#ffe066")]),
  },
];
