import type { Item, ShapeKind } from "./types";

/** Ready-made boards. Coordinates are relative; they're placed beside existing content. */

import type { Category, Template } from "./templates2";
export type { Category, Template };

/* ---------- builders ---------- */
let n = 0;
const id = () => `t${++n}`;
type Opt = { fs?: number; color?: string; z?: number };
const sticky = (x: number, y: number, text: string, color = "#ffe066", size = 160): Item => ({ id: id(), type: "sticky", z: 10, x, y, w: size, h: size, text, color, fs: size < 140 ? 14 : 16 });
const text = (x: number, y: number, w: number, t: string, o: Opt = {}): Item => {
  const fs = o.fs ?? 22;
  return { id: id(), type: "text", z: o.z ?? 10, x, y, w, h: Math.ceil(fs * 1.5) * Math.max(1, t.split("\n").length), text: t, color: o.color ?? "ink", fs };
};
const frame = (x: number, y: number, w: number, h: number, t: string, color = "#ffffff"): Item => ({ id: id(), type: "frame", z: 0, x, y, w, h, text: t, color });
const shape = (x: number, y: number, w: number, h: number, kind: ShapeKind, t: string, color = "#ffffff", o: Opt = {}): Item => ({ id: id(), type: "shape", shape: kind, z: o.z ?? 10, x, y, w, h, text: t, color, fs: o.fs ?? 16 });
/** A labelled panel: a soft-coloured rectangle with a heading, for canvases and matrices. */
const panel = (x: number, y: number, w: number, h: number, title: string, hint: string, color: string): Item[] => [
  { id: id(), type: "shape", shape: "rect", z: 1, x, y, w, h, text: "", color, op: 0.45, sw: 1 },
  text(x + 16, y + 14, w - 32, title, { fs: 20 }),
  ...(hint ? [text(x + 16, y + 48, w - 32, hint, { fs: 14, color: "#6b6b70" })] : []),
];
const link = (a: Item, b: Item, o: { route?: Item["route"]; label?: string; arrows?: Item["arrows"]; dash?: boolean } = {}): Item => ({
  id: id(),
  type: "line",
  z: 5,
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  from: { id: a.id },
  to: { id: b.id },
  route: o.route ?? "elbow",
  arrows: o.arrows ?? "end",
  color: "ink",
  ...(o.label ? { text: o.label } : {}),
  ...(o.dash ? { dash: true } : {}),
});
const mind = (x: number, y: number, t: string, color = "#ffffff", w = 170, h = 52, fs = 18): Item => ({ id: id(), type: "mind", z: 10, x, y, w, h, text: t, color, fs });

const P = { yellow: "#ffe066", orange: "#ffb366", pink: "#ff9ec4", purple: "#c9b6ff", blue: "#9fd3ff", green: "#a8e6a1", mint: "#b8f2e6", peach: "#ffd6a5", rose: "#ffc9c9", sky: "#cfe3ff", lemon: "#fff6b3", grey: "#e9ecef" };

/* ---------- templates ---------- */

export const TEMPLATES: Template[] = [
  /* ===== Workshops ===== */
  {
    id: "retro",
    name: "Retrospective",
    desc: "Went well, to improve, action items",
    category: "Meetings & workshops",
    build: () => {
      const cols: [string, string][] = [
        ["Went well", P.green],
        ["To improve", P.pink],
        ["Action items", P.yellow],
      ];
      return [frame(0, 0, 1140, 560, "Retrospective"), ...cols.flatMap(([t, c], i) => [text(40 + i * 370, 30, 330, t), sticky(40 + i * 370, 90, "", c), sticky(220 + i * 370, 90, "", c)])];
    },
  },
  {
    id: "starfish",
    name: "Starfish retro",
    desc: "Keep, more of, less of, stop, start",
    category: "Meetings & workshops",
    build: () => {
      const cols: [string, string][] = [
        ["Keep doing", P.green],
        ["More of", P.blue],
        ["Less of", P.peach],
        ["Stop doing", P.pink],
        ["Start doing", P.yellow],
      ];
      return [frame(0, 0, cols.length * 230 + 30, 520, "Starfish retrospective"), ...cols.flatMap(([t, c], i) => [text(30 + i * 230, 30, 200, t, { fs: 20 }), sticky(40 + i * 230, 90, "", c)])];
    },
  },
  {
    id: "brainstorm",
    name: "Brainstorm",
    desc: "A question in the middle, ideas around it",
    category: "Meetings & workshops",
    build: () => {
      const q = shape(380, 260, 300, 140, "round", "How might we…?", P.lemon, { fs: 24 });
      const spots: [number, number, string][] = [
        [80, 40, P.yellow], [420, 0, P.blue], [760, 40, P.pink], [40, 300, P.green], [800, 300, P.purple], [80, 560, P.orange], [440, 520, P.mint], [780, 560, P.yellow],
      ];
      return [frame(0, -40, 1080, 800, "Brainstorm"), q, ...spots.map(([x, y, c]) => sticky(x, y, "", c, 150))];
    },
  },
  {
    id: "proscons",
    name: "Pros and cons",
    desc: "Weigh up one decision",
    category: "Meetings & workshops",
    build: () => [
      text(0, 0, 820, "Decision: ", { fs: 28 }),
      ...panel(0, 70, 400, 460, "Pros", "", P.green),
      ...panel(420, 70, 400, 460, "Cons", "", P.pink),
      sticky(20, 130, "", P.green, 150),
      sticky(440, 130, "", P.pink, 150),
    ],
  },
  {
    id: "5whys",
    name: "5 Whys",
    desc: "Dig from a problem to its root cause",
    category: "Meetings & workshops",
    build: () => {
      const prob = shape(0, 0, 220, 90, "round", "Problem", P.pink, { fs: 18 });
      const whys = [1, 2, 3, 4, 5].map((k) => shape(300 * k, 0, 220, 90, "round", `Why? ${k}`, k === 5 ? P.yellow : "#ffffff"));
      const root = text(1500, 110, 220, "Root cause", { fs: 16, color: "#6b6b70" });
      return [prob, ...whys, root, ...[prob, ...whys].slice(0, -1).map((a, i) => link(a, whys[i], { route: "straight" }))];
    },
  },
  {
    id: "fishbone",
    name: "Fishbone (cause and effect)",
    desc: "Group causes of a problem into 6 categories",
    category: "Meetings & workshops",
    build: () => {
      const head = shape(1100, 230, 200, 100, "round", "Problem", P.pink, { fs: 18 });
      const tail = shape(0, 265, 20, 30, "rect", "", "ink");
      const spine = link(tail, head, { route: "straight" });
      const cats = ["People", "Process", "Tools", "Materials", "Environment", "Measurement"];
      const out: Item[] = [head, tail, spine];
      cats.forEach((c, i) => {
        const top = i < 3,
          x = 150 + (i % 3) * 320;
        const label = shape(x, top ? 0 : 480, 180, 60, "rect", c, top ? P.sky : P.peach, { fs: 16 });
        const anchor = shape(x + 150, 275, 10, 10, "ellipse", "", "ink");
        out.push(label, anchor, link(label, anchor, { route: "straight", arrows: "end" }));
      });
      return out;
    },
  },

  /* ===== Planning ===== */
  {
    id: "kanban",
    name: "Kanban",
    desc: "Backlog, to do, doing, done",
    category: "Strategy & planning",
    build: () =>
      ["Backlog", "To do", "Doing", "Done"].flatMap((t, i) => [frame(i * 280, 0, 250, 680, t, P.grey), sticky(i * 280 + 45, 30, i === 0 ? "New task" : "", [P.grey, P.blue, P.yellow, P.green][i])]),
  },
  {
    id: "week",
    name: "Weekly plan",
    desc: "Monday to Friday columns",
    category: "Strategy & planning",
    build: () => ["Mon", "Tue", "Wed", "Thu", "Fri"].flatMap((d, i) => [frame(i * 220, 0, 200, 520, d, P.grey), sticky(i * 220 + 20, 20, "", P.yellow)]),
  },
  {
    id: "roadmap",
    name: "Roadmap",
    desc: "Four quarters across three workstreams",
    category: "Strategy & planning",
    build: () => {
      const qs = ["Q1", "Q2", "Q3", "Q4"],
        lanes: [string, string][] = [
          ["Product", P.blue],
          ["Engineering", P.green],
          ["Marketing", P.orange],
        ];
      const out: Item[] = [frame(0, 0, 200 + qs.length * 300, 80 + lanes.length * 200, "Roadmap 2027")];
      qs.forEach((q, i) => out.push(text(220 + i * 300, 20, 260, q, { fs: 22 })));
      lanes.forEach(([l, c], j) => {
        out.push({ ...shape(20, 70 + j * 200, 170, 180, "rect", l, c, { fs: 18 }), op: 0.6 });
        out.push(shape(220 + (j % 2) * 300, 110 + j * 200, 260, 70, "round", "Milestone", c));
      });
      return out;
    },
  },
  {
    id: "timeline",
    name: "Timeline",
    desc: "Milestones along a line",
    category: "Strategy & planning",
    build: () => {
      const dots = [0, 1, 2, 3, 4].map((i) => shape(i * 260, 200, 24, 24, "ellipse", "", "#2f5bff"));
      const out: Item[] = [...dots];
      for (let i = 1; i < dots.length; i++) out.push(link(dots[i - 1], dots[i], { route: "straight", arrows: "none" }));
      ["Kick-off", "Design", "Build", "Test", "Launch"].forEach((t, i) => {
        out.push(text(i * 260 - 60, i % 2 ? 250 : 120, 150, t, { fs: 18 }));
        out.push(text(i * 260 - 60, i % 2 ? 280 : 150, 150, "Date", { fs: 14, color: "#6b6b70" }));
      });
      return out;
    },
  },
  {
    id: "eisenhower",
    name: "Eisenhower matrix",
    desc: "Urgent vs important: do, plan, delegate, drop",
    category: "Strategy & planning",
    build: () => [
      text(220, 0, 400, "Urgent", { fs: 18, color: "#6b6b70" }),
      text(640, 0, 400, "Not urgent", { fs: 18, color: "#6b6b70" }),
      text(0, 150, 190, "Important", { fs: 18, color: "#6b6b70" }),
      text(0, 570, 190, "Not important", { fs: 18, color: "#6b6b70" }),
      ...panel(200, 40, 410, 400, "Do first", "", P.pink),
      ...panel(630, 40, 410, 400, "Schedule", "", P.blue),
      ...panel(200, 460, 410, 400, "Delegate", "", P.yellow),
      ...panel(630, 460, 410, 400, "Don't do", "", P.grey),
    ],
  },
  {
    id: "sprint",
    name: "Sprint planning",
    desc: "Goal, capacity, committed stories, risks",
    category: "Strategy & planning",
    build: () => [
      frame(0, 0, 1240, 640, "Sprint planning"),
      ...panel(30, 30, 380, 180, "Sprint goal", "One sentence everyone can repeat", P.yellow),
      ...panel(30, 230, 380, 180, "Capacity", "People × days, holidays", P.blue),
      ...panel(30, 430, 380, 180, "Risks and dependencies", "", P.pink),
      ...panel(430, 30, 780, 580, "Committed stories", "", P.green),
      sticky(450, 100, "Story · points", P.green),
      sticky(630, 100, "", P.green),
    ],
  },
  {
    id: "meeting",
    name: "Meeting notes",
    desc: "Agenda, notes, decisions, action items",
    category: "Strategy & planning",
    build: () => [
      frame(0, 0, 900, 700, "Meeting"),
      text(30, 20, 840, "Meeting title · date", { fs: 28 }),
      ...panel(30, 80, 410, 280, "Agenda", "1.\n2.\n3.", P.sky),
      ...panel(460, 80, 410, 280, "Notes", "", P.lemon),
      ...panel(30, 380, 410, 290, "Decisions", "", P.green),
      ...panel(460, 380, 410, 290, "Action items", "Who · what · by when", P.peach),
    ],
  },
  {
    id: "okr",
    name: "OKRs",
    desc: "One objective with three key results",
    category: "Strategy & planning",
    build: () => {
      const o = shape(0, 140, 260, 120, "round", "Objective", P.yellow, { fs: 20 });
      const krs = [0, 1, 2].map((i) => shape(380, i * 140, 280, 100, "round", `Key result ${i + 1}\n0% → 100%`, P.blue));
      return [o, ...krs, ...krs.map((k) => link(o, k, { route: "curve" }))];
    },
  },

  /* ===== Strategy ===== */
  {
    id: "swot",
    name: "SWOT analysis",
    desc: "Strengths, weaknesses, opportunities, threats",
    category: "Strategy & planning",
    build: () =>
      (
        [
          ["Strengths", "Internal, helpful", P.green],
          ["Weaknesses", "Internal, harmful", P.pink],
          ["Opportunities", "External, helpful", P.blue],
          ["Threats", "External, harmful", P.orange],
        ] as [string, string, string][]
      ).flatMap(([t, h, c], i) => panel((i % 2) * 520, Math.floor(i / 2) * 420, 500, 400, t, h, c)),
  },
  {
    id: "lean",
    name: "Lean canvas",
    desc: "One-page business plan for a new idea",
    category: "Strategy & planning",
    build: () => {
      const W = 240,
        H = 260;
      return [
        ...panel(0, 0, W, H * 2, "Problem", "Top 3 problems", P.pink),
        ...panel(W, 0, W, H, "Solution", "Top 3 features", P.green),
        ...panel(W, H, W, H, "Key metrics", "What you'll measure", P.sky),
        ...panel(W * 2, 0, W, H * 2, "Unique value proposition", "Single, clear message", P.yellow),
        ...panel(W * 3, 0, W, H, "Unfair advantage", "Can't be copied or bought", P.purple),
        ...panel(W * 3, H, W, H, "Channels", "Path to customers", P.blue),
        ...panel(W * 4, 0, W, H * 2, "Customer segments", "Target customers, early adopters", P.orange),
        ...panel(0, H * 2, W * 2.5, 200, "Cost structure", "", P.grey),
        ...panel(W * 2.5, H * 2, W * 2.5, 200, "Revenue streams", "", P.mint),
      ];
    },
  },
  {
    id: "bmc",
    name: "Business model canvas",
    desc: "The nine building blocks of a business",
    category: "Strategy & planning",
    build: () => {
      const W = 240,
        H = 260;
      return [
        ...panel(0, 0, W, H * 2, "Key partners", "", P.sky),
        ...panel(W, 0, W, H, "Key activities", "", P.blue),
        ...panel(W, H, W, H, "Key resources", "", P.blue),
        ...panel(W * 2, 0, W, H * 2, "Value propositions", "", P.yellow),
        ...panel(W * 3, 0, W, H, "Customer relationships", "", P.orange),
        ...panel(W * 3, H, W, H, "Channels", "", P.orange),
        ...panel(W * 4, 0, W, H * 2, "Customer segments", "", P.pink),
        ...panel(0, H * 2, W * 2.5, 200, "Cost structure", "", P.grey),
        ...panel(W * 2.5, H * 2, W * 2.5, 200, "Revenue streams", "", P.green),
      ];
    },
  },
  {
    id: "impact",
    name: "Impact / effort matrix",
    desc: "Prioritise ideas: quick wins first",
    category: "Strategy & planning",
    build: () => [
      text(0, 380, 160, "Impact ↑", { fs: 18, color: "#6b6b70" }),
      text(560, 860, 300, "Effort →", { fs: 18, color: "#6b6b70" }),
      ...panel(170, 0, 410, 410, "Quick wins", "High impact, low effort", P.green),
      ...panel(600, 0, 410, 410, "Big bets", "High impact, high effort", P.blue),
      ...panel(170, 430, 410, 410, "Fill-ins", "Low impact, low effort", P.yellow),
      ...panel(600, 430, 410, 410, "Money pit", "Low impact, high effort", P.pink),
    ],
  },
  {
    id: "decision",
    name: "Decision matrix",
    desc: "Score options against weighted criteria",
    category: "Strategy & planning",
    build: () => {
      const crit = ["Cost", "Speed", "Risk", "Fit", "Total"],
        opts = ["Option A", "Option B", "Option C"];
      const out: Item[] = [text(0, 0, 900, "Which option should we pick?", { fs: 26 })];
      crit.forEach((c, i) => out.push(shape(200 + i * 150, 60, 140, 56, "rect", c, i === 4 ? P.yellow : P.sky)));
      opts.forEach((o, j) => {
        out.push(shape(40, 126 + j * 66, 150, 56, "rect", o, P.grey));
        crit.forEach((_, i) => out.push(shape(200 + i * 150, 126 + j * 66, 140, 56, "rect", "", "#ffffff")));
      });
      return out;
    },
  },

  /* ===== Research & UX ===== */
  {
    id: "journey",
    name: "Customer journey map",
    desc: "Stages × actions, thoughts, feelings, opportunities",
    category: "Research & design",
    build: () => {
      const stages = ["Discover", "Consider", "Buy", "Use", "Recommend"],
        rows: [string, string][] = [
          ["Actions", P.sky],
          ["Thoughts", P.lemon],
          ["Feelings", P.rose],
          ["Opportunities", P.green],
        ];
      const out: Item[] = [frame(0, 0, 180 + stages.length * 220, 80 + rows.length * 190, "Customer journey")];
      stages.forEach((s, i) => out.push(shape(190 + i * 220, 20, 200, 50, "arrow", s, P.blue, { fs: 15 })));
      rows.forEach(([r, c], j) => {
        out.push(text(20, 110 + j * 190, 150, r, { fs: 18 }));
        stages.forEach((_, i) => out.push(sticky(210 + i * 220, 90 + j * 190, "", c, 160)));
      });
      return out;
    },
  },
  {
    id: "empathy",
    name: "Empathy map",
    desc: "What they say, think, do and feel",
    category: "Research & design",
    build: () => [
      ...panel(0, 0, 440, 360, "Says", "Quotes from interviews", P.sky),
      ...panel(460, 0, 440, 360, "Thinks", "What occupies their mind?", P.purple),
      ...panel(0, 380, 440, 360, "Does", "Actions and behaviour", P.green),
      ...panel(460, 380, 440, 360, "Feels", "Worries and hopes", P.pink),
      shape(350, 290, 200, 160, "ellipse", "User", "#ffffff", { fs: 20, z: 20 }),
    ],
  },
  {
    id: "persona",
    name: "User persona",
    desc: "Who they are, goals, frustrations",
    category: "Research & design",
    build: () => [
      frame(0, 0, 900, 620, "Persona"),
      shape(30, 30, 160, 160, "ellipse", "Photo", P.grey),
      text(220, 40, 640, "Name, role", { fs: 28 }),
      text(220, 90, 640, "Age · location · tech comfort", { fs: 16, color: "#6b6b70" }),
      ...panel(30, 220, 270, 370, "Goals", "", P.green),
      ...panel(315, 220, 270, 370, "Frustrations", "", P.pink),
      ...panel(600, 220, 270, 370, "Quote and habits", "", P.lemon),
    ],
  },
  {
    id: "storymap",
    name: "User story map",
    desc: "Activities, steps and stories by release",
    category: "Research & design",
    build: () => {
      const acts = ["Sign up", "Set up", "Use daily", "Share"];
      const out: Item[] = [];
      acts.forEach((a, i) => {
        out.push(sticky(i * 380, 0, a, P.orange, 140));
        out.push(sticky(i * 380, 170, "Step", P.blue, 140), sticky(i * 380 + 170, 170, "Step", P.blue, 140));
        out.push(sticky(i * 380, 380, "Story", P.yellow, 140));
      });
      out.push(text(-200, 400, 180, "Release 1", { fs: 18, color: "#6b6b70" }), text(-200, 560, 180, "Release 2", { fs: 18, color: "#6b6b70" }));
      return out;
    },
  },

  /* ===== Diagrams ===== */
  {
    id: "flow",
    name: "Flowchart",
    desc: "Start, steps, a decision and two outcomes",
    category: "Diagramming & mapping",
    build: () => {
      const s = shape(0, 40, 160, 70, "ellipse", "Start", P.green);
      const a = shape(240, 40, 180, 70, "round", "Do the thing", P.blue);
      const d = shape(500, 15, 170, 120, "diamond", "Worked?", P.yellow);
      const y = shape(760, -60, 180, 70, "round", "Ship it", P.blue);
      const nn = shape(760, 140, 180, 70, "round", "Fix and retry", P.pink);
      const e = shape(1020, -60, 160, 70, "ellipse", "End", P.green);
      return [s, a, d, y, nn, e, link(s, a), link(a, d), link(d, y, { label: "Yes" }), link(d, nn, { label: "No" }), link(y, e), link(nn, a, { dash: true })];
    },
  },
  {
    id: "swimlane",
    name: "Swimlane process",
    desc: "Who does what, step by step",
    category: "Diagramming & mapping",
    build: () => {
      const lanes: [string, string][] = [
        ["Customer", P.sky],
        ["Sales", P.lemon],
        ["Support", P.mint],
      ];
      const out: Item[] = [];
      lanes.forEach(([l, c], j) => {
        out.push({ ...shape(0, j * 170, 1180, 160, "rect", "", c), op: 0.5, sw: 1, z: 1 });
        out.push(text(16, j * 170 + 60, 140, l, { fs: 18 }));
      });
      const a = shape(180, 45, 170, 70, "round", "Request demo", "#ffffff");
      const b = shape(420, 215, 170, 70, "round", "Book call", "#ffffff");
      const c = shape(660, 200, 160, 100, "diamond", "Good fit?", "#ffffff");
      const d = shape(900, 45, 170, 70, "round", "Sign up", "#ffffff");
      const e = shape(900, 385, 170, 70, "round", "Onboarding", "#ffffff");
      return [...out, a, b, c, d, e, link(a, b), link(b, c), link(c, d, { label: "Yes" }), link(d, e)];
    },
  },
  {
    id: "mind",
    name: "Mind map",
    desc: "A central idea with four branches",
    category: "Diagramming & mapping",
    build: () => {
      const root = mind(0, 160, "Central idea", P.yellow, 200, 64, 20);
      const kids = ["Goals", "People", "Risks", "Next steps"].map((t, i) => mind(300, i * 90, t, [P.blue, P.green, P.pink, P.purple][i]));
      return [root, ...kids, ...kids.map((k) => ({ ...link(root, k, { route: "curve", arrows: "none" }), sw: 2 }))];
    },
  },
  {
    id: "org",
    name: "Org chart",
    desc: "Teams and reporting lines",
    category: "Diagramming & mapping",
    build: () => {
      const ceo = shape(460, 0, 200, 80, "round", "CEO\nName", P.yellow);
      const heads = ["Product", "Engineering", "Sales"].map((t, i) => shape(100 + i * 360, 160, 200, 80, "round", `Head of ${t}\nName`, P.blue));
      const out: Item[] = [ceo, ...heads, ...heads.map((h) => link(ceo, h))];
      heads.forEach((h, i) =>
        [0, 1].forEach((k) => {
          const m = shape(20 + i * 360 + k * 190, 320, 170, 70, "round", "Team member", "#ffffff", { fs: 14 });
          out.push(m, link(h, m));
        }),
      );
      return out;
    },
  },
  {
    id: "network",
    name: "Network diagram",
    desc: "Internet, firewall, switches, servers and clients",
    category: "Diagramming & mapping",
    build: () => {
      const inet = shape(470, 0, 200, 90, "ellipse", "Internet", P.sky);
      const fw = shape(480, 160, 180, 70, "rect", "Firewall", P.pink);
      const rt = shape(480, 290, 180, 70, "round", "Core router", P.orange);
      const sw1 = shape(200, 430, 180, 60, "round", "Switch · Floor 1", P.yellow);
      const sw2 = shape(760, 430, 180, 60, "round", "Switch · Floor 2", P.yellow);
      const srv = shape(1040, 280, 140, 110, "cylinder", "File server", P.grey);
      const wifi = shape(760, 560, 180, 60, "hexagon", "Wi-Fi AP", P.green);
      const pcs = [0, 1, 2].map((i) => shape(60 + i * 160, 570, 140, 60, "rect", `PC ${i + 1}`, "#ffffff", { fs: 14 }));
      return [
        frame(0, -60, 1220, 720, "Office network"),
        inet, fw, rt, sw1, sw2, srv, wifi, ...pcs,
        link(inet, fw, { route: "straight", arrows: "none" }),
        link(fw, rt, { route: "straight", arrows: "none" }),
        link(rt, sw1, { arrows: "none" }),
        link(rt, sw2, { arrows: "none" }),
        link(rt, srv, { arrows: "none", label: "VLAN 20" }),
        link(sw2, wifi, { route: "straight", arrows: "none" }),
        ...pcs.map((p) => link(sw1, p, { arrows: "none" })),
      ];
    },
  },
];

