export type ItemType = "sticky" | "rect" | "ellipse" | "shape" | "text" | "frame" | "path" | "line" | "image" | "comment" | "mind" | "icon" | "table" | "video";
/** A connector end: attached to an item (optionally at a relative point 0–1 on it) or a free point. */
export type End = { id: string; px?: number; py?: number } | { x: number; y: number };
/** Line-end styles (from Miro's stroke caps). */
export type Cap = "none" | "arrow" | "triangle" | "stealth" | "diamond" | "diamond-open" | "circle" | "circle-open" | "bar" | "erd-one" | "erd-many" | "erd-only-one" | "erd-zero-one" | "erd-one-many" | "erd-zero-many";
/** A run of formatted text. */
export type Run = { t: string; b?: 1; i?: 1; u?: 1; s?: 1; c?: string; a?: string };
/** A paragraph of runs, optionally a list item. */
export type Para = { r: Run[]; li?: "ul" | "ol"; n?: number };

export type ShapeKind =
  | "rect"
  | "round"
  | "ellipse"
  | "triangle"
  | "diamond"
  | "pentagon"
  | "hexagon"
  | "star"
  | "parallelogram"
  | "trapezoid"
  | "cylinder"
  | "bubble"
  | "arrow"
  | "cross"
  | "octagon"
  | "cloud"
  | "document"
  | "chevron";
export type Route = "straight" | "elbow" | "curve";
export type Arrows = "end" | "both" | "none";

export interface Item {
  id: string;
  type: ItemType;
  /** Stacking order; higher draws on top. */
  z: number;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  text?: string;
  fs?: number;
  /** shape items */
  shape?: ShapeKind;
  /** stroke width (lines, pen, shapes) */
  sw?: number;
  dash?: boolean;
  /** Opacity 0–1. Shapes, stickies, frames and mind nodes fade their fill only; everything else fades as a whole. */
  op?: number;
  /** Pen strokes: points relative to (x, y) at the original size w0 × h0. */
  pts?: [number, number][];
  /** pen pressure (0–1) for each point of a drawing, when drawn with a stylus */
  pr?: number[];
  w0?: number;
  h0?: number;
  /** Connectors */
  from?: End;
  to?: End;
  route?: Route;
  arrows?: Arrows;
  /** image items (and a video's poster frame) */
  src?: string;
  /** video items: the recording's address and length in seconds */
  media?: string;
  dur?: number;
  /** rotation in degrees, clockwise, around the centre */
  rot?: number;
  /** text alignment: horizontal l/c/r, vertical t/m/b */
  ta?: "l" | "c" | "r";
  va?: "t" | "m" | "b";
  /** text colour (overrides the automatic one) and font family key */
  tc?: string;
  ff?: string;
  /** formatted text; `text` always holds the same words as plain text */
  rich?: Para[];
  /** shrink/grow the font so the text fills the box (Miro stickies) */
  fit?: boolean;
  /** border colour, style and opacity */
  bc?: string;
  bs?: "solid" | "dashed" | "dotted";
  bop?: number;
  /** connector end styles and captions (p = 0–1 along the line) */
  cs?: Cap;
  ce?: Cap;
  labels?: { t: string; p: number }[];
  /** mirror a shape's outline horizontally / vertically (its text stays upright) */
  fh?: boolean;
  fv?: boolean;
  /** prototype / hyperlink: "#<frame id>" jumps to a frame, otherwise a web address */
  link?: string;
  /** group id: items sharing it are selected and moved together */
  g?: string;
  /** comment items */
  author?: string;
  /** icon items: icon name and its SVG path on a 24×24 grid (kept on the item so it draws anywhere) */
  icon?: string;
  d?: string;
  /** table items: cell text by row (row 0 is the header) and relative column widths */
  rows?: string[][];
  cw?: number[];
  /** locked items can't be moved, resized, edited or deleted until unlocked */
  lock?: boolean;
  /** the layer the item is on (see BoardMeta.layers); none = the base layer */
  layer?: string;
  /** custom fields (IP address, model, owner…) and whether to show them under the item */
  data?: Record<string, string>;
  dshow?: boolean;
  /** emoji reactions: emoji → names of the people who reacted */
  reacts?: Record<string, string[]>;
  /** comment items: when written, replies and whether resolved */
  at?: number;
  replies?: Reply[];
  resolved?: boolean;
  /** private mode: the id of the person who made it; others don't see it until it's revealed */
  priv?: string;
}
export type Reply = { by: string; at: number; text: string };
export type Layer = { id: string; name: string; hidden?: boolean; locked?: boolean };

export type Tool =
  | "select"
  | "hand"
  | "sticky"
  | "text"
  | "shape"
  | "line"
  | "pen"
  | "highlighter"
  | "eraser"
  | "frame"
  | "comment"
  | "mind"
  | "laser";

export interface ToolOpts {
  shape: ShapeKind;
  sticky: string;
  pen: { color: string; width: number };
  highlighter: { color: string; width: number };
  line: { route: Route; arrows: Arrows };
  /** null = drag to size */
  frame: [number, number] | null;
}

export interface Theme {
  ink: string;
  bg: string;
  frame: string;
  line: string;
  mute: string;
  acc: string;
  ui: string;
  font: string;
}

export const LIGHT_THEME: Theme = {
  ink: "#1d1d1f",
  bg: "#ffffff",
  frame: "#ffffff",
  line: "#d9d9d3",
  mute: "#6b6b70",
  acc: "#2f5bff",
  ui: "#ffffff",
  font: '"Hanken Grotesk Variable", "Noto Sans Sinhala Variable", system-ui, sans-serif',
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Pt {
  x: number;
  y: number;
}

export interface OtherUser {
  connectionId: number;
  name: string;
  color: string;
  cursor: Pt | null;
  sel: string[];
  /** recent laser-pointer points, if they're pointing */
  laser?: Pt[] | null;
}

/** Settings shared by everyone on a board. */
export type BoardStatus = "progress" | "review" | "approved" | "archived";
export interface BoardMeta {
  bg?: string;
  grid?: "dots" | "lines" | "none";
  /** workflow status shown next to the board name */
  status?: BoardStatus;
  /** shared countdown: end time (ms since epoch) while running, or the remaining ms while paused */
  timer?: { end?: number; left?: number; dur: number };
  /** dot-voting session: votes per person, and each voter's chosen item ids */
  vote?: { active: boolean; per: number; votes: Record<string, string[]>; results?: boolean };
  /** layers, in order bottom → top (items without a layer are on the base layer) */
  layers?: Layer[];
  /** private mode: new items are hidden from others until revealed */
  priv?: { on: boolean; by: string };
  /** follow the presenter: everyone's view follows this person */
  lead?: { id: string; name: string } | null;
}

/** The short palette: classic sticky colours plus ink, red and blue. */
export const COLORS = ["#ffe066", "#ffb366", "#ff9ec4", "#c9b6ff", "#9fd3ff", "#a8e6a1", "#ffffff", "ink", "#e5484d", "#2f5bff"];

/** Full palette, by row: pastels, brights, deeps, neutrals. */
export const PALETTE = [
  // pastels
  "#fff6b3", "#ffe066", "#ffd6a5", "#ffb366", "#ffc9c9", "#ff9ec4", "#f3c4fb", "#c9b6ff", "#cfe3ff", "#9fd3ff", "#b8f2e6", "#a8e6a1",
  // brights
  "#fcc419", "#ff922b", "#ff6b6b", "#f06595", "#cc5de8", "#845ef7", "#5c7cfa", "#339af0", "#22b8cf", "#20c997", "#51cf66", "#94d82d",
  // deeps
  "#e67700", "#d9480f", "#e5484d", "#c2255c", "#9c36b5", "#5f3dc4", "#2f5bff", "#1864ab", "#0b7285", "#087f5b", "#2b8a3e", "#5c940d",
  // neutrals
  "#ffffff", "#f8f9fa", "#e9ecef", "#dee2e6", "#ced4da", "#adb5bd", "#868e96", "#495057", "#343a40", "#212529", "#000000", "ink",
];
export const PEN_COLORS = ["ink", "#e5484d", "#ff922b", "#fcc419", "#2b8a3e", "#12a594", "#2f5bff", "#845ef7", "#f06595", "#868e96"];
export const HIGHLIGHT_COLORS = ["#ffe066", "#a8e6a1", "#9fd3ff", "#ff9ec4", "#ffb366", "#c9b6ff"];

/** Friendly names the AI assistant (and imports) can use instead of hex codes. */
export const NAMED_COLORS: Record<string, string> = {
  yellow: "#ffe066", "light yellow": "#fff6b3", orange: "#ffb366", peach: "#ffd6a5", pink: "#ff9ec4", rose: "#ffc9c9",
  purple: "#c9b6ff", lilac: "#f3c4fb", blue: "#9fd3ff", "light blue": "#cfe3ff", green: "#a8e6a1", mint: "#b8f2e6",
  teal: "#22b8cf", red: "#ff6b6b", "dark red": "#e5484d", "dark blue": "#2f5bff", navy: "#1864ab", "dark green": "#2b8a3e",
  violet: "#845ef7", magenta: "#f06595", amber: "#fcc419", white: "#ffffff", gray: "#dee2e6", grey: "#dee2e6",
  "dark gray": "#495057", black: "#212529", ink: "ink", none: "none", transparent: "none",
};
/** Turns a colour name or hex from outside (AI, imports) into a safe board colour, or the fallback. */
export function toColor(c: unknown, fallback: string) {
  if (typeof c !== "string") return fallback;
  const k = c.trim().toLowerCase();
  if (NAMED_COLORS[k]) return NAMED_COLORS[k];
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(k)) return k;
  return fallback;
}
export const SHAPES: ShapeKind[] = ["rect", "round", "ellipse", "triangle", "diamond", "pentagon", "hexagon", "octagon", "star", "parallelogram", "trapezoid", "cylinder", "bubble", "arrow", "cross", "cloud", "document", "chevron"];
export const ITEM_TYPES: ItemType[] = ["sticky", "rect", "ellipse", "shape", "text", "frame", "path", "line", "image", "comment", "mind", "icon", "table", "video"];
export const FRAME_PRESETS: [string, [number, number] | null][] = [
  ["Custom (drag)", null],
  ["16:9 slide", [960, 540]],
  ["A4 portrait", [595, 842]],
  ["Square", [800, 800]],
  ["Phone", [390, 844]],
  ["Desktop", [1440, 900]],
];
