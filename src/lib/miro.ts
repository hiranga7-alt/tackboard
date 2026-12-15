import { put } from "@vercel/blob";
import type { Item, ShapeKind } from "@/board/types";
import { randomId } from "./id";

/* Converts a board read through Miro's REST API (v2) into Tackboard items. */

type Pos = { x: number; y: number; origin?: string; relativeTo?: string };
type MiroItem = {
  id: string;
  type: string;
  data?: { content?: string; shape?: string; title?: string; imageUrl?: string; url?: string; description?: string };
  style?: Record<string, string | undefined>;
  position?: Pos;
  geometry?: { width?: number; height?: number };
  parent?: { id: string };
};
type MiroConnector = {
  id: string;
  startItem?: { id: string };
  endItem?: { id: string };
  shape?: string;
  style?: Record<string, string | undefined>;
};

const API = "https://api.miro.com/v2";

const STICKY: Record<string, string> = {
  gray: "#e6e6e6",
  light_yellow: "#fff9b1",
  yellow: "#f5d128",
  orange: "#ff9d48",
  light_green: "#d5f692",
  green: "#c9df56",
  dark_green: "#93d275",
  cyan: "#67c6c0",
  light_pink: "#ffcee0",
  pink: "#ea94bb",
  violet: "#be88c7",
  red: "#f16c7f",
  light_blue: "#a6ccf5",
  blue: "#6cd8fa",
  dark_blue: "#414bb2",
  black: "#1a1a1a",
};

const SHAPE: Record<string, ShapeKind> = {
  rectangle: "rect",
  round_rectangle: "round",
  circle: "ellipse",
  triangle: "triangle",
  rhombus: "diamond",
  parallelogram: "parallelogram",
  trapezoid: "trapezoid",
  pentagon: "pentagon",
  hexagon: "hexagon",
  octagon: "hexagon",
  star: "star",
  cross: "cross",
  can: "cylinder",
  right_arrow: "arrow",
  wedge_round_rectangle_callout: "bubble",
  flow_chart_process: "rect",
  flow_chart_decision: "diamond",
  flow_chart_terminator: "round",
  flow_chart_magnetic_disk: "cylinder",
  flow_chart_predefined_process: "rect",
  flow_chart_input_output: "parallelogram",
  flow_chart_connector: "ellipse",
};

export function htmlToText(html = "") {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Accepts a board link (https://miro.com/app/board/uXjV…=/) or a bare board id. */
export function parseBoardId(input: string) {
  const s = input.trim();
  const m = s.match(/miro\.com\/app\/board\/([^/?#]+)/);
  return decodeURIComponent(m ? m[1] : s);
}

const hex = (c: string | undefined, d: string) => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c.toLowerCase() : d);

export class MiroError extends Error {
  constructor(
    msg: string,
    public status = 400,
  ) {
    super(msg);
  }
}

export async function importMiroBoard(boardInput: string, token: string, targetBoardId: string) {
  const boardId = parseBoardId(boardInput);
  if (!boardId) throw new MiroError("Paste a Miro board link.");
  const headers = { Authorization: `Bearer ${token.trim()}`, Accept: "application/json" };

  async function get<T>(url: string, tries = 3): Promise<T> {
    const res = await fetch(url, { headers, cache: "no-store" });
    if (res.status === 429 && tries > 0) {
      await new Promise((r) => setTimeout(r, 1500));
      return get(url, tries - 1);
    }
    if (res.status === 401) throw new MiroError("Miro didn't accept that access token. Check that you copied the whole token.", 401);
    if (res.status === 403) throw new MiroError("That token can't read this board. Make sure the app has the boards:read permission and you can open the board.", 403);
    if (res.status === 404) throw new MiroError("Miro couldn't find that board. Check the link.", 404);
    if (!res.ok) throw new MiroError(`Miro returned an error (${res.status}).`, 502);
    return res.json() as Promise<T>;
  }
  async function all<T>(path: string) {
    const out: T[] = [];
    let cursor: string | undefined;
    do {
      const r = await get<{ data: T[]; cursor?: string }>(`${API}${path}?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      out.push(...(r.data || []));
      cursor = r.cursor || undefined;
    } while (cursor && out.length < 5000);
    return out;
  }

  const enc = encodeURIComponent(boardId);
  const board = await get<{ name?: string }>(`${API}/boards/${enc}`);
  const [mItems, mConns] = await Promise.all([all<MiroItem>(`/boards/${enc}/items`), all<MiroConnector>(`/boards/${enc}/connectors`)]);

  const byId = new Map(mItems.map((i) => [i.id, i]));
  const size = (i: MiroItem) => ({ w: i.geometry?.width ?? 200, h: i.geometry?.height ?? i.geometry?.width ?? 100 });
  /** Absolute centre on the canvas; children of frames are positioned from the frame's top-left. */
  const centre = (i: MiroItem, depth = 0): { x: number; y: number } => {
    const p = i.position ?? { x: 0, y: 0 };
    const parent = i.parent?.id ? byId.get(i.parent.id) : undefined;
    if (parent && p.relativeTo === "parent_top_left" && depth < 10) {
      const pc = centre(parent, depth + 1),
        ps = size(parent);
      return { x: pc.x - ps.w / 2 + p.x, y: pc.y - ps.h / 2 + p.y };
    }
    return { x: p.x, y: p.y };
  };

  let imagesLeft = 80;
  let skipped = 0;
  const storeImage = async (i: MiroItem): Promise<string | null> => {
    if (!i.data?.imageUrl || imagesLeft-- <= 0) return null;
    try {
      const u = new URL(i.data.imageUrl);
      u.searchParams.set("redirect", "false");
      if (!u.searchParams.get("format")) u.searchParams.set("format", "preview");
      const { url } = await get<{ url: string }>(u.toString());
      const img = await fetch(url);
      if (!img.ok) return null;
      const type = (img.headers.get("content-type") || "image/png").split(";")[0];
      if (!type.startsWith("image/")) return null;
      const buf = await img.arrayBuffer();
      if (process.env.BLOB_READ_WRITE_TOKEN) {
        const ext = type.split("/")[1].replace("jpeg", "jpg").replace("svg+xml", "svg");
        const b = await put(`boards/${targetBoardId}/miro-${randomId(12)}.${ext}`, buf, { access: "public", contentType: type });
        return b.url;
      }
      if (buf.byteLength > 350_000) return null; // too big to embed without Blob storage
      return `data:${type};base64,${Buffer.from(buf).toString("base64")}`;
    } catch {
      return null;
    }
  };

  const items: Item[] = [];
  let z = 0;
  const frames = mItems.filter((i) => i.type === "frame");
  const rest = mItems.filter((i) => i.type !== "frame");

  frames.forEach((f, k) => {
    const c = centre(f),
      s = size(f);
    const fill = hex(f.style?.fillColor, "#ffffff");
    items.push({ id: f.id, type: "frame", z: -10000 + k, x: c.x - s.w / 2, y: c.y - s.h / 2, w: s.w, h: s.h, text: htmlToText(f.data?.title) || "Frame", color: fill });
  });

  const tasks = rest.map(async (i, k) => {
    const c = centre(i),
      s = size(i);
    const base = { id: i.id, z: k + 1, x: c.x - s.w / 2, y: c.y - s.h / 2, w: s.w, h: s.h };
    const fs = Math.min(120, Math.max(8, parseFloat(i.style?.fontSize || "") || 14));
    switch (i.type) {
      case "sticky_note":
        return { ...base, type: "sticky", text: htmlToText(i.data?.content), color: STICKY[i.style?.fillColor || ""] ?? "#fff9b1", fs: Math.max(12, Math.round(s.w / 12)) } as Item;
      case "shape": {
        const fill = i.style?.fillColor === "transparent" || i.style?.fillOpacity === "0.0" ? "none" : hex(i.style?.fillColor, "#ffffff");
        const bw = i.style?.borderOpacity === "0.0" ? 0 : parseFloat(i.style?.borderWidth || "") || 1.6;
        return {
          ...base,
          type: "shape",
          shape: SHAPE[i.data?.shape || ""] ?? "round",
          text: htmlToText(i.data?.content),
          color: fill,
          fs,
          sw: bw,
          dash: i.style?.borderStyle === "dashed" || i.style?.borderStyle === "dotted",
        } as Item;
      }
      case "text": {
        const text = htmlToText(i.data?.content);
        const h = i.geometry?.height ?? Math.max(fs * 1.5, fs * 1.35 * text.split("\n").length + 8);
        return { ...base, h, y: c.y - h / 2, type: "text", text, color: hex(i.style?.color, "ink"), fs } as Item;
      }
      case "image": {
        const src = await storeImage(i);
        if (!src) {
          skipped++;
          return { ...base, type: "shape", shape: "rect", text: "Image not imported", color: "#f1f1ed", fs: 14, dash: true } as Item;
        }
        return { ...base, type: "image", color: "none", src } as Item;
      }
      case "card":
      case "app_card":
        return { ...base, type: "shape", shape: "round", text: htmlToText(i.data?.title) + (i.data?.description ? "\n" + htmlToText(i.data.description) : ""), color: "#ffffff", fs: 14 } as Item;
      case "document":
      case "embed":
        return { ...base, type: "shape", shape: "rect", text: (i.data?.title || i.type) + (i.data?.url ? "\n" + i.data.url : ""), color: "#f4f4f0", fs: 13 } as Item;
      default:
        skipped++;
        return null;
    }
  });
  for (const r of await Promise.all(tasks)) if (r) items.push(r);

  const have = new Set(items.map((i) => i.id));
  let zc = rest.length + 1;
  for (const c of mConns) {
    const a = c.startItem?.id,
      b = c.endItem?.id;
    if (!a || !b || !have.has(a) || !have.has(b)) continue;
    const startCap = c.style?.startStrokeCap && c.style.startStrokeCap !== "none";
    const endCap = c.style?.endStrokeCap ? c.style.endStrokeCap !== "none" : true;
    items.push({
      id: c.id,
      type: "line",
      z: zc++,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      from: { id: a },
      to: { id: b },
      route: c.shape === "elbowed" ? "elbow" : c.shape === "curved" ? "curve" : "straight",
      arrows: startCap && endCap ? "both" : endCap ? "end" : "none",
      color: hex(c.style?.strokeColor, "ink"),
      sw: parseFloat(c.style?.strokeWidth || "") || 2,
      dash: !!c.style?.strokeStyle && c.style.strokeStyle !== "normal",
    });
  }

  return { name: board.name || "Miro board", items, skipped, counts: { items: mItems.length, connectors: mConns.length } };
}
