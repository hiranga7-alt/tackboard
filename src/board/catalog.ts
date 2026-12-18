/**
 * Everything the template gallery and the home page offer: templates by use case and role,
 * format templates, blueprints, and helpers to build them.
 */
import { FORMATS } from "./formats";
import { loadIcons } from "./ShapesPanel";
import { TEMPLATES as FIRST } from "./templates";
import { BLUEPRINTS, TEMPLATES2, type Blueprint, type Category, type Role, type Template } from "./templates2";
import type { Item } from "./types";

export type { Blueprint, Category, Role, Template };
export { BLUEPRINTS };

const OVERRIDES: Record<string, Partial<Template>> = {
  retro: { category: "Agile workflows", also: ["Meetings & workshops"], roles: ["Agile coach", "Engineering"] },
  starfish: { category: "Agile workflows", also: ["Meetings & workshops"], roles: ["Agile coach"] },
  brainstorm: { category: "Ideation & brainstorming", also: ["Meetings & workshops"] },
  proscons: { category: "Ideation & brainstorming", also: ["Strategy & planning"] },
  "5whys": { category: "Research & design", also: ["Ideation & brainstorming"], roles: ["Engineering"] },
  fishbone: { category: "Diagramming & mapping", also: ["Research & design"], roles: ["Engineering"] },
  kanban: { category: "Agile workflows", roles: ["Engineering", "Project management", "Agile coach"] },
  week: { roles: ["Project management"] },
  roadmap: { roles: ["Product management", "Project management"] },
  timeline: { roles: ["Project management"], also: ["Presentations & slides"] },
  eisenhower: { also: ["Meetings & workshops"] },
  sprint: { category: "Agile workflows", roles: ["Engineering", "Agile coach"] },
  meeting: { roles: ["Project management"] },
  okr: { roles: ["Product management"] },
  swot: { roles: ["Product management"] },
  lean: { roles: ["Product management"] },
  bmc: { roles: ["Product management"] },
  impact: { also: ["Agile workflows"], roles: ["Product management"] },
  journey: { roles: ["Design", "Product management"], also: ["Diagramming & mapping"] },
  empathy: { roles: ["Design"] },
  persona: { roles: ["Design", "Product management"] },
  storymap: { also: ["Agile workflows"], roles: ["Product management"] },
  flow: { roles: ["Engineering", "Design"] },
  swimlane: { roles: ["Project management"] },
  mind: { also: ["Ideation & brainstorming"] },
  network: { roles: ["Engineering"] },
};

export const TEMPLATES: Template[] = [...FIRST.map((t) => ({ ...t, ...OVERRIDES[t.id] })), ...TEMPLATES2];

export const CATEGORIES: Category[] = [
  "Meetings & workshops",
  "Ideation & brainstorming",
  "Research & design",
  "Agile workflows",
  "Strategy & planning",
  "Diagramming & mapping",
  "Presentations & slides",
  "Wireframing & prototyping",
];
export const ROLES: Role[] = ["Engineering", "Product management", "Project management", "Design", "Agile coach"];

/** The order used for "Recommended": popular templates first, the rest as listed. */
const POPULAR = ["flow", "kanban", "brainstorm", "mind", "retro", "roadmap", "mobilewire", "standup", "swot", "journey", "affinity", "crazy8", "pi", "erd", "slidekit", "okr", "persona", "raci"];
export const rank = (t: Template) => {
  const i = POPULAR.indexOf(t.id);
  return i < 0 ? POPULAR.length + TEMPLATES.indexOf(t) : i;
};
export const inCategory = (t: Template, c: Category) => t.category === c || !!t.also?.includes(c);

/** Quick picks for the home page, by role. */
export const START: Record<Role | "All roles", string[]> = {
  "All roles": ["flow", "kanban", "brainstorm", "roadmap", "mind"],
  Engineering: ["flow", "erd", "cloudarch", "umlseq", "sprint"],
  "Product management": ["roadmap", "rice", "jtbd", "vpc", "nnl"],
  "Project management": ["kickoff", "charter", "raci", "raid", "timeline"],
  Design: ["mobilewire", "persona", "journey", "crazy8", "moodboard"],
  "Agile coach": ["retro", "standup", "pi", "4ls", "sailboat"],
};

/* ---------- format templates ---------- */
export const FORMAT_TABS = ["Prototypes", "Diagrams", "Tables", "Timelines", "Kanban", "Matrices", "Documents", "Slides"] as const;
export type FormatTab = (typeof FORMAT_TABS)[number];
const TAB: Record<string, FormatTab> = { prototype: "Prototypes", journey: "Diagrams", table: "Tables", timeline: "Timelines", kanban: "Kanban", matrix: "Matrices", doc: "Documents", slides: "Slides" };
export type FormatTemplate = { id: string; name: string; tab: FormatTab; build: () => Item[] };
export const FORMAT_TEMPLATES: FormatTemplate[] = FORMATS.flatMap((g) => {
  const tab = TAB[g.id];
  if (!tab) return [];
  if (g.items) return g.items.map((f) => ({ id: `fmt-${f.id}`, name: f.name, tab, build: f.build }));
  return g.build ? [{ id: `fmt-${g.id}`, name: g.name, tab, build: g.build }] : [];
}).concat(
  (["flow", "swimlane", "erd", "umlseq", "sitemap"] as const).map((tid) => {
    const t = TEMPLATES.find((x) => x.id === tid)!;
    return { id: `fmt-d-${tid}`, name: t.name, tab: "Diagrams" as FormatTab, build: t.build };
  }),
);

export const findTemplate = (tid: string) => TEMPLATES.find((t) => t.id === tid);

/** Fills in the drawings of icon items (templates only name their icons). */
export async function fillIcons(items: Item[]): Promise<Item[]> {
  if (!items.some((i) => i.type === "icon" && !i.d)) return items;
  const lib = await loadIcons();
  return items.map((i) => (i.type === "icon" && !i.d && i.icon && lib.names[i.icon] !== undefined ? { ...i, d: lib.paths[lib.names[i.icon]] } : i));
}

/** Lays several templates side by side as one set of items (used by blueprints and multi-template boards). */
export function buildMany(ids: string[]): Item[] {
  const out: Item[] = [];
  let x = 0;
  for (const tid of ids) {
    const t = findTemplate(tid);
    if (!t) continue;
    const items = t.build();
    const xs = items.filter((i) => i.type !== "line");
    const minX = Math.min(...xs.map((i) => i.x)),
      maxX = Math.max(...xs.map((i) => i.x + i.w)),
      minY = Math.min(...xs.map((i) => i.y));
    const dx = x - minX,
      dy = -minY;
    for (const i of items) {
      if (i.type === "line") {
        if (i.from && !("id" in i.from)) i.from = { x: i.from.x + dx, y: i.from.y + dy };
        if (i.to && !("id" in i.to)) i.to = { x: i.to.x + dx, y: i.to.y + dy };
      } else {
        i.x += dx;
        i.y += dy;
      }
    }
    out.push(...items);
    x += maxX - minX + 200;
  }
  return out;
}

/** Board-making helpers for blueprints: names and starting items for each board. */
export async function blueprintBoards(bp: Blueprint) {
  return Promise.all(bp.boards.map(async (b) => ({ name: b.name, items: await fillIcons(buildMany(b.templates)) })));
}

/* ---------- user's own ("team") templates ---------- */
export type SavedTemplate = { id: string; name: string; items: Item[]; createdAt?: string };
export type TemplateStore = {
  list(): Promise<SavedTemplate[]>;
  save(name: string, items: Item[]): Promise<void>;
  remove(id: string): Promise<void>;
};

/* ---------- preferences ---------- */
const SHOW_KEY = "tackboard.showTemplatesOnNew";
export const showOnNew = () => {
  try {
    return localStorage.getItem(SHOW_KEY) !== "0";
  } catch {
    return true;
  }
};
export const setShowOnNew = (on: boolean) => {
  try {
    localStorage.setItem(SHOW_KEY, on ? "1" : "0");
  } catch {}
};
/** Marks a board as just created so it can open the gallery (once) when it loads empty. */
export const markNew = (boardId: string) => {
  try {
    sessionStorage.setItem(`tackboard.new.${boardId}`, "1");
  } catch {}
};
export const takeNew = (boardId: string) => {
  try {
    const k = `tackboard.new.${boardId}`;
    const v = sessionStorage.getItem(k);
    sessionStorage.removeItem(k);
    return v === "1";
  } catch {
    return false;
  }
};
/** A prompt typed on the home page, handed to the new board's AI assistant. */
export const setPendingPrompt = (boardId: string, prompt: string) => {
  try {
    sessionStorage.setItem(`tackboard.ai.${boardId}`, prompt);
  } catch {}
};
export const takePendingPrompt = (boardId: string) => {
  try {
    const k = `tackboard.ai.${boardId}`;
    const v = sessionStorage.getItem(k);
    sessionStorage.removeItem(k);
    return v;
  } catch {
    return null;
  }
};
/** When each board was last opened on this device (for "Jump back in"). */
export const touchOpened = (boardId: string) => {
  try {
    const m = JSON.parse(localStorage.getItem("tackboard.opened") || "{}");
    m[boardId] = Date.now();
    localStorage.setItem("tackboard.opened", JSON.stringify(m));
  } catch {}
};
export const openedAt = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem("tackboard.opened") || "{}");
  } catch {
    return {};
  }
};
