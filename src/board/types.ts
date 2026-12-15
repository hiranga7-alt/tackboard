export type ItemType = "sticky" | "rect" | "ellipse" | "text" | "frame" | "path" | "line";
export type End = { id: string } | { x: number; y: number };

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
  /** Pen strokes: points relative to (x, y) at the original size w0 × h0. */
  pts?: [number, number][];
  w0?: number;
  h0?: number;
  /** Connectors */
  from?: End;
  to?: End;
}

export type Tool = "select" | "hand" | "sticky" | "text" | "rect" | "ellipse" | "line" | "pen" | "frame";

export interface Theme {
  ink: string;
  bg: string;
  frame: string;
  line: string;
  mute: string;
  acc: string;
  font: string;
}

export const LIGHT_THEME: Theme = {
  ink: "#1d1d1f",
  bg: "#ffffff",
  frame: "#ffffff",
  line: "#d9d9d3",
  mute: "#6b6b70",
  acc: "#2f5bff",
  font: '"Hanken Grotesk", system-ui, sans-serif',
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
export const ITEM_TYPES: ItemType[] = ["sticky", "rect", "ellipse", "text", "frame", "path", "line"];
