export type ItemType = "sticky" | "rect" | "ellipse" | "shape" | "text" | "frame" | "path" | "line" | "image" | "comment" | "mind";
export type End = { id: string } | { x: number; y: number };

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
  | "cross";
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
  /** opacity 0–1 (highlighter) */
  op?: number;
  /** Pen strokes: points relative to (x, y) at the original size w0 × h0. */
  pts?: [number, number][];
  w0?: number;
  h0?: number;
  /** Connectors */
  from?: End;
  to?: End;
  route?: Route;
  arrows?: Arrows;
  /** image items */
  src?: string;
  /** comment items */
  author?: string;
}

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
  | "mind";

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
  font: '"Hanken Grotesk Variable", system-ui, sans-serif',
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
}

export const COLORS = ["#ffe066", "#ffb366", "#ff9ec4", "#c9b6ff", "#9fd3ff", "#a8e6a1", "#ffffff", "ink", "#e5484d", "#2f5bff"];
export const PEN_COLORS = ["ink", "#e5484d", "#2f5bff", "#12a594", "#f76b15", "#8e4ec6"];
export const HIGHLIGHT_COLORS = ["#ffe066", "#a8e6a1", "#9fd3ff", "#ff9ec4"];
export const SHAPES: ShapeKind[] = ["rect", "round", "ellipse", "triangle", "diamond", "pentagon", "hexagon", "star", "parallelogram", "trapezoid", "cylinder", "bubble", "arrow", "cross"];
export const ITEM_TYPES: ItemType[] = ["sticky", "rect", "ellipse", "shape", "text", "frame", "path", "line", "image", "comment", "mind"];
export const FRAME_PRESETS: [string, [number, number] | null][] = [
  ["Custom (drag)", null],
  ["16:9 slide", [960, 540]],
  ["A4 portrait", [595, 842]],
  ["Square", [800, 800]],
  ["Phone", [390, 844]],
  ["Desktop", [1440, 900]],
];
