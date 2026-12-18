import type { Cap, Item, ShapeKind } from "./types";

/**
 * The second, larger set of templates, grouped like Miro's gallery
 * (meetings, ideation, research, agile, strategy, diagramming, presentations, wireframes).
 * Coordinates are relative; the board places them beside existing content.
 */

export type Category =
  | "Meetings & workshops"
  | "Ideation & brainstorming"
  | "Research & design"
  | "Agile workflows"
  | "Strategy & planning"
  | "Diagramming & mapping"
  | "Presentations & slides"
  | "Wireframing & prototyping";
export type Role = "Engineering" | "Product management" | "Project management" | "Design" | "Agile coach";
export type Template = { id: string; name: string; desc: string; category: Category; also?: Category[]; roles?: Role[]; build: () => Item[] };

/* ---------- builders ---------- */
let n = 0;
const id = () => `u${++n}`;
const P = { yellow: "#ffe066", orange: "#ffb366", pink: "#ff9ec4", purple: "#c9b6ff", blue: "#9fd3ff", green: "#a8e6a1", mint: "#b8f2e6", peach: "#ffd6a5", rose: "#ffc9c9", sky: "#cfe3ff", lemon: "#fff6b3", grey: "#e9ecef", red: "#ff8787", dark: "#1f2430", white: "#ffffff" };
const MUTED = "#6b6b70";

const st = (x: number, y: number, t = "", color = P.yellow, size = 150): Item => ({ id: id(), type: "sticky", z: 10, x, y, w: size, h: size, text: t, color, fs: size < 140 ? 14 : 16 });
const tx = (x: number, y: number, w: number, t: string, fs = 20, color = "ink", extra: Partial<Item> = {}): Item => ({
  id: id(),
  type: "text",
  z: 12,
  x,
  y,
  w,
  // estimate wrapped lines so the box fits its text
  h: Math.ceil(fs * 1.45) * Math.max(1, t.split("\n").reduce((a, l) => a + Math.max(1, Math.ceil((l.length * fs * 0.52) / w)), 0)) + 4,
  text: t,
  color,
  fs,
  ...extra,
});
const fr = (x: number, y: number, w: number, h: number, t: string, color = P.white, extra: Partial<Item> = {}): Item => ({ id: id(), type: "frame", z: 0, x, y, w, h, text: t, color, ...extra });
const sh = (x: number, y: number, w: number, h: number, kind: ShapeKind, t = "", color = P.white, extra: Partial<Item> = {}): Item => ({ id: id(), type: "shape", shape: kind, z: 10, x, y, w, h, text: t, color, fs: 16, ...extra });
/** A soft background panel with a heading and an optional hint. */
const pn = (x: number, y: number, w: number, h: number, title: string, hint: string, color: string): Item[] => [
  sh(x, y, w, h, "rect", "", color, { z: 1, op: 0.45, sw: 1 }),
  tx(x + 16, y + 14, w - 32, title, 20),
  ...(hint ? [tx(x + 16, y + 46, w - 32, hint, 14, MUTED)] : []),
];
type LnOpt = { route?: Item["route"]; label?: string; arrows?: Item["arrows"]; dash?: boolean; cs?: Cap; ce?: Cap; sw?: number; color?: string };
const ln = (a: Item | { x: number; y: number }, b: Item | { x: number; y: number }, o: LnOpt = {}): Item => ({
  id: id(),
  type: "line",
  z: 5,
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  from: "id" in a ? { id: a.id } : a,
  to: "id" in b ? { id: b.id } : b,
  route: o.route ?? "elbow",
  arrows: o.arrows ?? "end",
  color: o.color ?? "ink",
  ...(o.label ? { text: o.label } : {}),
  ...(o.dash ? { dash: true } : {}),
  ...(o.cs ? { cs: o.cs } : {}),
  ...(o.ce ? { ce: o.ce } : {}),
  ...(o.sw ? { sw: o.sw } : {}),
});
const tb = (x: number, y: number, rows: string[][], cw?: number[], color = P.grey, unit = 160, rowH = 44): Item => {
  const widths = cw ?? Array(rows[0].length).fill(1);
  return { id: id(), type: "table", z: 10, x, y, w: widths.reduce((a, b) => a + b, 0) * unit, h: rows.length * rowH, rows, cw: widths, color, fs: 14 };
};
/** An icon from the library; its drawing is filled in when the template is used. */
const ic = (x: number, y: number, icon: string, label = "", color = "ink", size = 64): Item => ({ id: id(), type: "icon", z: 11, x, y, w: size, h: size, icon, text: label, color, fs: 14 });
const blank = (k: number) => Array.from({ length: k }, () => "");
/** Columns of stickies under headings, inside a frame. */
function columns(title: string, cols: [string, string, string?][], perCol = 2, colW = 360): Item[] {
  const out: Item[] = [fr(0, 0, cols.length * colW + 40, 600, title)];
  cols.forEach(([t, c, hint], i) => {
    const x = 40 + i * colW;
    out.push(...pn(x, 30, colW - 30, 540, t, hint ?? "", c));
    for (let k = 0; k < perCol; k++) out.push(st(x + 16 + (k % 2) * 160, 120 + Math.floor(k / 2) * 165, "", c));
  });
  return out;
}
/** A 2 × 2 grid of panels. */
function quad(title: string, cells: [string, string, string][], size = 520): Item[] {
  const out: Item[] = [fr(0, 0, size * 2 + 60, size * 2 + 60, title)];
  cells.forEach(([t, hint, c], i) => {
    const x = 20 + (i % 2) * (size + 20),
      y = 20 + Math.floor(i / 2) * (size + 20);
    out.push(...pn(x, y, size, size, t, hint, c), st(x + 20, y + 110, "", c));
  });
  return out;
}
/** A 16:9 slide frame. */
const slide = (x: number, y: number, name: string, color = P.white): Item => fr(x, y, 960, 540, name, color);
const S = 1040; // slide pitch

/* ---------- templates ---------- */

export const TEMPLATES2: Template[] = [
  /* ===== Meetings & workshops ===== */
  {
    id: "checkin",
    name: "Check-in icebreaker",
    desc: "How is everyone arriving today? Put a dot under your mood",
    category: "Meetings & workshops",
    build: () => {
      const moods: [string, string, string][] = [
        ["Energised", P.green, "zap"],
        ["Good", P.mint, "smile"],
        ["Okay", P.lemon, "meh"],
        ["Tired", P.peach, "coffee"],
        ["Stressed", P.rose, "frown"],
      ];
      const out: Item[] = [fr(0, 0, 1260, 620, "Check-in"), tx(40, 30, 1100, "How are you arriving today?", 36)];
      moods.forEach(([t, c, icon], i) => {
        out.push(sh(40 + i * 240, 130, 200, 200, "ellipse", "", c), ic(108 + i * 240, 170, icon), tx(40 + i * 240, 250, 200, t, 20, "ink", { ta: "c" }));
        out.push(st(65 + i * 240, 370, "Your name", c, 150));
      });
      return out;
    },
  },
  {
    id: "agenda",
    name: "Meeting agenda",
    desc: "Timed agenda with owners and a parking lot",
    category: "Meetings & workshops",
    roles: ["Project management"],
    build: () => [
      fr(0, 0, 1240, 640, "Meeting agenda"),
      tx(40, 30, 760, "Meeting name · date", 32),
      tx(40, 80, 760, "Goal: what we want to leave with", 18, MUTED),
      tb(40, 140, [["Time", "Topic", "Owner", "Outcome"], ["10:00", "Welcome and goals", "", ""], ["10:05", "", "", ""], ["10:20", "", "", ""], ["10:40", "", "", ""], ["10:55", "Wrap-up and actions", "", ""]], [0.6, 2, 1, 1.4]),
      ...pn(880, 30, 320, 580, "Parking lot", "Good ideas for another time", P.lemon),
      st(900, 120, "", P.yellow, 130),
    ],
  },
  {
    id: "actions",
    name: "Meeting action items",
    desc: "Decisions, actions, owners and due dates",
    category: "Meetings & workshops",
    roles: ["Project management", "Agile coach"],
    build: () => [
      fr(0, 0, 1240, 620, "Action items"),
      ...pn(40, 30, 380, 560, "Decisions", "What we agreed", P.mint),
      st(60, 120, "", P.green, 140),
      tx(460, 30, 700, "Actions", 24),
      tb(460, 80, [["Action", "Owner", "Due", "Status"], ...Array.from({ length: 6 }, () => ["", "", "", "To do"])], [2.2, 1, 0.8, 0.8]),
    ],
  },
  {
    id: "standup",
    name: "Daily standup",
    desc: "Yesterday, today and blockers for each person",
    category: "Agile workflows",
    also: ["Meetings & workshops"],
    roles: ["Engineering", "Agile coach"],
    build: () => {
      const cols: [string, string][] = [
        ["Yesterday", P.sky],
        ["Today", P.green],
        ["Blockers", P.rose],
      ];
      const out: Item[] = [fr(0, 0, 1300, 720, "Daily standup")];
      cols.forEach(([t, c], i) => out.push(tx(260 + i * 340, 30, 300, t, 24)));
      ["Person 1", "Person 2", "Person 3", "Person 4"].forEach((p, r) => {
        out.push(tx(40, 110 + r * 150, 200, p, 20));
        cols.forEach(([, c], i) => out.push(st(260 + i * 340, 80 + r * 150, "", c, 130)));
      });
      return out;
    },
  },
  {
    id: "ssc",
    name: "Start, stop, continue",
    desc: "What to start, stop and keep doing",
    category: "Agile workflows",
    also: ["Meetings & workshops"],
    roles: ["Agile coach"],
    build: () =>
      columns("Start, stop, continue", [
        ["Start", P.green, "Things we should try"],
        ["Stop", P.rose, "Things that don't help"],
        ["Continue", P.sky, "Things that work"],
      ]),
  },
  {
    id: "4ls",
    name: "4 Ls retrospective",
    desc: "Liked, learned, lacked, longed for",
    category: "Agile workflows",
    also: ["Meetings & workshops"],
    roles: ["Agile coach"],
    build: () =>
      quad("4 Ls retrospective", [
        ["Liked", "What went well?", P.green],
        ["Learned", "What did we learn?", P.sky],
        ["Lacked", "What was missing?", P.rose],
        ["Longed for", "What do we wish we had?", P.purple],
      ]),
  },
  {
    id: "msg",
    name: "Mad, sad, glad",
    desc: "A feelings-first retrospective",
    category: "Agile workflows",
    also: ["Meetings & workshops"],
    roles: ["Agile coach"],
    build: () =>
      columns("Mad, sad, glad", [
        ["Mad", P.red, "What frustrated you?"],
        ["Sad", P.sky, "What disappointed you?"],
        ["Glad", P.green, "What made you happy?"],
      ]),
  },
  {
    id: "sailboat",
    name: "Sailboat retrospective",
    desc: "Wind, anchors, rocks and the island you're sailing to",
    category: "Agile workflows",
    also: ["Meetings & workshops"],
    roles: ["Agile coach"],
    build: () => [
      fr(0, 0, 1400, 820, "Sailboat retrospective"),
      sh(0, 470, 1400, 350, "rect", "", "#9fd3ff", { z: 1, op: 0.6, sw: 0 }),
      sh(1060, 330, 300, 170, "ellipse", "Island\nOur goal", P.green, { fs: 20 }),
      sh(560, 300, 160, 150, "triangle", "", P.white),
      sh(500, 450, 280, 70, "trapezoid", "", P.peach, { fv: true }),
      ic(40, 40, "wind", "", "#4b6584", 80),
      tx(140, 50, 340, "Wind\nWhat pushes us forward?", 20),
      ic(560, 640, "anchor", "", "#4b6584", 80),
      tx(660, 650, 340, "Anchors\nWhat slows us down?", 20),
      ic(1080, 620, "mountain", "", "#4b6584", 80),
      tx(1180, 630, 200, "Rocks\nRisks ahead", 20),
      st(60, 160, "", P.yellow, 130),
      st(210, 160, "", P.yellow, 130),
      st(360, 640, "", P.rose, 130),
      st(1100, 160, "", P.orange, 130),
    ],
  },
  {
    id: "rbt",
    name: "Rose, bud, thorn",
    desc: "Highlights, opportunities and pain points",
    category: "Meetings & workshops",
    also: ["Research & design"],
    roles: ["Design"],
    build: () =>
      columns("Rose, bud, thorn", [
        ["Rose", P.pink, "Highlights and successes"],
        ["Bud", P.green, "Ideas and opportunities"],
        ["Thorn", P.grey, "Pain points and problems"],
      ]),
  },
  {
    id: "kickoff",
    name: "Project kickoff",
    desc: "Goals, scope, team, timeline, risks and success measures",
    category: "Meetings & workshops",
    also: ["Strategy & planning"],
    roles: ["Project management", "Product management"],
    build: () => {
      const cells: [string, string, string][] = [
        ["Goals", "Why are we doing this?", P.yellow],
        ["Scope", "In scope / out of scope", P.sky],
        ["Team and roles", "Who does what", P.mint],
        ["Timeline", "Key dates and milestones", P.purple],
        ["Risks", "What could go wrong?", P.rose],
        ["Success", "How we'll know it worked", P.green],
      ];
      const out: Item[] = [fr(0, 0, 1300, 900, "Project kickoff"), tx(40, 24, 900, "Project name", 36)];
      cells.forEach(([t, h, c], i) => out.push(...pn(40 + (i % 3) * 410, 100 + Math.floor(i / 3) * 400, 390, 380, t, h, c), st(60 + (i % 3) * 410, 190 + Math.floor(i / 3) * 400, "", c, 130)));
      return out;
    },
  },
  {
    id: "feedback",
    name: "Feedback grid",
    desc: "Worked well, change, questions, ideas",
    category: "Meetings & workshops",
    also: ["Research & design"],
    build: () =>
      quad("Feedback grid", [
        ["Worked well", "+", P.green],
        ["Could change", "Δ", P.peach],
        ["Questions", "?", P.sky],
        ["Ideas", "!", P.yellow],
      ]),
  },
  {
    id: "hats",
    name: "Six thinking hats",
    desc: "Look at a topic six ways: facts, feelings, risks, benefits, ideas, process",
    category: "Meetings & workshops",
    also: ["Ideation & brainstorming"],
    build: () =>
      columns(
        "Six thinking hats",
        [
          ["White · Facts", P.grey],
          ["Red · Feelings", P.red],
          ["Black · Risks", "#adb5bd"],
          ["Yellow · Benefits", P.yellow],
          ["Green · Ideas", P.green],
          ["Blue · Process", P.blue],
        ],
        2,
        340,
      ),
  },

  /* ===== Ideation & brainstorming ===== */
  {
    id: "crazy8",
    name: "Crazy Eights",
    desc: "Sketch eight ideas in eight minutes",
    category: "Ideation & brainstorming",
    also: ["Wireframing & prototyping"],
    roles: ["Design"],
    build: () => {
      const out: Item[] = [fr(0, 0, 1320, 760, "Crazy Eights"), tx(40, 24, 1000, "One minute per box. Sketch fast; don't judge.", 18, MUTED)];
      for (let i = 0; i < 8; i++) out.push(sh(40 + (i % 4) * 320, 80 + Math.floor(i / 4) * 340, 300, 320, "rect", "", P.white, { va: "t", ta: "l", text: `${i + 1}`, fs: 20, bc: "#adb5bd" }));
      return out;
    },
  },
  {
    id: "affinity",
    name: "Affinity diagram",
    desc: "Group raw notes into themes",
    category: "Ideation & brainstorming",
    also: ["Research & design"],
    roles: ["Design", "Product management"],
    build: () => {
      const out: Item[] = [fr(0, 0, 1700, 820, "Affinity diagram"), ...pn(40, 30, 380, 760, "Unsorted notes", "Drop everything here first", P.grey)];
      for (let i = 0; i < 6; i++) out.push(st(60 + (i % 2) * 170, 120 + Math.floor(i / 2) * 170, "", P.yellow, 150));
      ["Theme A", "Theme B", "Theme C"].forEach((t, i) => {
        out.push(fr(460 + i * 410, 30, 380, 760, "", P.white), st(480 + i * 410, 50, t, [P.purple, P.blue, P.green][i], 150));
        out[out.length - 1].fs = 20;
      });
      return out;
    },
  },
  {
    id: "lotus",
    name: "Lotus diagram",
    desc: "One core idea, eight themes, eight ideas each",
    category: "Ideation & brainstorming",
    build: () => {
      const out: Item[] = [fr(0, 0, 1520, 1520, "Lotus diagram")];
      const cell = 150,
        gap = 8,
        block = cell * 3 + gap * 2 + 40;
      const colors = [P.yellow, P.sky, P.green, P.pink, P.peach, P.purple, P.mint, P.lemon];
      for (let B = 0; B < 9; B++) {
        const bx = 20 + (B % 3) * block,
          by = 20 + Math.floor(B / 3) * block;
        const ring = B === 4 ? null : B < 4 ? B : B - 1;
        for (let c = 0; c < 9; c++) {
          const center = c === 4;
          const color = B === 4 ? (center ? P.orange : colors[c < 4 ? c : c - 1]) : center ? colors[ring!] : P.white;
          const t = B === 4 && center ? "Core idea" : center || (B === 4 && !center) ? `Theme ${B === 4 ? (c < 4 ? c + 1 : c) : ring! + 1}` : "";
          out.push(sh(bx + (c % 3) * (cell + gap), by + Math.floor(c / 3) * (cell + gap), cell, cell, "rect", t, color, { fs: 15, bc: "#ced4da" }));
        }
      }
      return out;
    },
  },
  {
    id: "hnw",
    name: "How, Now, Wow matrix",
    desc: "Sort ideas by originality and how easy they are",
    category: "Ideation & brainstorming",
    build: () => {
      const s = 480;
      const out: Item[] = [fr(0, 0, s * 2 + 180, s * 2 + 140, "How, Now, Wow")];
      const cells: [string, string, string][] = [
        ["How", "Original but hard to do (ideas for the future)", P.sky],
        ["Wow", "Original and easy to do (breakthroughs)", P.yellow],
        ["", "Ordinary and hard to do", P.grey],
        ["Now", "Ordinary and easy (quick wins)", P.green],
      ];
      cells.forEach(([t, h, c], i) => out.push(...pn(120 + (i % 2) * (s + 10), 30 + Math.floor(i / 2) * (s + 10), s, s, t, h, c)));
      out.push(tx(20, 30 + s - 20, 90, "Original\n↑", 16, MUTED, { ta: "c" }), tx(120, s * 2 + 60, s * 2, "Hard to do  ←   Ease   →  Easy", 16, MUTED, { ta: "c" }));
      return out;
    },
  },
  {
    id: "scamper",
    name: "SCAMPER",
    desc: "Seven prompts to rethink a product or idea",
    category: "Ideation & brainstorming",
    roles: ["Product management", "Design"],
    build: () =>
      columns(
        "SCAMPER",
        [
          ["Substitute", P.yellow, "What can we swap?"],
          ["Combine", P.orange, "What can we merge?"],
          ["Adapt", P.pink, "What can we borrow?"],
          ["Modify", P.purple, "What can we change?"],
          ["Put to other use", P.blue, "Where else could it work?"],
          ["Eliminate", P.mint, "What can we remove?"],
          ["Reverse", P.green, "What if we flipped it?"],
        ],
        1,
        280,
      ),
  },
  {
    id: "reverse",
    name: "Reverse brainstorming",
    desc: "How could we make it worse? Then flip each answer",
    category: "Ideation & brainstorming",
    build: () => {
      const a = sh(40, 220, 260, 140, "round", "Problem\nWhat we want to solve", P.yellow, { fs: 18 });
      const b = fr(380, 30, 460, 560, "How could we cause it or make it worse?", P.rose, { op: 0.5 });
      const c = fr(920, 30, 460, 560, "Flip each one into a solution", P.green, { op: 0.5 });
      return [fr(0, 0, 1420, 630, "Reverse brainstorming"), a, b, c, st(400, 90, "", P.rose, 140), st(560, 90, "", P.rose, 140), st(940, 90, "", P.green, 140), st(1100, 90, "", P.green, 140), ln(a, b), ln(b, c)];
    },
  },
  {
    id: "concept",
    name: "Concept map",
    desc: "Concepts joined by labelled relationships",
    category: "Diagramming & mapping",
    also: ["Ideation & brainstorming"],
    build: () => {
      const c = sh(420, 220, 220, 100, "ellipse", "Main concept", P.yellow, { fs: 20 });
      const k = [
        [60, 40, "Concept A", P.sky, "includes"],
        [780, 40, "Concept B", P.green, "causes"],
        [60, 440, "Concept C", P.pink, "requires"],
        [780, 440, "Concept D", P.purple, "leads to"],
      ] as const;
      const out: Item[] = [c];
      k.forEach(([x, y, t, col, rel]) => {
        const s = sh(x, y, 200, 80, "round", t, col);
        out.push(s, ln(c, s, { route: "straight", label: rel }));
      });
      const e = sh(420, 520, 220, 80, "round", "Example", P.white);
      out.push(e, ln(out[5], e, { route: "straight", label: "for example", dash: true }));
      return out;
    },
  },
  {
    id: "storyboard",
    name: "Storyboard",
    desc: "Six scenes with captions to tell a user's story",
    category: "Ideation & brainstorming",
    also: ["Research & design"],
    roles: ["Design"],
    build: () => {
      const out: Item[] = [fr(0, 0, 1300, 860, "Storyboard")];
      for (let i = 0; i < 6; i++) {
        const x = 40 + (i % 3) * 420,
          y = 40 + Math.floor(i / 3) * 400;
        out.push(sh(x, y, 380, 250, "rect", `Scene ${i + 1}`, P.white, { bc: "#adb5bd", tc: "#adb5bd" }), tx(x, y + 265, 380, "What happens here?", 16, MUTED));
      }
      return out;
    },
  },
  {
    id: "moodboard",
    name: "Moodboard",
    desc: "Images, colours and words that set a direction",
    category: "Ideation & brainstorming",
    also: ["Research & design"],
    roles: ["Design"],
    build: () => {
      const img = (x: number, y: number, w: number, h: number) => [sh(x, y, w, h, "rect", "", P.grey, { sw: 0 }), ic(x + w / 2 - 24, y + h / 2 - 24, "image", "", "#adb5bd", 48)];
      return [
        fr(0, 0, 1300, 820, "Moodboard"),
        ...img(40, 40, 520, 360),
        ...img(580, 40, 300, 360),
        ...img(900, 40, 360, 220),
        ...img(40, 420, 300, 360),
        ...img(360, 420, 520, 360),
        ...["#264653", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"].map((c, i) => sh(900 + i * 72, 290, 60, 60, "ellipse", "", c, { sw: 0 })),
        st(900, 420, "Calm", P.lemon, 110),
        st(1020, 420, "Warm", P.peach, 110),
        st(1140, 420, "Honest", P.mint, 110),
        tx(900, 560, 360, "Drop images here and add words that describe the feel.", 16, MUTED),
      ];
    },
  },
  {
    id: "brainwriting",
    name: "Brainwriting 6-3-5",
    desc: "Six people, three ideas each, five rounds",
    category: "Ideation & brainstorming",
    build: () => [
      fr(0, 0, 1060, 460, "Brainwriting 6-3-5"),
      tx(40, 24, 980, "Problem: write it here. Each round, add three ideas building on the row above.", 16, MUTED),
      tb(40, 70, [["Round", "Idea 1", "Idea 2", "Idea 3"], ...[1, 2, 3, 4, 5, 6].map((r) => [`${r}`, "", "", ""])], [0.5, 2, 2, 2]),
    ],
  },

  /* ===== Research & design ===== */
  {
    id: "cardsort",
    name: "Card sorting",
    desc: "Let users group content to shape your navigation",
    category: "Research & design",
    roles: ["Design"],
    build: () => {
      const out: Item[] = [fr(0, 0, 1620, 760, "Card sorting"), ...pn(40, 30, 300, 700, "Cards to sort", "One topic per card", P.grey)];
      for (let i = 0; i < 6; i++) out.push(sh(60, 110 + i * 100, 260, 80, "round", `Topic ${i + 1}`, P.white, { fs: 15 }));
      ["Group 1", "Group 2", "Group 3", "Group 4"].forEach((g, i) => out.push(fr(380 + i * 310, 30, 290, 700, g, [P.sky, P.mint, P.lemon, P.rose][i], { op: 0.5 })));
      return out;
    },
  },
  {
    id: "jtbd",
    name: "Jobs to be done",
    desc: "Job stories plus functional, emotional and social jobs",
    category: "Research & design",
    also: ["Strategy & planning"],
    roles: ["Product management", "Design"],
    build: () => [
      fr(0, 0, 1300, 760, "Jobs to be done"),
      tb(40, 40, [["When…", "I want to…", "So I can…"], ...Array.from({ length: 3 }, () => blank(3))], [1, 1, 1], P.lemon, 400),
      ...pn(40, 270, 390, 450, "Functional jobs", "The practical task", P.sky),
      ...pn(450, 270, 390, 450, "Emotional jobs", "How they want to feel", P.pink),
      ...pn(860, 270, 400, 450, "Social jobs", "How they want to be seen", P.mint),
    ],
  },
  {
    id: "synthesis",
    name: "Research insight synthesis",
    desc: "Observations → themes → insights → opportunities",
    category: "Research & design",
    roles: ["Design", "Product management"],
    build: () => {
      const cols: [string, string][] = [
        ["Observations", P.grey],
        ["Themes", P.sky],
        ["Insights", P.yellow],
        ["Opportunities", P.green],
      ];
      const out: Item[] = [fr(0, 0, 1540, 700, "Research synthesis")];
      const frames = cols.map(([t, c], i) => fr(40 + i * 375, 40, 335, 620, t, c, { op: 0.45 }));
      out.push(...frames);
      cols.forEach(([, c], i) => out.push(st(60 + i * 375, 100, "", c === P.grey ? P.white : c, 140), st(210 + i * 375, 100, "", c === P.grey ? P.white : c, 140)));
      for (let i = 0; i < 3; i++) out.push(ln(frames[i], frames[i + 1], { route: "straight" }));
      return out;
    },
  },
  {
    id: "vpc",
    name: "Value proposition canvas",
    desc: "Match what you offer to customer jobs, pains and gains",
    category: "Research & design",
    also: ["Strategy & planning"],
    roles: ["Product management"],
    build: () => [
      fr(0, 0, 1400, 700, "Value proposition canvas"),
      sh(40, 60, 580, 580, "rect", "", P.white, { sw: 2 }),
      sh(40, 60, 290, 580, "rect", "Products and services", P.sky, { op: 0.5, va: "m" }),
      sh(330, 60, 290, 290, "rect", "Gain creators", P.green, { op: 0.5 }),
      sh(330, 350, 290, 290, "rect", "Pain relievers", P.rose, { op: 0.5 }),
      sh(780, 60, 580, 580, "ellipse", "", P.white, { sw: 2 }),
      sh(860, 140, 230, 200, "rect", "Gains", P.green, { op: 0.5, sw: 0 }),
      sh(860, 360, 230, 200, "rect", "Pains", P.rose, { op: 0.5, sw: 0 }),
      sh(1100, 200, 190, 300, "rect", "Customer jobs", P.yellow, { op: 0.5, sw: 0 }),
      tx(40, 650, 580, "Value proposition", 18, MUTED, { ta: "c" }),
      tx(780, 650, 580, "Customer profile", 18, MUTED, { ta: "c" }),
    ],
  },
  {
    id: "critique",
    name: "Design critique",
    desc: "Put the design in the middle; collect I like, I wish, what if",
    category: "Research & design",
    roles: ["Design"],
    build: () => [
      fr(0, 0, 1500, 800, "Design critique"),
      sh(40, 40, 860, 720, "rect", "", P.grey, { sw: 0 }),
      ic(430, 360, "image", "Drop the design here", "#868e96", 80),
      ...pn(940, 40, 520, 230, "I like…", "", P.green),
      ...pn(940, 285, 520, 230, "I wish…", "", P.peach),
      ...pn(940, 530, 520, 230, "What if…", "", P.sky),
    ],
  },
  {
    id: "interview",
    name: "User interview guide",
    desc: "Goals, intro script, questions and notes",
    category: "Research & design",
    roles: ["Design", "Product management"],
    build: () => [
      fr(0, 0, 1400, 860, "User interview"),
      ...pn(40, 40, 420, 240, "Research goals", "What do we need to learn?", P.yellow),
      ...pn(40, 300, 420, 520, "Intro script", "Thank them, explain the session, ask for consent to record", P.grey),
      tx(500, 40, 400, "Questions", 24),
      tb(500, 90, [["#", "Question", "Follow-up"], ["1", "Tell me about the last time you…", "Why?"], ["2", "What was hardest about it?", ""], ["3", "How do you do it today?", ""], ["4", "What would make it easier?", ""], ["5", "Anything else we should know?", ""]], [0.3, 3, 1.5], P.sky),
      ...pn(500, 420, 860, 400, "Notes", "One observation per sticky", P.lemon),
      st(520, 500, "", P.yellow, 130),
      st(670, 500, "", P.yellow, 130),
    ],
  },
  {
    id: "usability",
    name: "Usability test plan",
    desc: "Tasks, success criteria and results per participant",
    category: "Research & design",
    also: ["Wireframing & prototyping"],
    roles: ["Design"],
    build: () => [
      fr(0, 0, 1420, 520, "Usability test"),
      tx(40, 24, 1000, "What we're testing and why", 22),
      tb(40, 80, [["Task", "Success looks like", "P1", "P2", "P3", "P4", "Notes"], ...Array.from({ length: 6 }, (_, i) => [`Task ${i + 1}`, "", "", "", "", "", ""])], [1.4, 2, 0.5, 0.5, 0.5, 0.5, 2.2]),
    ],
  },
  {
    id: "kwl",
    name: "KWL chart",
    desc: "What we know, want to know and learned",
    category: "Research & design",
    build: () =>
      columns("KWL chart", [
        ["Know", P.sky, "What we already know"],
        ["Want to know", P.yellow, "Questions we have"],
        ["Learned", P.green, "What we found out"],
      ]),
  },
  {
    id: "likert",
    name: "Likert scale",
    desc: "Rate statements from strongly disagree to strongly agree",
    category: "Research & design",
    build: () => [
      fr(0, 0, 1280, 520, "Likert scale"),
      tb(40, 40, [["Statement", "Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"], ...Array.from({ length: 6 }, (_, i) => [`Statement ${i + 1}`, "", "", "", "", ""])], [3, 1, 1, 1, 1, 1], P.grey, 150),
      ...[P.red, P.peach, P.lemon, P.mint, P.green].map((c, i) => sh(40 + 450 + i * 150 + 45, 450, 60, 40, "round", "", c, { sw: 0 })),
    ],
  },
  {
    id: "problem",
    name: "Customer problem statement",
    desc: "I am… trying to… but… because… which makes me feel…",
    category: "Research & design",
    roles: ["Product management", "Design"],
    build: () => [
      fr(0, 0, 1320, 420, "Customer problem statement"),
      tb(40, 40, [["I am…", "Trying to…", "But…", "Because…", "Which makes me feel…"], ...Array.from({ length: 3 }, () => blank(5))], [1, 1, 1, 1, 1], P.lemon, 248, 100),
    ],
  },

  /* ===== Agile workflows ===== */
  {
    id: "pi",
    name: "PI planning",
    desc: "Teams by iteration, milestones and ROAM risks",
    category: "Agile workflows",
    also: ["Strategy & planning"],
    roles: ["Agile coach", "Engineering", "Project management"],
    build: () => {
      const its = ["Iteration 1", "Iteration 2", "Iteration 3", "Iteration 4", "IP"];
      const teams = ["Milestones", "Team A", "Team B", "Team C"];
      const out: Item[] = [fr(0, 0, 1600, 900, "PI planning board")];
      its.forEach((t, i) => out.push(sh(220 + i * 270, 30, 260, 50, "rect", t, P.dark, { tc: "#ffffff", fs: 16, sw: 0 })));
      teams.forEach((t, r) => {
        out.push(sh(30, 90 + r * 190, 180, 180, "rect", t, r ? P.sky : P.peach, { fs: 18 }));
        its.forEach((_, i) => out.push(sh(220 + i * 270, 90 + r * 190, 260, 180, "rect", "", P.white, { bc: "#ced4da", z: 2 })));
      });
      out.push(st(235, 105, "Feature", P.blue, 110), st(505, 295, "Story", P.yellow, 110), sh(360, 100, 100, 40, "star", "", P.orange));
      return out;
    },
  },
  {
    id: "vsm",
    name: "Value stream map",
    desc: "Process steps, wait times and lead time",
    category: "Agile workflows",
    also: ["Diagramming & mapping"],
    roles: ["Agile coach", "Engineering"],
    build: () => {
      const steps = ["Request", "Design", "Build", "Test", "Release"];
      const out: Item[] = [fr(0, 0, 1500, 560, "Value stream map")];
      let prev: Item | null = null;
      steps.forEach((s, i) => {
        const b = sh(40 + i * 290, 60, 220, 90, "rect", s, P.sky, { fs: 18 });
        out.push(b, tb(40 + i * 290, 160, [["Cycle time", "2h"], ["People", "1"], ["% complete", "90%"]], [1.2, 0.8], P.white, 110, 34));
        if (prev) out.push(sh(prev.x + 228, 80, 54, 50, "triangle", "", P.yellow, { fs: 10 }), ln(prev, b, { route: "straight" }));
        prev = b;
        out.push(ln({ x: 40 + i * 290, y: 360 }, { x: 260 + i * 290, y: 360 }, { arrows: "none", route: "straight" }), tx(40 + i * 290, 320, 220, "2h", 16, "ink", { ta: "c" }));
        if (i < steps.length - 1) out.push(ln({ x: 260 + i * 290, y: 360 }, { x: 260 + i * 290, y: 420 }, { arrows: "none", route: "straight" }), ln({ x: 260 + i * 290, y: 420 }, { x: 330 + i * 290, y: 420 }, { arrows: "none", route: "straight" }), ln({ x: 330 + i * 290, y: 420 }, { x: 330 + i * 290, y: 360 }, { arrows: "none", route: "straight" }), tx(240 + i * 290, 430, 110, "1d wait", 14, MUTED, { ta: "c" }));
      });
      out.push(tx(40, 480, 1400, "Lead time: add up the waits and cycle times", 18));
      return out;
    },
  },
  {
    id: "scrum",
    name: "Scrum board",
    desc: "Stories with their tasks from to do to done",
    category: "Agile workflows",
    roles: ["Engineering", "Agile coach"],
    build: () => {
      const cols = ["Story", "To do", "In progress", "Review", "Done"];
      const out: Item[] = [fr(0, 0, 1460, 760, "Scrum board")];
      cols.forEach((c, i) => out.push(sh(30 + i * 285, 30, 270, 50, "rect", c, P.dark, { tc: "#ffffff", sw: 0 })));
      for (let r = 0; r < 3; r++) {
        out.push(sh(30, 90 + r * 220, 1410, 210, "rect", "", r % 2 ? P.grey : P.white, { z: 1, op: 0.5, sw: 0 }), st(60, 100 + r * 220, `Story ${r + 1}`, P.blue, 180));
        out.push(st(330, 100 + r * 220, "Task", P.yellow, 120), st(460, 100 + r * 220, "Task", P.yellow, 120));
      }
      return out;
    },
  },
  {
    id: "bugs",
    name: "Bug triage",
    desc: "New, confirmed, in progress, fixed and won't fix",
    category: "Agile workflows",
    roles: ["Engineering"],
    build: () => {
      const cols: [string, string][] = [
        ["New", P.grey],
        ["Confirmed", P.peach],
        ["In progress", P.sky],
        ["Fixed", P.green],
        ["Won't fix", P.rose],
      ];
      const out: Item[] = [];
      cols.forEach(([t, c], i) => out.push(fr(i * 270, 0, 250, 640, t, c, { op: 0.5 })));
      out.push(sh(15, 24, 220, 100, "round", "Bug: what happens\nSeverity: High", P.white, { fs: 14 }), sh(15, 134, 220, 100, "round", "Bug: what happens\nSeverity: Low", P.white, { fs: 14 }));
      return out;
    },
  },
  {
    id: "estimation",
    name: "Estimation (T-shirt sizes)",
    desc: "Drop stories under XS to XL",
    category: "Agile workflows",
    roles: ["Engineering", "Agile coach"],
    build: () => {
      const sizes = ["XS", "S", "M", "L", "XL"];
      const out: Item[] = [fr(0, 0, 1420, 700, "Estimation"), ...pn(30, 30, 1360, 160, "Stories to estimate", "", P.grey), st(50, 70, "Story", P.yellow, 110), st(170, 70, "Story", P.yellow, 110)];
      sizes.forEach((s, i) => out.push(sh(30 + i * 275, 220, 260, 80, "ellipse", s, [P.mint, P.green, P.lemon, P.peach, P.rose][i], { fs: 28 }), sh(30 + i * 275, 310, 260, 360, "rect", "", P.white, { bc: "#ced4da", z: 1 })));
      return out;
    },
  },
  {
    id: "roam",
    name: "ROAM risk board",
    desc: "Resolved, owned, accepted, mitigated",
    category: "Agile workflows",
    also: ["Strategy & planning"],
    roles: ["Agile coach", "Project management"],
    build: () =>
      quad("ROAM risks", [
        ["Resolved", "No longer a concern", P.green],
        ["Owned", "Someone has it", P.sky],
        ["Accepted", "We'll live with it", P.lemon],
        ["Mitigated", "Impact reduced", P.purple],
      ]),
  },

  /* ===== Strategy & planning ===== */
  {
    id: "raci",
    name: "RACI matrix",
    desc: "Responsible, accountable, consulted, informed",
    category: "Strategy & planning",
    roles: ["Project management"],
    build: () => [
      fr(0, 0, 1220, 560, "RACI matrix"),
      tb(40, 40, [["Task / deliverable", "Person A", "Person B", "Person C", "Person D"], ["Define scope", "A", "R", "C", "I"], ["Design", "I", "A", "R", "C"], ["Build", "I", "C", "A", "R"], ["Test", "I", "R", "C", "A"], ["Launch", "A", "I", "R", "C"]], [2.2, 1, 1, 1, 1], P.grey, 170, 52),
      tx(40, 380, 1100, "R  Responsible: does the work      A  Accountable: signs it off\nC  Consulted: gives input      I  Informed: kept up to date", 16, MUTED),
    ],
  },
  {
    id: "raid",
    name: "RAID log",
    desc: "Risks, assumptions, issues and dependencies",
    category: "Strategy & planning",
    roles: ["Project management"],
    build: () => [
      fr(0, 0, 1380, 560, "RAID log"),
      tb(40, 40, [["Type", "Description", "Owner", "Impact", "Status", "Next step"], ["Risk", "", "", "High", "Open", ""], ["Assumption", "", "", "", "To check", ""], ["Issue", "", "", "Medium", "Open", ""], ["Dependency", "", "", "", "Waiting", ""], ["Risk", "", "", "Low", "Closed", ""]], [1, 3, 1, 0.8, 0.8, 1.8], P.rose, 160, 52),
    ],
  },
  {
    id: "moscow",
    name: "MoSCoW prioritization",
    desc: "Must, should, could and won't have",
    category: "Strategy & planning",
    also: ["Agile workflows"],
    roles: ["Product management"],
    build: () =>
      columns(
        "MoSCoW",
        [
          ["Must have", P.rose, "Non-negotiable"],
          ["Should have", P.peach, "Important, not vital"],
          ["Could have", P.lemon, "Nice to have"],
          ["Won't have", P.grey, "Not this time"],
        ],
        2,
        340,
      ),
  },
  {
    id: "rice",
    name: "RICE prioritization",
    desc: "Score ideas by reach, impact, confidence and effort",
    category: "Strategy & planning",
    roles: ["Product management"],
    build: () => [
      fr(0, 0, 1240, 520, "RICE scoring"),
      tb(40, 40, [["Idea", "Reach", "Impact (0.25–3)", "Confidence %", "Effort (weeks)", "Score"], ["Idea 1", "", "", "", "", ""], ["Idea 2", "", "", "", "", ""], ["Idea 3", "", "", "", "", ""], ["Idea 4", "", "", "", "", ""], ["Idea 5", "", "", "", "", ""]], [2.2, 1, 1.2, 1.1, 1.1, 0.8], P.sky),
      tx(40, 340, 1100, "Score = Reach × Impact × Confidence ÷ Effort", 18, MUTED),
    ],
  },
  {
    id: "riskmatrix",
    name: "Risk matrix",
    desc: "5 × 5 grid of likelihood against impact",
    category: "Strategy & planning",
    roles: ["Project management"],
    build: () => {
      const out: Item[] = [fr(0, 0, 900, 860, "Risk matrix")];
      const col = (s: number) => (s >= 15 ? P.red : s >= 8 ? P.peach : s >= 4 ? P.lemon : P.green);
      for (let r = 0; r < 5; r++)
        for (let c = 0; c < 5; c++) {
          const like = 5 - r,
            imp = c + 1;
          out.push(sh(170 + c * 140, 30 + r * 140, 136, 136, "rect", "", col(like * imp), { sw: 0, op: 0.85 }));
        }
      ["Almost certain", "Likely", "Possible", "Unlikely", "Rare"].forEach((t, r) => out.push(tx(20, 80 + r * 140, 140, t, 14, "ink", { ta: "r" })));
      ["Minor", "Moderate", "Major", "Severe", "Critical"].forEach((t, c) => out.push(tx(170 + c * 140, 740, 136, t, 14, "ink", { ta: "c" })));
      out.push(tx(170, 780, 700, "Impact →", 16, MUTED, { ta: "c" }), st(200, 60, "Risk", P.white, 90));
      return out;
    },
  },
  {
    id: "pest",
    name: "PEST analysis",
    desc: "Political, economic, social and technological factors",
    category: "Strategy & planning",
    roles: ["Product management"],
    build: () =>
      quad("PEST analysis", [
        ["Political", "Laws, policy, regulation", P.sky],
        ["Economic", "Growth, prices, spending", P.green],
        ["Social", "Culture, habits, demographics", P.pink],
        ["Technological", "New tools and platforms", P.purple],
      ]),
  },
  {
    id: "fiveforces",
    name: "Porter's five forces",
    desc: "Rivalry, new entrants, substitutes, buyers and suppliers",
    category: "Strategy & planning",
    roles: ["Product management"],
    build: () => {
      const c = sh(440, 300, 300, 170, "round", "Competitive rivalry", P.yellow, { fs: 20 });
      const f = [
        [440, 20, "Threat of new entrants", P.sky],
        [20, 300, "Supplier power", P.mint],
        [860, 300, "Buyer power", P.pink],
        [440, 580, "Threat of substitutes", P.purple],
      ] as const;
      const out: Item[] = [fr(0, 0, 1180, 780, "Porter's five forces"), c];
      f.forEach(([x, y, t, col]) => {
        const s = sh(x, y, 300, 150, "round", t, col, { fs: 18 });
        out.push(s, ln(s, c, { route: "straight" }));
      });
      return out;
    },
  },
  {
    id: "stakeholders",
    name: "Stakeholder map",
    desc: "Power against interest: who to manage, satisfy, inform or monitor",
    category: "Strategy & planning",
    roles: ["Project management", "Product management"],
    build: () => {
      const s = 460;
      const out: Item[] = [fr(0, 0, s * 2 + 160, s * 2 + 130, "Stakeholder map")];
      const cells: [string, string, string][] = [
        ["Keep satisfied", "High power, low interest", P.lemon],
        ["Manage closely", "High power, high interest", P.rose],
        ["Monitor", "Low power, low interest", P.grey],
        ["Keep informed", "Low power, high interest", P.sky],
      ];
      cells.forEach(([t, h, c], i) => out.push(...pn(110 + (i % 2) * (s + 10), 30 + Math.floor(i / 2) * (s + 10), s, s, t, h, c)));
      out.push(tx(10, s - 10, 90, "Power\n↑", 16, MUTED, { ta: "c" }), tx(110, s * 2 + 60, s * 2, "Interest →", 16, MUTED, { ta: "c" }));
      return out;
    },
  },
  {
    id: "funnel",
    name: "Marketing funnel",
    desc: "Awareness to loyalty, with tactics and metrics per stage",
    category: "Strategy & planning",
    build: () => {
      const stages = ["Awareness", "Interest", "Consideration", "Conversion", "Loyalty"];
      const cols = [P.sky, P.blue, P.purple, P.pink, P.peach];
      const out: Item[] = [fr(0, 0, 1300, 640, "Marketing funnel")];
      stages.forEach((t, i) => {
        const w = 640 - i * 100;
        out.push(sh(40 + (640 - w) / 2, 40 + i * 112, w, 104, "trapezoid", t, cols[i], { fv: true, fs: 18 }));
        out.push(st(740 + 0, 40 + i * 112, "", P.lemon, 100), tx(860, 70 + i * 112, 400, "Tactics and metrics", 16, MUTED));
      });
      return out;
    },
  },
  {
    id: "gtm",
    name: "Go-to-market plan",
    desc: "Audience, value, pricing, channels, messaging and launch",
    category: "Strategy & planning",
    roles: ["Product management"],
    build: () => {
      const cells: [string, string, string][] = [
        ["Target customer", "Who exactly?", P.sky],
        ["Value proposition", "Why us?", P.yellow],
        ["Pricing", "Plans and price points", P.green],
        ["Channels", "Where we reach them", P.purple],
        ["Messaging", "What we say", P.pink],
        ["Launch plan", "Dates and owners", P.peach],
        ["Metrics", "How we measure success", P.mint],
        ["Risks", "What could block us", P.rose],
      ];
      const out: Item[] = [fr(0, 0, 1700, 860, "Go-to-market plan")];
      cells.forEach(([t, h, c], i) => out.push(...pn(30 + (i % 4) * 415, 30 + Math.floor(i / 4) * 415, 400, 400, t, h, c)));
      return out;
    },
  },
  {
    id: "charter",
    name: "Project charter",
    desc: "Purpose, objectives, scope, stakeholders, budget and milestones",
    category: "Strategy & planning",
    roles: ["Project management"],
    build: () => {
      const cells: [string, string][] = [
        ["Purpose", P.yellow],
        ["Objectives", P.green],
        ["Scope", P.sky],
        ["Deliverables", P.purple],
        ["Stakeholders", P.pink],
        ["Budget", P.mint],
        ["Milestones", P.peach],
        ["Risks and constraints", P.rose],
      ];
      const out: Item[] = [fr(0, 0, 1300, 1100, "Project charter"), tx(40, 24, 900, "Project name · sponsor · manager", 28)];
      cells.forEach(([t, c], i) => out.push(...pn(40 + (i % 2) * 620, 90 + Math.floor(i / 2) * 250, 600, 235, t, "", c)));
      return out;
    },
  },
  {
    id: "calendar",
    name: "Annual calendar",
    desc: "Twelve months for planning events and campaigns",
    category: "Strategy & planning",
    roles: ["Project management"],
    build: () => {
      const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const out: Item[] = [fr(0, 0, 1700, 1080, `${new Date().getFullYear() + 1} calendar`)];
      months.forEach((m, i) => out.push(fr(30 + (i % 4) * 415, 30 + Math.floor(i / 4) * 345, 400, 330, m, [P.sky, P.mint, P.lemon, P.peach][Math.floor(i / 3)], { op: 0.35 })));
      return out;
    },
  },
  {
    id: "problemtree",
    name: "Problem tree",
    desc: "Core problem, its causes below and effects above",
    category: "Strategy & planning",
    also: ["Diagramming & mapping"],
    build: () => {
      const core = sh(420, 300, 320, 110, "round", "Core problem", P.rose, { fs: 20 });
      const out: Item[] = [fr(0, 0, 1160, 760, "Problem tree"), core, tx(40, 30, 300, "Effects", 20, MUTED), tx(40, 690, 300, "Causes", 20, MUTED)];
      [0, 1, 2].forEach((i) => {
        const e = sh(80 + i * 360, 80, 280, 90, "round", "Effect", P.peach);
        const c = sh(80 + i * 360, 560, 280, 90, "round", "Cause", P.sky);
        out.push(e, c, ln(core, e, { route: "straight" }), ln(c, core, { route: "straight" }));
      });
      return out;
    },
  },
  {
    id: "actionplan",
    name: "Action plan",
    desc: "Goal, steps, owners, deadlines and status",
    category: "Strategy & planning",
    roles: ["Project management"],
    build: () => [
      fr(0, 0, 1320, 540, "Action plan"),
      tx(40, 24, 1000, "Goal: what we're trying to achieve", 24),
      tb(40, 80, [["Step", "Owner", "Deadline", "Resources", "Status"], ...Array.from({ length: 6 }, (_, i) => [`Step ${i + 1}`, "", "", "", "Not started"])], [3, 1, 1, 1.4, 1], P.mint),
    ],
  },
  {
    id: "nnl",
    name: "Now, next, later roadmap",
    desc: "A roadmap by horizon rather than dates",
    category: "Strategy & planning",
    roles: ["Product management"],
    build: () => {
      const cols: [string, string][] = [
        ["Now", P.green],
        ["Next", P.sky],
        ["Later", P.purple],
      ];
      const out: Item[] = [fr(0, 0, 1380, 800, "Now, next, later")];
      cols.forEach(([t, c], i) => out.push(sh(200 + i * 390, 30, 370, 60, "round", t, c, { fs: 22 })));
      ["Theme A", "Theme B", "Theme C"].forEach((t, r) => {
        out.push(tx(30, 160 + r * 220, 160, t, 20));
        cols.forEach(([, c], i) => out.push(sh(200 + i * 390, 110 + r * 220, 370, 200, "rect", "", P.white, { bc: "#ced4da", z: 1 }), sh(215 + i * 390, 125 + r * 220, 200, 70, "round", "Initiative", c, { fs: 14 })));
      });
      return out;
    },
  },

  /* ===== Diagramming & mapping ===== */
  {
    id: "erd",
    name: "Entity relationship diagram",
    desc: "Tables, keys and crow's-foot relationships",
    category: "Diagramming & mapping",
    roles: ["Engineering"],
    build: () => {
      const cust = tb(40, 60, [["Customer", ""], ["id", "PK int"], ["name", "text"], ["email", "text"]], [1, 1], P.sky, 120, 40);
      const ord = tb(440, 60, [["Order", ""], ["id", "PK int"], ["customer_id", "FK int"], ["placed_at", "date"]], [1.2, 1], P.yellow, 120, 40);
      const item = tb(440, 340, [["OrderItem", ""], ["order_id", "FK int"], ["product_id", "FK int"], ["qty", "int"]], [1.2, 1], P.peach, 120, 40);
      const prod = tb(40, 340, [["Product", ""], ["id", "PK int"], ["name", "text"], ["price", "money"]], [1, 1], P.green, 120, 40);
      return [fr(0, 0, 820, 560, "Entity relationship diagram"), cust, ord, item, prod, ln(cust, ord, { arrows: "both", cs: "erd-only-one", ce: "erd-zero-many" }), ln(ord, item, { arrows: "both", cs: "erd-only-one", ce: "erd-one-many" }), ln(prod, item, { arrows: "both", cs: "erd-only-one", ce: "erd-zero-many" })];
    },
  },
  {
    id: "umlclass",
    name: "UML class diagram",
    desc: "Classes with attributes, methods and inheritance",
    category: "Diagramming & mapping",
    roles: ["Engineering"],
    build: () => {
      const cls = (x: number, y: number, name: string, attrs: string[], methods: string[], c: string) => tb(x, y, [[name], ...attrs.map((a) => [a]), ...methods.map((m) => [m])], [1], c, 260, 36);
      const base = cls(300, 40, "Animal", ["- name: String", "- age: int"], ["+ eat(): void", "+ sleep(): void"], P.sky);
      const dog = cls(80, 380, "Dog", ["- breed: String"], ["+ bark(): void"], P.yellow);
      const cat = cls(520, 380, "Cat", ["- indoor: boolean"], ["+ purr(): void"], P.yellow);
      return [fr(0, 0, 860, 600, "UML class diagram"), base, dog, cat, ln(dog, base, { ce: "triangle" }), ln(cat, base, { ce: "triangle" })];
    },
  },
  {
    id: "umlseq",
    name: "UML sequence diagram",
    desc: "Participants, lifelines and messages in order",
    category: "Diagramming & mapping",
    roles: ["Engineering"],
    build: () => {
      const names = ["User", "App", "API", "Database"];
      const out: Item[] = [fr(0, 0, 1160, 760, "Sequence diagram")];
      const xs = names.map((_, i) => 140 + i * 290);
      names.forEach((t, i) => {
        out.push(sh(xs[i] - 90, 30, 180, 60, "rect", t, i ? P.sky : P.yellow, { fs: 18 }));
        out.push(ln({ x: xs[i], y: 90 }, { x: xs[i], y: 720 }, { arrows: "none", route: "straight", dash: true, color: "#868e96" }));
      });
      const msgs: [number, number, string, boolean?][] = [
        [0, 1, "Tap Sign in"],
        [1, 2, "POST /login"],
        [2, 3, "Find user"],
        [3, 2, "User row", true],
        [2, 1, "200 + token", true],
        [1, 0, "Show home", true],
      ];
      msgs.forEach(([a, b, t, back], i) => {
        const y = 150 + i * 90;
        out.push(ln({ x: xs[a], y }, { x: xs[b], y }, { route: "straight", dash: !!back, label: t }));
      });
      return out;
    },
  },
  {
    id: "bpmn",
    name: "BPMN process",
    desc: "Events, tasks and gateways in lanes",
    category: "Diagramming & mapping",
    roles: ["Engineering", "Project management"],
    build: () => {
      const out: Item[] = [fr(0, 0, 1400, 520, "BPMN process")];
      ["Customer", "Company"].forEach((l, i) => out.push(sh(30, 30 + i * 230, 1340, 220, "rect", "", i ? P.grey : P.white, { z: 1, op: 0.5 }), sh(30, 30 + i * 230, 50, 220, "rect", l, P.grey, { rot: 0, fs: 14, z: 2 })));
      const s = sh(120, 110, 60, 60, "ellipse", "", P.green, { sw: 2 });
      const a = sh(230, 95, 180, 90, "round", "Place order", P.white);
      const b = sh(480, 325, 180, 90, "round", "Check stock", P.white);
      const g = sh(730, 330, 80, 80, "diamond", "×", P.lemon, { fs: 22 });
      const c = sh(880, 325, 180, 90, "round", "Ship order", P.white);
      const d = sh(880, 95, 180, 90, "round", "Notify: out of stock", P.white);
      const e = sh(1170, 340, 60, 60, "ellipse", "", P.rose, { sw: 5 });
      const e2 = sh(1170, 110, 60, 60, "ellipse", "", P.rose, { sw: 5 });
      out.push(s, a, b, g, c, d, e, e2, ln(s, a), ln(a, b), ln(b, g), ln(g, c, { label: "In stock" }), ln(g, d, { label: "Out of stock" }), ln(c, e), ln(d, e2));
      out.push(tx(110, 180, 90, "Start", 12, MUTED, { ta: "c" }), tx(1160, 410, 90, "End", 12, MUTED, { ta: "c" }));
      return out;
    },
  },
  {
    id: "sitemap",
    name: "Sitemap",
    desc: "Pages of a website and how they nest",
    category: "Diagramming & mapping",
    also: ["Wireframing & prototyping"],
    roles: ["Design"],
    build: () => {
      const home = sh(560, 30, 200, 70, "rect", "Home", P.yellow, { fs: 18 });
      const out: Item[] = [fr(0, 0, 1340, 520, "Sitemap"), home];
      const secs: [string, string[]][] = [
        ["Products", ["Product A", "Product B"]],
        ["Pricing", []],
        ["Resources", ["Blog", "Guides"]],
        ["About", ["Team", "Careers"]],
        ["Contact", []],
      ];
      secs.forEach(([t, kids], i) => {
        const s = sh(40 + i * 260, 170, 220, 64, "rect", t, P.sky);
        out.push(s, ln(home, s));
        kids.forEach((k, j) => {
          const c = sh(70 + i * 260, 290 + j * 90, 190, 60, "rect", k, P.white, { fs: 14 });
          out.push(c, ln(s, c));
        });
      });
      return out;
    },
  },
  {
    id: "userflow",
    name: "User flow",
    desc: "Entry point, screens, decisions and the goal",
    category: "Diagramming & mapping",
    also: ["Wireframing & prototyping"],
    roles: ["Design", "Product management"],
    build: () => {
      const a = sh(30, 150, 160, 70, "ellipse", "Landing page", P.green);
      const b = sh(250, 140, 180, 90, "rect", "Sign-up form", P.white);
      const c = sh(500, 125, 150, 120, "diamond", "Valid?", P.lemon);
      const d = sh(720, 140, 180, 90, "rect", "Verify email", P.white);
      const e = sh(720, 320, 180, 90, "rect", "Show errors", P.rose);
      const f = sh(970, 150, 160, 70, "ellipse", "Dashboard", P.green);
      return [fr(0, -20, 1160, 470, "User flow"), a, b, c, d, e, f, ln(a, b), ln(b, c), ln(c, d, { label: "Yes" }), ln(c, e, { label: "No" }), ln(e, b, { dash: true }), ln(d, f)];
    },
  },
  {
    id: "venn",
    name: "Venn diagram",
    desc: "Three overlapping circles",
    category: "Diagramming & mapping",
    build: () => [
      fr(0, 0, 860, 800, "Venn diagram"),
      sh(140, 60, 380, 380, "ellipse", "", P.sky, { op: 0.55 }),
      sh(340, 60, 380, 380, "ellipse", "", P.pink, { op: 0.55 }),
      sh(240, 240, 380, 380, "ellipse", "", P.yellow, { op: 0.55 }),
      tx(170, 180, 200, "A", 26, "ink", { ta: "c" }),
      tx(490, 180, 200, "B", 26, "ink", { ta: "c" }),
      tx(330, 500, 200, "C", 26, "ink", { ta: "c" }),
      tx(330, 280, 200, "All three", 16, "ink", { ta: "c" }),
    ],
  },
  {
    id: "pyramid",
    name: "Pyramid diagram",
    desc: "Layers from foundation to top",
    category: "Diagramming & mapping",
    also: ["Presentations & slides"],
    build: () => {
      const out: Item[] = [fr(0, 0, 900, 640, "Pyramid")];
      const cols = [P.purple, P.blue, P.mint, P.green, P.lemon];
      out.push(sh(370, 30, 160, 110, "triangle", "", cols[0]), tx(560, 70, 300, "Top level", 18));
      for (let i = 1; i < 5; i++) {
        out.push(sh(450 - (80 + i * 80), 140 + (i - 1) * 115, 2 * (80 + i * 80), 110, "trapezoid", "", cols[i]), tx(560 + i * 70, 175 + (i - 1) * 115, 260, `Level ${5 - i}`, 18));
      }
      return out;
    },
  },
  {
    id: "bullseye",
    name: "Bull's eye diagram",
    desc: "Prioritise from must-have in the centre outward",
    category: "Diagramming & mapping",
    also: ["Strategy & planning"],
    build: () => [
      fr(0, 0, 900, 900, "Bull's eye"),
      sh(50, 50, 800, 800, "ellipse", "", P.sky, { op: 0.5 }),
      sh(180, 180, 540, 540, "ellipse", "", P.mint, { op: 0.6 }),
      sh(310, 310, 280, 280, "ellipse", "Core", P.yellow, { fs: 22 }),
      tx(350, 110, 200, "Nice to have", 18, "ink", { ta: "c" }),
      tx(350, 230, 200, "Important", 18, "ink", { ta: "c" }),
    ],
  },
  {
    id: "pert",
    name: "PERT diagram",
    desc: "Tasks, durations and the critical path",
    category: "Diagramming & mapping",
    also: ["Strategy & planning"],
    roles: ["Project management"],
    build: () => {
      const node = (x: number, y: number, t: string) => sh(x, y, 90, 90, "ellipse", t, P.white, { fs: 18 });
      const n1 = node(30, 200, "1"),
        n2 = node(300, 60, "2"),
        n3 = node(300, 340, "3"),
        n4 = node(580, 200, "4"),
        n5 = node(850, 200, "5");
      return [fr(0, 0, 1000, 500, "PERT diagram"), n1, n2, n3, n4, n5, ln(n1, n2, { route: "straight", label: "A · 3d", color: "#e03131", sw: 3 }), ln(n1, n3, { route: "straight", label: "B · 2d" }), ln(n2, n4, { route: "straight", label: "C · 4d", color: "#e03131", sw: 3 }), ln(n3, n4, { route: "straight", label: "D · 2d" }), ln(n4, n5, { route: "straight", label: "E · 1d", color: "#e03131", sw: 3 }), tx(30, 440, 700, "Red = critical path", 14, MUTED)];
    },
  },
  {
    id: "supply",
    name: "Supply chain diagram",
    desc: "From supplier to customer",
    category: "Diagramming & mapping",
    build: () => {
      const steps: [string, string][] = [
        ["Supplier", "package"],
        ["Factory", "factory"],
        ["Warehouse", "warehouse"],
        ["Shipping", "truck"],
        ["Store", "store"],
        ["Customer", "user"],
      ];
      const out: Item[] = [fr(0, 0, 1300, 300, "Supply chain")];
      const icons = steps.map(([t, i], k) => ic(60 + k * 220, 90, i, t, "ink", 72));
      out.push(...icons);
      for (let k = 0; k < icons.length - 1; k++) out.push(ln(icons[k], icons[k + 1], { route: "straight" }));
      return out;
    },
  },
  {
    id: "cloudarch",
    name: "Cloud architecture",
    desc: "Users, CDN, firewall, app servers, database and storage",
    category: "Diagramming & mapping",
    roles: ["Engineering"],
    build: () => {
      const users = ic(40, 210, "users", "Users");
      const cdn = ic(220, 210, "globe", "CDN");
      const waf = ic(400, 210, "shield", "Firewall");
      const lb = ic(580, 210, "split", "Load balancer");
      const s1 = ic(800, 110, "server", "App server 1");
      const s2 = ic(800, 310, "server", "App server 2");
      const db = ic(1030, 110, "database", "Database");
      const bl = ic(1030, 310, "hard-drive", "File storage");
      return [
        fr(0, 0, 1200, 480, "Cloud architecture"),
        fr(760, 50, 400, 400, "Private network", P.sky, { op: 0.3 }),
        users, cdn, waf, lb, s1, s2, db, bl,
        ln(users, cdn, { route: "straight" }), ln(cdn, waf, { route: "straight" }), ln(waf, lb, { route: "straight" }),
        ln(lb, s1), ln(lb, s2), ln(s1, db, { route: "straight" }), ln(s2, db), ln(s2, bl, { route: "straight" }),
      ];
    },
  },
  {
    id: "cycle",
    name: "Cycle diagram",
    desc: "Five stages that repeat",
    category: "Diagramming & mapping",
    build: () => {
      const cols = [P.yellow, P.green, P.sky, P.purple, P.pink];
      const nodes = cols.map((c, i) => {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        return sh(Math.round(330 + 260 * Math.cos(a)), Math.round(300 + 260 * Math.sin(a)), 180, 90, "round", `Stage ${i + 1}`, c, { fs: 18 });
      });
      return [fr(0, 0, 860, 720, "Cycle"), ...nodes, ...nodes.map((nd, i) => ln(nd, nodes[(i + 1) % 5], { route: "curve" }))];
    },
  },
  {
    id: "dtree",
    name: "Decision tree",
    desc: "A question, its options and their outcomes",
    category: "Diagramming & mapping",
    also: ["Strategy & planning"],
    build: () => {
      const q = sh(30, 230, 200, 140, "diamond", "Decision?", P.yellow);
      const a = sh(330, 90, 200, 80, "round", "Option A", P.sky);
      const b = sh(330, 430, 200, 80, "round", "Option B", P.sky);
      const out: Item[] = [fr(0, 0, 900, 620, "Decision tree"), q, a, b, ln(q, a, { label: "Yes" }), ln(q, b, { label: "No" })];
      [a, b].forEach((p, i) =>
        [0, 1].forEach((k) => {
          const o = sh(640, 30 + i * 340 + k * 120, 220, 80, "round", `Outcome ${i * 2 + k + 1}`, k ? P.rose : P.green, { fs: 14 });
          out.push(o, ln(p, o));
        }),
      );
      return out;
    },
  },

  /* ===== Presentations & slides ===== */
  {
    id: "slidekit",
    name: "Slide layouts",
    desc: "Title, agenda, section, three columns, big numbers, quote, timeline, thank you",
    category: "Presentations & slides",
    build: () => {
      const out: Item[] = [];
      const at = (i: number) => ({ x: (i % 4) * S, y: Math.floor(i / 4) * 620 });
      let p = at(0);
      out.push(slide(p.x, p.y, "Title"), tx(p.x + 80, p.y + 180, 800, "Presentation title", 56), tx(p.x + 80, p.y + 280, 800, "Subtitle · presenter · date", 24, MUTED));
      p = at(1);
      out.push(slide(p.x, p.y, "Agenda"), tx(p.x + 80, p.y + 60, 800, "Agenda", 44), tx(p.x + 80, p.y + 150, 800, "1   Where we are\n2   What we learned\n3   What's next\n4   Questions", 28));
      p = at(2);
      out.push(slide(p.x, p.y, "Section", P.dark), tx(p.x + 80, p.y + 220, 800, "Section title", 52, "#ffffff"));
      p = at(3);
      out.push(slide(p.x, p.y, "Three columns"), tx(p.x + 60, p.y + 50, 840, "Three things to know", 40));
      [0, 1, 2].forEach((k) => out.push(sh(p.x + 60 + k * 290, p.y + 150, 260, 320, "round", "", [P.sky, P.mint, P.lemon][k], { sw: 0 }), tx(p.x + 80 + k * 290, p.y + 170, 220, `Point ${k + 1}\n\nA short explanation.`, 20)));
      p = at(4);
      out.push(slide(p.x, p.y, "Big numbers"), tx(p.x + 60, p.y + 50, 840, "Results", 40));
      ["42%", "3.1×", "12k"].forEach((v, k) => out.push(tx(p.x + 60 + k * 290, p.y + 200, 260, v, 64, "ink", { ta: "c" }), tx(p.x + 60 + k * 290, p.y + 310, 260, "What this measures", 18, MUTED, { ta: "c" })));
      p = at(5);
      out.push(slide(p.x, p.y, "Quote", P.lemon), tx(p.x + 100, p.y + 150, 760, "“A quote that sums up the point you want people to remember.”", 40), tx(p.x + 100, p.y + 380, 760, "— Name, role", 22, MUTED));
      p = at(6);
      out.push(slide(p.x, p.y, "Timeline"), tx(p.x + 60, p.y + 50, 840, "Timeline", 40), ln({ x: p.x + 80, y: p.y + 300 }, { x: p.x + 880, y: p.y + 300 }, { route: "straight", sw: 3 }));
      ["Q1", "Q2", "Q3", "Q4"].forEach((q, k) => out.push(sh(p.x + 120 + k * 200, p.y + 285, 30, 30, "ellipse", "", P.blue, { sw: 0 }), tx(p.x + 80 + k * 200, p.y + 330, 160, `${q}\nMilestone`, 18, "ink", { ta: "c" })));
      p = at(7);
      out.push(slide(p.x, p.y, "Thank you", P.dark), tx(p.x + 80, p.y + 200, 800, "Thank you", 64, "#ffffff"), tx(p.x + 80, p.y + 310, 800, "Questions?", 28, "#ced4da"));
      return out;
    },
  },
  {
    id: "pitch",
    name: "Pitch deck",
    desc: "Eight slides: problem, solution, market, product, model, traction, team, ask",
    category: "Presentations & slides",
    roles: ["Product management"],
    build: () => {
      const slides: [string, string][] = [
        ["Company name", "One line on what you do"],
        ["The problem", "Who has it and how painful it is"],
        ["Our solution", "How we fix it, simply"],
        ["Market", "How big the opportunity is"],
        ["Product", "Screenshots or a demo"],
        ["Business model", "How we make money"],
        ["Traction and team", "Proof so far and who's building it"],
        ["The ask", "What we need and what it unlocks"],
      ];
      return slides.flatMap(([t, s], i) => {
        const x = (i % 4) * S,
          y = Math.floor(i / 4) * 620;
        return [slide(x, y, `${i + 1}. ${t}`, i === 0 ? P.dark : P.white), tx(x + 70, y + (i === 0 ? 190 : 60), 820, t, i === 0 ? 56 : 44, i === 0 ? "#ffffff" : "ink"), tx(x + 70, y + (i === 0 ? 290 : 140), 820, s, 22, i === 0 ? "#ced4da" : MUTED)];
      });
    },
  },
  {
    id: "projpres",
    name: "Project update presentation",
    desc: "Status, progress, timeline, risks and next steps",
    category: "Presentations & slides",
    roles: ["Project management"],
    build: () => {
      const out: Item[] = [slide(0, 0, "Status"), tx(60, 50, 840, "Project update", 44), sh(60, 150, 200, 60, "round", "On track", P.green, { fs: 20, sw: 0 }), tx(60, 240, 840, "• What we finished\n• What's in progress\n• What we need", 24)];
      out.push(slide(S, 0, "Timeline"), tx(S + 60, 50, 840, "Timeline", 40), tb(S + 60, 140, [["Milestone", "Date", "Status"], ["Kickoff", "", "Done"], ["Design", "", "Done"], ["Build", "", "In progress"], ["Launch", "", "Planned"]], [2, 1, 1], P.grey, 270));
      out.push(slide(S * 2, 0, "Risks and next steps"), tx(S * 2 + 60, 50, 840, "Risks and next steps", 40), ...pn(S * 2 + 60, 140, 400, 340, "Risks", "", P.rose), ...pn(S * 2 + 500, 140, 400, 340, "Next steps", "", P.mint));
      return out;
    },
  },

  /* ===== Wireframing & prototyping ===== */
  {
    id: "mobilewire",
    name: "Mobile app wireframe",
    desc: "Three linked phone screens you can click through in present mode",
    category: "Wireframing & prototyping",
    roles: ["Design", "Product management"],
    build: () => {
      const out: Item[] = [];
      const W = 360,
        H = 740;
      const screens = ["Home", "Details", "Checkout"].map((t, i) => fr(i * 480, 0, W, H, t, P.white));
      out.push(...screens);
      screens.forEach((s, i) => {
        const x = s.x,
          y = s.y;
        out.push(sh(x + 20, y + 20, W - 40, 44, "rect", i ? "‹  " + s.text : s.text!, P.grey, { sw: 0, ta: "l", fs: 16 }));
        if (i === 0) {
          out.push(sh(x + 20, y + 84, W - 40, 180, "rect", "", P.grey, { sw: 0 }), ic(x + W / 2 - 24, y + 150, "image", "", "#adb5bd", 48));
          [0, 1, 2].forEach((k) => {
            const row = sh(x + 20, y + 284 + k * 96, W - 40, 80, "round", `List item ${k + 1}`, P.white, { fs: 15, ta: "l", bc: "#ced4da" });
            if (k === 0) row.link = `#${screens[1].id}`;
            out.push(row);
          });
        } else if (i === 1) {
          out.push(sh(x + 20, y + 84, W - 40, 260, "rect", "", P.grey, { sw: 0 }), ic(x + W / 2 - 24, y + 190, "image", "", "#adb5bd", 48), tx(x + 20, y + 360, W - 40, "Product name", 22), tx(x + 20, y + 400, W - 40, "Short description of the item and why it's great.", 15, MUTED));
          const btn = sh(x + 20, y + H - 110, W - 40, 56, "round", "Add to cart", P.dark, { tc: "#ffffff", sw: 0 });
          btn.link = `#${screens[2].id}`;
          out.push(btn);
        } else {
          ["Name", "Address", "Card number"].forEach((f, k) => out.push(tx(x + 20, y + 90 + k * 90, W - 40, f, 14, MUTED), sh(x + 20, y + 116 + k * 90, W - 40, 44, "round", "", P.white, { bc: "#adb5bd" })));
          const btn = sh(x + 20, y + H - 110, W - 40, 56, "round", "Pay now", P.dark, { tc: "#ffffff", sw: 0 });
          btn.link = `#${screens[0].id}`;
          out.push(btn);
        }
        out.push(sh(x, y + H - 40, W, 40, "rect", "⌂      ⌕      ♡      ☺", P.grey, { sw: 0, fs: 16 }));
      });
      out.push(ln(screens[0], screens[1], { route: "straight", dash: true }), ln(screens[1], screens[2], { route: "straight", dash: true }));
      return out;
    },
  },
  {
    id: "webwire",
    name: "Website wireframe",
    desc: "Navigation, hero, features and footer",
    category: "Wireframing & prototyping",
    roles: ["Design"],
    build: () => {
      const W = 1280;
      return [
        fr(0, 0, W, 1000, "Home page", P.white),
        sh(0, 0, W, 72, "rect", "", P.grey, { sw: 0 }),
        sh(32, 16, 120, 40, "round", "Logo", P.white, { sw: 0 }),
        tx(760, 22, 360, "Product     Pricing     About", 18),
        sh(1120, 14, 130, 44, "round", "Sign up", P.dark, { tc: "#ffffff", sw: 0 }),
        tx(80, 170, 560, "A clear headline that says what you do", 44),
        tx(80, 320, 520, "One or two sentences that explain the value.", 20, MUTED),
        sh(80, 400, 180, 56, "round", "Get started", P.dark, { tc: "#ffffff", sw: 0 }),
        sh(680, 130, 520, 360, "rect", "", P.grey, { sw: 0 }),
        ic(916, 286, "image", "", "#adb5bd", 48),
        ...[0, 1, 2].flatMap((k) => [sh(80 + k * 390, 560, 350, 250, "round", "", P.white, { bc: "#ced4da" }), ic(110 + k * 390, 590, "box", "", "#868e96", 40), tx(110 + k * 390, 650, 290, `Feature ${k + 1}`, 22), tx(110 + k * 390, 695, 290, "A short line about it.", 16, MUTED)]),
        sh(0, 880, W, 120, "rect", "Footer · links · contact", P.grey, { sw: 0 }),
      ];
    },
  },
  {
    id: "dashwire",
    name: "Dashboard wireframe",
    desc: "Sidebar, KPI tiles, a chart and a table",
    category: "Wireframing & prototyping",
    roles: ["Design", "Engineering"],
    build: () => {
      const chart: Item = { id: id(), type: "path", z: 12, x: 330, y: 300, w: 560, h: 200, color: "#4c6ef5", sw: 3, pts: [[0, 180], [80, 140], [160, 150], [240, 90], [320, 110], [400, 50], [480, 70], [560, 10]], w0: 560, h0: 200 };
      return [
        fr(0, 0, 1280, 820, "Dashboard", P.white),
        sh(0, 0, 240, 820, "rect", "", P.grey, { sw: 0 }),
        tx(24, 24, 200, "App name", 20),
        tx(24, 90, 200, "Overview\nReports\nCustomers\nSettings", 18, MUTED),
        ...[0, 1, 2, 3].flatMap((k) => [sh(280 + k * 245, 30, 225, 120, "round", "", P.white, { bc: "#ced4da" }), tx(300 + k * 245, 45, 190, "Metric", 14, MUTED), tx(300 + k * 245, 75, 190, "1,234", 32)]),
        sh(280, 180, 640, 360, "round", "", P.white, { bc: "#ced4da" }),
        tx(300, 195, 300, "Trend", 18),
        chart,
        sh(950, 180, 300, 360, "round", "", P.white, { bc: "#ced4da" }),
        sh(1010, 260, 180, 180, "ellipse", "", P.sky, { sw: 0 }),
        sh(1060, 310, 80, 80, "ellipse", "", P.white, { sw: 0 }),
        tb(280, 570, [["Name", "Status", "Amount", "Date"], ["", "", "", ""], ["", "", "", ""], ["", "", "", ""], ["", "", "", ""]], [2, 1, 1, 1], P.grey, 194, 44),
      ];
    },
  },
  {
    id: "wirekit",
    name: "Low-fidelity wireframe kit",
    desc: "Buttons, inputs, toggles, cards, tabs and placeholders to copy",
    category: "Wireframing & prototyping",
    roles: ["Design"],
    build: () => [
      fr(0, 0, 1100, 640, "Wireframe kit"),
      tx(40, 30, 300, "Buttons", 16, MUTED),
      sh(40, 60, 160, 48, "round", "Primary", P.dark, { tc: "#ffffff", sw: 0 }),
      sh(220, 60, 160, 48, "round", "Secondary", P.white, { bc: "#495057" }),
      tx(40, 140, 300, "Inputs", 16, MUTED),
      sh(40, 170, 340, 44, "round", "Placeholder text", P.white, { bc: "#adb5bd", tc: "#adb5bd", ta: "l" }),
      sh(40, 230, 340, 100, "round", "Text area", P.white, { bc: "#adb5bd", tc: "#adb5bd", ta: "l", va: "t" }),
      tx(40, 360, 300, "Controls", 16, MUTED),
      sh(40, 395, 28, 28, "rect", "✓", P.white, { fs: 16, bc: "#495057" }),
      tx(80, 395, 120, "Checkbox", 16),
      sh(210, 395, 28, 28, "ellipse", "", P.white, { bc: "#495057" }),
      tx(250, 395, 120, "Radio", 16),
      sh(40, 445, 60, 32, "round", "", P.dark, { sw: 0 }),
      sh(72, 449, 24, 24, "ellipse", "", P.white, { sw: 0 }),
      tx(115, 448, 120, "Toggle", 16),
      tx(460, 30, 300, "Card", 16, MUTED),
      sh(460, 60, 280, 300, "round", "", P.white, { bc: "#ced4da" }),
      sh(475, 75, 250, 140, "rect", "", P.grey, { sw: 0 }),
      ic(576, 121, "image", "", "#adb5bd", 48),
      tx(475, 230, 250, "Card title", 20),
      tx(475, 265, 250, "Supporting text", 15, MUTED),
      tx(460, 400, 300, "Tabs", 16, MUTED),
      sh(460, 430, 120, 44, "rect", "Tab one", P.white, { bc: "#495057" }),
      sh(580, 430, 120, 44, "rect", "Tab two", P.grey, { sw: 0 }),
      sh(700, 430, 120, 44, "rect", "Tab three", P.grey, { sw: 0 }),
      tx(800, 30, 260, "Avatar · icons", 16, MUTED),
      sh(800, 60, 64, 64, "ellipse", "", P.grey, { sw: 0 }),
      ic(816, 76, "user", "", "#868e96", 32),
      ic(890, 76, "search", "", "#495057", 32),
      ic(940, 76, "menu", "", "#495057", 32),
      ic(990, 76, "bell", "", "#495057", 32),
      tx(800, 160, 260, "Navigation bar", 16, MUTED),
      sh(800, 190, 260, 50, "rect", "☰   Title        ⌕", P.grey, { sw: 0, fs: 15 }),
    ],
  },
];

/** Blueprints: a space of several boards for a common kind of work, each started from a template. */
export type Blueprint = { id: string; name: string; desc: string; boards: { name: string; templates: string[] }[] };
export const BLUEPRINTS: Blueprint[] = [
  {
    id: "bp-project",
    name: "Project workspace",
    desc: "Kickoff, plan, task board and retrospective boards in one space",
    boards: [
      { name: "Kickoff", templates: ["kickoff"] },
      { name: "Plan", templates: ["charter", "raci"] },
      { name: "Tasks", templates: ["kanban"] },
      { name: "Retrospective", templates: ["sailboat"] },
    ],
  },
  {
    id: "bp-roadmap",
    name: "Roadmap planning",
    desc: "Prioritise ideas, then lay out a roadmap and OKRs",
    boards: [
      { name: "Idea intake", templates: ["rice", "moscow"] },
      { name: "Roadmap", templates: ["nnl", "roadmap"] },
      { name: "OKRs", templates: ["okr"] },
    ],
  },
  {
    id: "bp-research",
    name: "UX research project",
    desc: "Plan interviews, capture notes, synthesise insights",
    boards: [
      { name: "Research plan", templates: ["interview"] },
      { name: "Personas and journeys", templates: ["persona", "journey"] },
      { name: "Synthesis", templates: ["affinity", "synthesis"] },
    ],
  },
  {
    id: "bp-scrum",
    name: "Scrum team space",
    desc: "Backlog, sprint board, standups and retros",
    boards: [
      { name: "Sprint planning", templates: ["sprint", "estimation"] },
      { name: "Sprint board", templates: ["scrum"] },
      { name: "Standup", templates: ["standup"] },
      { name: "Retro", templates: ["4ls"] },
    ],
  },
  {
    id: "bp-product",
    name: "Product discovery",
    desc: "Jobs to be done, value proposition, ideas and wireframes",
    boards: [
      { name: "Discovery", templates: ["jtbd", "problem"] },
      { name: "Value proposition", templates: ["vpc"] },
      { name: "Ideation", templates: ["crazy8", "hnw"] },
      { name: "Wireframes", templates: ["mobilewire", "userflow"] },
    ],
  },
  {
    id: "bp-launch",
    name: "Go-to-market launch",
    desc: "Strategy, funnel, calendar and launch deck",
    boards: [
      { name: "Strategy", templates: ["gtm", "swot"] },
      { name: "Funnel", templates: ["funnel"] },
      { name: "Calendar", templates: ["calendar"] },
      { name: "Launch deck", templates: ["pitch"] },
    ],
  },
];
