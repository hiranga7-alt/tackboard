/**
 * Ready-made "formats" for the Formats & flows menu: tables, kanbans, timelines, matrices, docs, slides.
 * Each returns items with relative coordinates; the engine places them beside existing content.
 */
import { TEMPLATES } from "./templates";
import type { Item } from "./types";

let n = 0;
const id = () => `f${++n}`;
const P = { yellow: "#ffe066", orange: "#ffb366", pink: "#ff9ec4", purple: "#c9b6ff", blue: "#9fd3ff", green: "#a8e6a1", mint: "#b8f2e6", grey: "#e9ecef", sky: "#cfe3ff", lemon: "#fff6b3", red: "#ff6b6b" };

const table = (rows: string[][], cw?: number[], color = "#e9ecef", rowH = 44): Item => {
  const C = rows[0].length;
  const widths = cw ?? Array(C).fill(1);
  const unit = 170;
  return { id: id(), type: "table", z: 10, x: 0, y: 0, w: widths.reduce((a, b) => a + b, 0) * unit, h: rows.length * rowH, rows, cw: widths, color, fs: 14 };
};
const card = (x: number, y: number, text: string, color = "#ffffff", w = 220, h = 90): Item => ({ id: id(), type: "shape", shape: "round", z: 10, x, y, w, h, text, color, fs: 14 });
const frame = (x: number, y: number, w: number, h: number, text: string, color = "#ffffff", op?: number): Item => ({ id: id(), type: "frame", z: 0, x, y, w, h, text, color, ...(op ? { op } : {}) });
const text = (x: number, y: number, w: number, t: string, fs = 18, color = "ink"): Item => ({ id: id(), type: "text", z: 10, x, y, w, h: Math.ceil(fs * 1.4) * t.split("\n").length + 6, text: t, color, fs });
const bar = (x: number, y: number, w: number, label: string, color: string): Item => ({ id: id(), type: "shape", shape: "round", z: 10, x, y, w, h: 34, text: label, color, fs: 13 });

function kanban(cols: [string, string][], cards: [number, string, string?][]): Item[] {
  const out: Item[] = [];
  cols.forEach(([t, c], i) => out.push(frame(i * 270, 0, 250, 640, t, c, 0.5)));
  const counts = cols.map(() => 0);
  for (const [ci, t, color] of cards) out.push(card(ci * 270 + 15, 24 + counts[ci]++ * 104, t, color ?? "#ffffff"));
  return out;
}

const tpl = (tid: string) => () => TEMPLATES.find((t) => t.id === tid)!.build();

export type Format = { id: string; name: string; build: () => Item[] };
export type FormatGroup = { id: string; name: string; icon: string; items?: Format[]; build?: () => Item[]; action?: "present" | "ai" | "mind" | "engage" | "talktrack" | "embed" | "code" };

export const FORMATS: FormatGroup[] = [
  {
    id: "table",
    name: "Table",
    icon: "table",
    items: [
      { id: "simple-table", name: "Simple table", build: () => [table([["Column 1", "Column 2", "Column 3", "Column 4"], ["", "", "", ""], ["", "", "", ""], ["", "", "", ""]])] },
      {
        id: "project-tracker",
        name: "Project tracker",
        build: () => [
          table(
            [
              ["Task", "Owner", "Status", "Due", "Notes"],
              ["Kick-off meeting", "", "Done", "", ""],
              ["Requirements", "", "In progress", "", ""],
              ["Design", "", "Not started", "", ""],
              ["Build", "", "Not started", "", ""],
              ["Launch", "", "Not started", "", ""],
            ],
            [2, 1, 1, 1, 2],
            "#cfe3ff",
          ),
        ],
      },
      {
        id: "backlog",
        name: "Product backlog",
        build: () => [
          table(
            [
              ["User story", "Priority", "Estimate", "Status"],
              ["As a user, I can sign up with email", "High", "3", "Ready"],
              ["As a user, I can reset my password", "Medium", "2", "Ready"],
              ["As an admin, I can export reports", "Low", "5", "Idea"],
              ["", "", "", ""],
            ],
            [3, 1, 1, 1],
            "#b8f2e6",
          ),
        ],
      },
      {
        id: "dependencies",
        name: "Dependency tracker",
        build: () => [
          table(
            [
              ["Team", "Needs", "From team", "By when", "Status"],
              ["", "", "", "", "Open"],
              ["", "", "", "", "Open"],
              ["", "", "", "", "Open"],
            ],
            [1, 2, 1, 1, 1],
            "#fff6b3",
          ),
        ],
      },
    ],
  },
  {
    id: "timeline",
    name: "Timeline",
    icon: "route-elbow",
    items: [
      { id: "simple-timeline", name: "Simple timeline", build: tpl("timeline") },
      { id: "roadmap", name: "Roadmap", build: tpl("roadmap") },
      {
        id: "gantt",
        name: "Gantt chart",
        build: () => {
          const weeks = 8,
            W = 110;
          const out: Item[] = [frame(0, 0, 220 + weeks * W + 20, 380, "Project schedule")];
          for (let i = 0; i < weeks; i++) out.push(text(230 + i * W, 20, W, `Week ${i + 1}`, 14, "#6b6b70"));
          const tasks: [string, number, number, string][] = [
            ["Research", 0, 2, P.blue],
            ["Design", 1, 3, P.purple],
            ["Build", 3, 4, P.green],
            ["Testing", 5, 2, P.orange],
            ["Launch", 7, 1, P.pink],
          ];
          tasks.forEach(([t, s, d, c], j) => {
            out.push(text(20, 70 + j * 56, 190, t, 16));
            out.push(bar(230 + s * W, 66 + j * 56, d * W - 10, "", c));
          });
          return out;
        },
      },
    ],
  },
  {
    id: "kanban",
    name: "Kanban",
    icon: "kanban",
    items: [
      { id: "simple-kanban", name: "Simple kanban", build: () => kanban([["To do", P.grey], ["Doing", P.sky], ["Done", P.mint]], [[0, "New card"]]) },
      {
        id: "task-board",
        name: "Task board",
        build: () =>
          kanban(
            [["Backlog", P.grey], ["To do", P.lemon], ["In progress", P.sky], ["Review", P.purple], ["Done", P.mint]],
            [[0, "Write brief"], [1, "Set up repo"], [1, "Draft homepage copy"], [2, "Design system"], [3, "Logo options"], [4, "Kick-off"]],
          ),
      },
      {
        id: "bug-tracker",
        name: "Bug tracker",
        build: () =>
          kanban(
            [["Reported", P.pink], ["Triaged", P.lemon], ["Fixing", P.sky], ["Verifying", P.purple], ["Closed", P.mint]],
            [[0, "Login fails on Safari · P1", "#ffc9c9"], [0, "Typo on pricing page · P3"], [1, "Slow search results · P2"], [2, "Crash when uploading HEIC · P1", "#ffc9c9"], [4, "Broken link in footer"]],
          ),
      },
      {
        id: "content-pipeline",
        name: "Content pipeline",
        build: () =>
          kanban(
            [["Ideas", P.lemon], ["Writing", P.sky], ["Editing", P.purple], ["Scheduled", P.orange], ["Published", P.mint]],
            [[0, "How we cut costs 20%"], [0, "Customer story: Acme"], [1, "Year in review"], [2, "Release notes 4.2"], [3, "Webinar invite"]],
          ),
      },
    ],
  },
  {
    id: "matrix",
    name: "Matrix",
    icon: "s-rect",
    items: [
      {
        id: "matrix-2x2",
        name: "2×2 matrix",
        build: () => [
          text(-40, 360, 140, "Axis Y ↑", 16, "#6b6b70"),
          text(380, 760, 200, "Axis X →", 16, "#6b6b70"),
          frame(110, 0, 380, 360, "", "#cfe3ff", 0.5),
          frame(510, 0, 380, 360, "", "#b8f2e6", 0.5),
          frame(110, 380, 380, 360, "", "#fff6b3", 0.5),
          frame(510, 380, 380, 360, "", "#ffc9c9", 0.5),
        ],
      },
      { id: "eisenhower", name: "Eisenhower matrix", build: tpl("eisenhower") },
      { id: "impact", name: "Impact / effort", build: tpl("impact") },
      { id: "swot", name: "SWOT", build: tpl("swot") },
    ],
  },
  { id: "journey", name: "Journey map", icon: "route-curve", build: tpl("journey") },
  {
    id: "doc",
    name: "Doc",
    icon: "text",
    build: () => [
      frame(0, 0, 760, 980, "Doc"),
      text(60, 60, 640, "Title", 40),
      text(60, 130, 640, "Write a short summary of what this document is about and who it's for.", 18, "#6b6b70"),
      text(60, 220, 640, "Background", 26),
      text(60, 270, 640, "Explain the context and the problem.", 17),
      text(60, 360, 640, "Proposal", 26),
      text(60, 410, 640, "What you suggest, and why.", 17),
      text(60, 500, 640, "Next steps", 26),
      text(60, 550, 640, "• Owner · task · date\n• Owner · task · date", 17),
    ],
  },
  {
    id: "slides",
    name: "Slides",
    icon: "presentation",
    items: [
      { id: "slide", name: "Add a 16:9 slide", build: () => [frame(0, 0, 960, 540, "Slide"), text(60, 60, 840, "Slide title", 40), text(60, 150, 840, "Click to add text", 22, "#6b6b70")] },
      { id: "deck", name: "3-slide deck", build: () => [0, 1, 2].flatMap((i) => [frame(i * 1040, 0, 960, 540, `Slide ${i + 1}`), text(i * 1040 + 60, 60, 840, ["Title", "The problem", "What we'll do"][i], 40)]) },
    ],
    action: "present",
  },
  {
    id: "prototype",
    name: "Prototype",
    icon: "s-round",
    build: () => {
      // three phone screens with buttons linked to the next screen; present (Shift+P) and click to try it
      const names = ["Welcome", "Sign up", "Done"];
      const frames = names.map((t, i) => frame(i * 470, 0, 390, 760, t));
      const out: Item[] = [...frames];
      names.forEach((t, i) => {
        const x = i * 470;
        out.push(text(x + 30, 60, 330, t, 32));
        out.push(text(x + 30, 120, 330, ["Plan your week in minutes.", "Create your account to continue.", "You're all set!"][i], 17, "#6b6b70"));
        if (i === 1) out.push(card(x + 30, 200, "Email", "#f4f4f0", 330, 54), card(x + 30, 270, "Password", "#f4f4f0", 330, 54));
        const btn: Item = { ...card(x + 30, 640, i < 2 ? "Continue" : "Start again", "#2f5bff", 330, 60), tc: "#ffffff" };
        btn.link = `#${frames[(i + 1) % 3].id}`;
        out.push(btn);
      });
      return out;
    },
  },
  { id: "diagram", name: "Diagram with AI", icon: "sparkle", action: "ai" },
  { id: "mindmap", name: "Mind map", icon: "mind", action: "mind" },
  { id: "code", name: "Diagram from code (Mermaid, PlantUML)", icon: "route-elbow", action: "code" },
  { id: "engage", name: "Engage activities", icon: "clock", action: "engage" },
  { id: "talktrack", name: "Talktrack", icon: "talktrack", action: "talktrack" },
  { id: "embed", name: "Embed a link or video", icon: "embed", action: "embed" },
];
