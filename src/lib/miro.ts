/**
 * Converts a board read through Miro's REST API (v2) into Tackboard items, keeping as much as the
 * API exposes: exact geometry and rotation, colours and opacity, borders, fonts, formatted text,
 * alignment, connector attachment points / end styles / captions, frames, groups, tags, cards,
 * mind maps and images. Anything that can't be represented is listed in the report.
 */
import type { Cap, Item, Para, ShapeKind } from "@/board/types";
import { htmlToParas, isRich, parasToText } from "@/board/text";

type Pos = { x: number; y: number; origin?: string; relativeTo?: string };
type MiroItem = {
  id: string;
  type: string;
  data?: Record<string, unknown> & { content?: string; shape?: string; title?: string; description?: string; imageUrl?: string; url?: string; previewUrl?: string; documentUrl?: string; isRoot?: boolean; nodeView?: { data?: { content?: string } } };
  style?: Record<string, string | undefined>;
  position?: Pos;
  geometry?: { width?: number; height?: number; rotation?: number };
  parent?: { id: string };
  tagIds?: string[];
};
type MiroConnector = {
  id: string;
  startItem?: { id: string; position?: { x?: string; y?: string } };
  endItem?: { id: string; position?: { x?: string; y?: string } };
  shape?: string;
  style?: Record<string, string | undefined>;
  captions?: { content?: string; position?: string }[];
};

const API = "https://api.miro.com/v2";
const API_X = "https://api.miro.com/v2-experimental";

/** Miro's sticky note colours. */
const STICKY: Record<string, string> = {
  gray: "#f5f6f8",
  light_yellow: "#fff9b1",
  yellow: "#f5d128",
  orange: "#ff9d48",
  light_green: "#d5f692",
  green: "#c9df56",
  dark_green: "#93d275",
  cyan: "#67c6c0",
  light_pink: "#ffcee0",
  pink: "#ea94bb",
  violet: "#c6a2d2",
  red: "#f0939d",
  light_blue: "#a6ccf5",
  blue: "#6cd8fa",
  dark_blue: "#9ea9ff",
  black: "#000000",
};
/** Miro tag / card theme colours. */
const TAG: Record<string, string> = { red: "#f24726", light_green: "#cee741", cyan: "#12cdd4", yellow: "#fac710", magenta: "#da0063", green: "#8fd14f", blue: "#2d9bf0", gray: "#808080", violet: "#9510ac", dark_green: "#0ca789", dark_blue: "#414bb2", black: "#1a1a1a" };

/** Miro shape → [our shape, flip ("h" horizontal / "v" vertical) or extra rotation]. */
const SHAPE: Record<string, [ShapeKind, ("h" | "v" | number)?]> = {
  rectangle: ["rect"],
  round_rectangle: ["round"],
  circle: ["ellipse"],
  triangle: ["triangle"],
  rhombus: ["diamond"],
  parallelogram: ["parallelogram"],
  trapezoid: ["trapezoid"],
  pentagon: ["pentagon"],
  hexagon: ["hexagon"],
  octagon: ["octagon"],
  star: ["star"],
  cross: ["cross"],
  can: ["cylinder"],
  cloud: ["cloud"],
  right_arrow: ["arrow"],
  left_arrow: ["arrow", "h"],
  left_right_arrow: ["arrow"],
  wedge_round_rectangle_callout: ["bubble"],
  flow_chart_process: ["rect"],
  flow_chart_decision: ["diamond"],
  flow_chart_terminator: ["round"],
  flow_chart_data: ["parallelogram"],
  flow_chart_input_output: ["parallelogram"],
  flow_chart_document: ["document"],
  flow_chart_multidocuments: ["document"],
  flow_chart_predefined_process: ["rect"],
  flow_chart_magnetic_disk: ["cylinder"],
  flow_chart_stored_data: ["cylinder"],
  flow_chart_online_storage: ["cylinder"],
  flow_chart_preparation: ["hexagon"],
  flow_chart_manual_operation: ["trapezoid", "v"],
  flow_chart_manual_input: ["trapezoid"],
  flow_chart_connector: ["ellipse"],
  flow_chart_off_page_connector: ["pentagon", "v"],
  flow_chart_delay: ["round"],
  flow_chart_display: ["chevron"],
  flow_chart_or: ["ellipse"],
  flow_chart_summing_junction: ["ellipse"],
  flow_chart_merge: ["triangle", "v"],
  flow_chart_extract: ["triangle"],
  flow_chart_collate: ["diamond"],
  flow_chart_sort: ["diamond"],
  flow_chart_internal_storage: ["rect"],
  flow_chart_note_square: ["rect"],
  flow_chart_card: ["rect"],
  flow_chart_punched_tape: ["document"],
  flow_chart_offline_storage: ["triangle", "v"],
  flow_chart_magnetic_drum: ["cylinder", 90],
};

const CAP: Record<string, Cap> = {
  none: "none",
  stealth: "stealth",
  rounded_stealth: "stealth",
  arrow: "arrow",
  triangle: "triangle",
  filled_triangle: "triangle",
  diamond: "diamond-open",
  filled_diamond: "diamond",
  oval: "circle-open",
  filled_oval: "circle",
  erd_one: "erd-one",
  erd_many: "erd-many",
  erd_only_one: "erd-only-one",
  erd_zero_or_one: "erd-zero-one",
  erd_one_or_many: "erd-one-many",
  erd_zero_or_many: "erd-zero-many",
};

/** Accepts a board link (https://miro.com/app/board/uXjV…=/) or a bare board id. */
export function parseBoardId(input: string) {
  const s = input.trim();
  const m = s.match(/miro\.com\/app\/board\/([^/?#]+)/);
  return decodeURIComponent(m ? m[1] : s);
}
export function htmlToText(html = "") {
  return parasToText(htmlToParas(html));
}

const hex = (c: string | undefined, d: string) => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c.toLowerCase() : d);
const numOr = (v: string | number | undefined, d: number) => {
  const n = typeof v === "number" ? v : parseFloat(v ?? "");
  return isFinite(n) ? n : d;
};
const pct = (v: string | undefined) => (v && /%$/.test(v) ? Math.max(0, Math.min(1, parseFloat(v) / 100)) : undefined);
const TA: Record<string, "l" | "c" | "r"> = { left: "l", center: "c", right: "r" };
const VA: Record<string, "t" | "m" | "b"> = { top: "t", middle: "m", bottom: "b" };

/** Sets text, formatted runs (when there is formatting) and plain text together. */
function withText(it: Item, html: string | undefined) {
  const paras: Para[] = htmlToParas(html ?? "");
  it.text = parasToText(paras);
  if (isRich(paras)) it.rich = paras;
  return it;
}
function clean(it: Item): Item {
  for (const k of Object.keys(it) as (keyof Item)[]) if (it[k] === undefined) delete it[k];
  return it;
}

export class MiroError extends Error {
  constructor(
    msg: string,
    public status = 400,
  ) {
    super(msg);
  }
}

/** Saves image bytes somewhere and returns a URL for the board, or null to skip. */
export type ImageSaver = (buf: ArrayBuffer, type: string) => Promise<string | null>;
/** Embeds small images as data URLs (used when there's no file storage). */
export const embedImage: ImageSaver = async (buf, type) => (buf.byteLength > 350_000 ? null : `data:${type};base64,${Buffer.from(buf).toString("base64")}`);

export type ImportReport = { imported: Record<string, number>; approximated: string[]; skipped: Record<string, number> };

export async function importMiroBoard(boardInput: string, token: string, saveImage: ImageSaver = embedImage, opts: { raw?: boolean } = {}) {
  const boardId = parseBoardId(boardInput);
  if (!boardId) throw new MiroError("Paste a Miro board link.");
  const headers = { Authorization: `Bearer ${token.trim()}`, Accept: "application/json" };

  async function get<T>(url: string, tries = 4): Promise<T> {
    const res = await fetch(url, { headers, cache: "no-store" });
    if (res.status === 429 && tries > 0) {
      await new Promise((r) => setTimeout(r, 2000));
      return get(url, tries - 1);
    }
    if (res.status === 401) throw new MiroError("Miro didn't accept that access token. Check that you copied the whole token.", 401);
    if (res.status === 403) throw new MiroError("That token can't read this board. Make sure the app has the boards:read permission and is installed in the team that owns the board.", 403);
    if (res.status === 404) throw new MiroError("Miro couldn't find that board. Check the link.", 404);
    if (!res.ok) throw new MiroError(`Miro returned an error (${res.status}).`, 502);
    return res.json() as Promise<T>;
  }
  async function all<T>(base: string, path: string) {
    const out: T[] = [];
    let cursor: string | undefined;
    do {
      const r = await get<{ data: T[]; cursor?: string }>(`${base}${path}?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      out.push(...(r.data || []));
      cursor = r.cursor || undefined;
    } while (cursor && out.length < 20000);
    return out;
  }
  const optional = async <T>(p: Promise<T>, d: T) => {
    try {
      return await p;
    } catch (e) {
      if (e instanceof MiroError && e.status === 401) throw e;
      return d;
    }
  };

  const enc = encodeURIComponent(boardId);
  const board = await get<{ name?: string }>(`${API}/boards/${enc}`);
  const [mItems, mConns, mMind, mGroups, mTags] = await Promise.all([
    all<MiroItem>(API, `/boards/${enc}/items`),
    all<MiroConnector>(API, `/boards/${enc}/connectors`),
    optional(all<MiroItem>(API_X, `/boards/${enc}/mindmap_nodes`), []),
    optional(all<{ id: string; items?: string[]; data?: { items?: string[] } }>(API, `/boards/${enc}/groups`), []),
    optional(all<{ id: string; title?: string; fillColor?: string }>(API, `/boards/${enc}/tags`), []),
  ]);

  const report: ImportReport = { imported: {}, approximated: [], skipped: {} };
  const count = (k: string) => (report.imported[k] = (report.imported[k] ?? 0) + 1);
  const skip = (k: string) => (report.skipped[k] = (report.skipped[k] ?? 0) + 1);
  const approx = (msg: string) => !report.approximated.includes(msg) && report.approximated.push(msg);

  const byId = new Map<string, MiroItem>([...mItems, ...mMind].map((i) => [i.id, i]));
  const size = (i: MiroItem) => ({ w: i.geometry?.width ?? 200, h: i.geometry?.height ?? i.geometry?.width ?? 100 });
  /** Absolute centre on the canvas; children are positioned from their parent's top-left. */
  const centre = (i: MiroItem, depth = 0): { x: number; y: number } => {
    const p = i.position ?? { x: 0, y: 0 };
    const parent = i.parent?.id ? byId.get(i.parent.id) : undefined;
    if (parent && p.relativeTo === "parent_top_left" && depth < 20) {
      const pc = centre(parent, depth + 1),
        ps = size(parent);
      return { x: pc.x - ps.w / 2 + p.x, y: pc.y - ps.h / 2 + p.y };
    }
    return { x: p.x, y: p.y };
  };
  const tagById = new Map(mTags.map((t) => [t.id, t]));

  let imagesLeft = 300;
  const fetchImage = async (url: string, viaApi: boolean): Promise<string | null> => {
    try {
      let src = url;
      if (viaApi) {
        const u = new URL(url);
        u.searchParams.set("redirect", "false");
        u.searchParams.set("format", "original");
        src = (await get<{ url: string }>(u.toString())).url;
      }
      const img = await fetch(src);
      if (!img.ok) return null;
      const type = (img.headers.get("content-type") || "image/png").split(";")[0];
      if (!type.startsWith("image/")) return null;
      const saved = await saveImage(await img.arrayBuffer(), type);
      if (saved || !viaApi) return saved;
      // too big to embed without storage: fall back to Miro's preview size
      const u = new URL(url);
      u.searchParams.set("redirect", "false");
      u.searchParams.set("format", "preview");
      const p = await fetch((await get<{ url: string }>(u.toString())).url);
      return p.ok ? saveImage(await p.arrayBuffer(), (p.headers.get("content-type") || type).split(";")[0]) : null;
    } catch {
      return null;
    }
  };

  const items: Item[] = [];
  // frames first, parents before children, so nested frames stack correctly
  const depth = (i: MiroItem) => {
    let d = 0,
      p = i.parent?.id ? byId.get(i.parent.id) : undefined;
    while (p && d < 20) {
      d++;
      p = p.parent?.id ? byId.get(p.parent.id) : undefined;
    }
    return d;
  };
  const frames = mItems.filter((i) => i.type === "frame").sort((a, b) => depth(a) - depth(b));
  frames.forEach((f, k) => {
    const c = centre(f),
      s = size(f);
    items.push({ id: f.id, type: "frame", z: -100000 + k, x: c.x - s.w / 2, y: c.y - s.h / 2, w: s.w, h: s.h, text: htmlToText(String(f.data?.title ?? "")) || "Frame", color: hex(f.style?.fillColor, "#ffffff") });
    count("frames");
  });

  const tasks = mItems
    .filter((i) => i.type !== "frame")
    .map(async (i, k): Promise<Item | null> => {
      const c = centre(i),
        s = size(i);
      const base: Item = { id: i.id, type: "shape", z: k + 1, x: c.x - s.w / 2, y: c.y - s.h / 2, w: s.w, h: s.h, color: "#ffffff" };
      const rot = numOr(i.geometry?.rotation, 0);
      if (rot) base.rot = rot;
      const st = i.style ?? {};
      const fs = Math.min(400, Math.max(4, numOr(st.fontSize, 14)));
      const ta = st.textAlign ? TA[st.textAlign] : undefined;
      const va = st.textAlignVertical ? VA[st.textAlignVertical] : undefined;
      const ff = st.fontFamily || undefined;
      switch (i.type) {
        case "sticky_note": {
          count("sticky notes");
          const it = clean({ ...base, type: "sticky", color: STICKY[st.fillColor ?? ""] ?? hex(st.fillColor, "#fff9b1"), fit: true, fs: 14, ta, va, ff });
          withText(it, i.data?.content);
          const tags = (i.tagIds ?? (i.data?.tagIds as string[] | undefined) ?? []).map((t) => tagById.get(t)).filter(Boolean);
          if (tags.length) {
            approx("Sticky note tags are shown as a coloured line of text at the bottom of the note.");
            const line: Para = { r: tags.map((t, n) => ({ t: `${n ? "  " : ""}#${t!.title ?? "tag"}`, b: 1 as const, c: TAG[t!.fillColor ?? ""] ?? "#555555" })) };
            it.rich = [...(it.rich ?? htmlToParas(i.data?.content ?? "")), { r: [] }, line];
            it.text = parasToText(it.rich);
          }
          return it;
        }
        case "shape": {
          count("shapes");
          const kind = i.data?.shape ?? "rectangle";
          const map = SHAPE[kind];
          if (!map) approx(`Miro shape "${kind.replace(/_/g, " ")}" was drawn as a rounded rectangle.`);
          const [shape, extraRot] = map ?? ["round"];
          const fillOp = numOr(st.fillOpacity, 1);
          const it: Item = {
            ...base,
            type: "shape",
            shape,
            color: st.fillColor === "transparent" || fillOp === 0 ? "none" : hex(st.fillColor, "#ffffff"),
            fs,
            sw: numOr(st.borderWidth, 2),
            bc: hex(st.borderColor, "#1a1a1a"),
            tc: hex(st.color, "#1a1a1a"),
            ta,
            va,
            ff,
          };
          if (extraRot === "h") it.fh = true;
          else if (extraRot === "v") it.fv = true;
          else if (extraRot) it.rot = ((it.rot ?? 0) + extraRot) % 360 || undefined;
          if (fillOp > 0 && fillOp < 1) it.op = fillOp;
          const bop = numOr(st.borderOpacity, 1);
          if (bop === 0) it.sw = 0;
          else if (bop < 1) it.bop = bop;
          if (st.borderStyle === "dashed" || st.borderStyle === "dotted") it.bs = st.borderStyle;
          return withText(clean(it), i.data?.content);
        }
        case "text": {
          count("text");
          const fillOp = numOr(st.fillOpacity, 1);
          const fill = st.fillColor && st.fillColor !== "transparent" && fillOp > 0 ? hex(st.fillColor, "") : "";
          const common = { fs, ta: ta ?? ("l" as const), va: "t" as const, ff, ...(i.geometry?.height ? {} : { h: fs * 1.4 + 8, y: c.y - (fs * 1.4 + 8) / 2 }) };
          // Miro text boxes grow with their content; the board re-measures the height after import
          if (fill) {
            const it: Item = { ...base, type: "shape", shape: "rect", color: fill, sw: 0, tc: hex(st.color, "#1a1a1a"), ...common };
            if (fillOp < 1) it.op = fillOp;
            return withText(clean(it), i.data?.content);
          }
          return withText(clean({ ...base, type: "text", color: hex(st.color, "#1a1a1a"), ...common }), i.data?.content);
        }
        case "card":
        case "app_card": {
          count("cards");
          const theme = st.cardTheme ? hex(st.cardTheme, "#2d9bf0") : hex(st.fillColor, "#2d9bf0");
          const paras: Para[] = [{ r: [{ t: htmlToText(String(i.data?.title ?? "")), b: 1 }] }];
          if (i.data?.description) paras.push({ r: [] }, ...htmlToParas(String(i.data.description)));
          if (i.data?.dueDate) paras.push({ r: [{ t: `Due ${String(i.data.dueDate).slice(0, 10)}`, c: "#6b6b70" }] });
          approx("Cards keep their title, description, due date and colour; assignees and custom fields aren't imported.");
          return clean({ ...base, type: "shape", shape: "round", color: "#ffffff", bc: theme, sw: 3, fs: 14, ta: "l", va: "t", rich: paras, text: parasToText(paras) });
        }
        case "image": {
          if (imagesLeft-- <= 0) {
            skip("images over the 300-image limit");
            return null;
          }
          const src = i.data?.imageUrl ? await fetchImage(i.data.imageUrl, true) : null;
          if (!src) {
            skip("images that couldn't be downloaded");
            return clean({ ...base, type: "shape", shape: "rect", text: "Image not imported", color: "#f1f1ed", fs: 14, bs: "dashed" });
          }
          count("images");
          return { ...base, type: "image", color: "none", src };
        }
        case "document":
        case "embed": {
          count(i.type === "document" ? "documents" : "embeds");
          const preview = i.data?.previewUrl ? await fetchImage(String(i.data.previewUrl), false) : null;
          if (preview) return { ...base, type: "image", color: "none", src: preview };
          const url = String(i.data?.url ?? i.data?.documentUrl ?? "");
          approx("Documents and embeds without a preview image are shown as a box with their title and link.");
          return clean({ ...base, type: "shape", shape: i.type === "document" ? "document" : "rect", color: "#f4f4f0", fs: 13, ta: "l", va: "t", text: `${String(i.data?.title ?? i.type)}${url ? `\n${url}` : ""}` });
        }
        default:
          skip(i.type.replace(/_/g, " "));
          return null;
      }
    });
  for (const r of await Promise.all(tasks)) if (r) items.push(r);

  // mind maps (experimental API): nodes plus curved links to their parents
  let zc = mItems.length + 10;
  if (mMind.length) {
    for (const n of mMind) {
      const c = centre(n),
        s = size(n);
      const it: Item = { id: n.id, type: "mind", z: zc++, x: c.x - s.w / 2, y: c.y - s.h / 2, w: Math.max(40, s.w), h: Math.max(30, s.h), color: n.data?.isRoot ? "#ffe066" : "#ffffff", fs: n.data?.isRoot ? 20 : 16 };
      withText(it, n.data?.nodeView?.data?.content ?? String(n.data?.content ?? ""));
      items.push(it);
      count("mind map nodes");
    }
    approx("Mind maps are imported from Miro's experimental API: nodes and links come across; Miro's branch colours and auto-layout don't.");
    for (const n of mMind)
      if (n.parent?.id && mMind.some((m) => m.id === n.parent!.id))
        items.push({ id: `mm-${n.id}`, type: "line", z: 5, x: 0, y: 0, w: 1, h: 1, from: { id: n.parent.id }, to: { id: n.id }, route: "curve", arrows: "none", color: "#1a1a1a", sw: 2 });
  }

  const have = new Set(items.map((i) => i.id));
  for (const c of mConns) {
    const a = c.startItem?.id,
      b = c.endItem?.id;
    if (!a || !b || !have.has(a) || !have.has(b)) {
      skip("connectors to items that weren't imported");
      continue;
    }
    count("connectors");
    const st = c.style ?? {};
    const end = (e: NonNullable<MiroConnector["startItem"]>) => {
      const px = pct(e.position?.x),
        py = pct(e.position?.y);
      return px !== undefined && py !== undefined ? { id: e.id, px, py } : { id: e.id };
    };
    const line: Item = {
      id: c.id,
      type: "line",
      z: zc++,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      from: end(c.startItem!),
      to: end(c.endItem!),
      route: c.shape === "elbowed" ? "elbow" : c.shape === "curved" ? "curve" : "straight",
      cs: CAP[st.startStrokeCap ?? "none"] ?? "none",
      ce: CAP[st.endStrokeCap ?? "stealth"] ?? "stealth",
      color: hex(st.strokeColor, "#1a1a1a"),
      sw: numOr(st.strokeWidth, 2),
    };
    if (st.strokeStyle === "dashed" || st.strokeStyle === "dotted") line.bs = st.strokeStyle;
    const caps = (c.captions ?? []).filter((x) => x.content);
    if (caps.length) {
      line.labels = caps.map((x) => ({ t: htmlToText(x.content), p: pct(x.position) ?? 0.5 }));
      if (st.fontSize) line.fs = numOr(st.fontSize, 13);
    }
    items.push(line);
  }
  if (mConns.some((c) => c.shape === "elbowed")) approx("Elbow connectors keep their exact end points, but the path between them is routed by Tackboard and can bend differently from Miro.");

  // groups
  for (const g of mGroups) {
    const ids = g.items ?? g.data?.items ?? [];
    for (const it of items) if (ids.includes(it.id)) it.g = `miro-${g.id}`;
    if (ids.length) count("groups");
  }

  return {
    name: board.name || "Miro board",
    items,
    report,
    skipped: Object.values(report.skipped).reduce((a, b) => a + b, 0),
    ...(opts.raw ? { raw: { board, items: mItems, connectors: mConns, mindmap: mMind, groups: mGroups, tags: mTags } } : {}),
  };
}
