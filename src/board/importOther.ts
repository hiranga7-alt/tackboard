/**
 * Imports from other whiteboard and diagram tools.
 * - Visio .vsdx / .vdx: Visio itself, and what Lucidchart, draw.io and OmniGraffle export.
 * - CSV: what Lucidspark, Lucidchart and Mural export (sticky text, colours, groups and lines when present).
 * Runs in the browser (uses DOMParser).
 */
import { unzipSync, strFromU8 } from "fflate";
import type { Uploader } from "./images";
import type { Item, ShapeKind } from "./types";

export type ImportResult = { name: string; items: Item[]; report: { imported: Record<string, number>; approximated: string[]; skipped: Record<string, number> } };

let seq = 0;
const nid = (p: string) => `${p}${++seq}`;
const PX = 96; // Visio works in inches
const bump = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1);

/* =================== Visio =================== */

type Cells = Map<string, string>;
type VShape = { id: string; type: string; nameU: string; master?: string; masterShape?: string; cells: Cells; text: string; shapes: VShape[]; geo: string[]; foreign?: string; el: Element };

const kids = (el: Element, tag: string) => Array.from(el.children).filter((c) => c.localName === tag);
const kid = (el: Element, tag: string) => Array.from(el.children).find((c) => c.localName === tag);

/** Reads a shape's cells for both the .vsdx (<Cell N V>) and the older .vdx (<XForm><PinX>…) formats. */
function readShape(el: Element): VShape {
  const cells: Cells = new Map();
  const geo: string[] = [];
  for (const c of Array.from(el.children)) {
    if (c.localName === "Cell") cells.set(c.getAttribute("N") ?? "", c.getAttribute("V") ?? "");
    else if (c.localName === "Section") {
      const n = c.getAttribute("N");
      if (n === "Geometry") for (const row of kids(c, "Row")) geo.push(row.getAttribute("T") ?? "");
      if (n === "Character" || n === "Paragraph") {
        const row = kid(c, "Row");
        if (row) for (const rc of kids(row, "Cell")) cells.set(`${n}.${rc.getAttribute("N")}`, rc.getAttribute("V") ?? "");
      }
    } else if (["XForm", "XForm1D", "Fill", "Line", "TextBlock", "Misc"].includes(c.localName)) {
      for (const g of Array.from(c.children)) cells.set(g.localName, g.textContent ?? "");
    } else if (c.localName === "Geom") {
      for (const g of Array.from(c.children)) if (g.localName !== "NoFill" && g.localName !== "NoLine" && g.localName !== "NoShow" && g.localName !== "NoSnap") geo.push(g.localName);
    } else if (c.localName === "Char") {
      for (const g of Array.from(c.children)) cells.set(`Character.${g.localName}`, g.textContent ?? "");
    }
  }
  const textEl = kid(el, "Text");
  const text = textEl ? (textEl.textContent ?? "").replace(/\r\n?/g, "\n").replace(/\u2028/g, "\n").trim() : "";
  const shapesEl = kid(el, "Shapes");
  const fd = kid(el, "ForeignData");
  const rel = fd ? Array.from(fd.getElementsByTagName("*")).find((x) => x.localName === "Rel") : undefined;
  return {
    id: el.getAttribute("ID") ?? "",
    type: el.getAttribute("Type") ?? "Shape",
    nameU: el.getAttribute("NameU") ?? el.getAttribute("Name") ?? "",
    master: el.getAttribute("Master") ?? undefined,
    masterShape: el.getAttribute("MasterShape") ?? undefined,
    cells,
    text,
    geo,
    shapes: shapesEl ? kids(shapesEl, "Shape").map(readShape) : [],
    foreign: rel ? rel.getAttribute("r:id") ?? rel.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? undefined : undefined,
    el,
  };
}

/** Visio colours: #rrggbb, RGB(r,g,b), THEMEGUARD(RGB(…)) or an index into the default palette. */
const VISIO_INDEX = ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff", "#800000", "#008000", "#000080", "#808000", "#800080", "#008080", "#c0c0c0", "#e6e6e6", "#cdcdcd", "#b3b3b3", "#9a9a9a", "#808080", "#666666", "#4d4d4d", "#333333", "#1a1a1a"];
function color(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const hex = v.match(/#([0-9a-f]{6})/i);
  if (hex) return `#${hex[1].toLowerCase()}`;
  const rgb = v.match(/RGB\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
  if (rgb) return "#" + [rgb[1], rgb[2], rgb[3]].map((x) => Math.min(255, +x).toString(16).padStart(2, "0")).join("");
  if (/^\d+$/.test(v) && +v < VISIO_INDEX.length) return VISIO_INDEX[+v];
  return undefined;
}
const num = (v: string | undefined, d = 0) => {
  const x = parseFloat(v ?? "");
  return Number.isFinite(x) ? x : d;
};

/** Picks one of our shapes from the master's name or the geometry. */
function kindFor(name: string, geo: string[]): ShapeKind {
  const n = name.toLowerCase();
  const map: [RegExp, ShapeKind][] = [
    [/decision|diamond/, "diamond"],
    [/start|end|terminator|terminal|stadium/, "round"],
    [/circle|ellipse|oval/, "ellipse"],
    [/database|cylinder|data store|stored data|disk/, "cylinder"],
    [/document/, "document"],
    [/data|parallelogram|input|output/, "parallelogram"],
    [/triangle/, "triangle"],
    [/hexagon|preparation/, "hexagon"],
    [/pentagon/, "pentagon"],
    [/octagon/, "octagon"],
    [/star/, "star"],
    [/cloud/, "cloud"],
    [/trapezoid|manual operation/, "trapezoid"],
    [/arrow/, "arrow"],
    [/cross/, "cross"],
    [/rounded|round/, "round"],
    [/chevron/, "chevron"],
  ];
  for (const [re, k] of map) if (re.test(n)) return k;
  if (geo.includes("Ellipse")) return "ellipse";
  if (geo.filter((g) => /Arc|Spline|NURBS|Bezier|Ellipt/.test(g)).length >= 2) return "round";
  const lines = geo.filter((g) => g === "LineTo" || g === "RelLineTo").length;
  if (lines === 3) return "triangle";
  if (lines === 6) return "hexagon";
  return "rect";
}

export async function importVisio(file: File, uploader: Uploader, onProgress?: (msg: string) => void): Promise<ImportResult> {
  const report: ImportResult["report"] = { imported: {}, approximated: [], skipped: {} };
  const buf = new Uint8Array(await file.arrayBuffer());
  const parser = new DOMParser();
  const xml = (s: string) => parser.parseFromString(s, "application/xml");
  type Page = { name: string; height: number; shapes: VShape[]; connects: { from: string; cell: string; to: string }[]; rels: Map<string, string> };
  const pages: Page[] = [];
  const masters = new Map<string, Map<string, VShape>>(); // master id → (shape id → shape)
  const masterNames = new Map<string, string>();
  let media = new Map<string, Uint8Array>();

  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  if (isZip) {
    const z = unzipSync(buf);
    const get = (p: string) => (z[p] ? strFromU8(z[p]) : null);
    media = new Map(Object.entries(z).filter(([k]) => k.startsWith("visio/media/")));
    // masters
    const mIndex = get("visio/masters/masters.xml");
    const mRels = relMap(get("visio/masters/_rels/masters.xml.rels"));
    if (mIndex)
      for (const m of Array.from(xml(mIndex).getElementsByTagName("*")).filter((e) => e.localName === "Master")) {
        const mid = m.getAttribute("ID") ?? "";
        masterNames.set(mid, m.getAttribute("NameU") ?? m.getAttribute("Name") ?? "");
        const relEl = Array.from(m.children).find((c) => c.localName === "Rel");
        const target = relEl && mRels.get(relEl.getAttribute("r:id") ?? "");
        const doc = target ? get(`visio/masters/${target}`) : null;
        if (doc) masters.set(mid, flatten(Array.from(xml(doc).getElementsByTagName("*")).filter((e) => e.localName === "Shape" && e.parentElement?.parentElement?.localName === "MasterContents").map(readShape)));
      }
    // pages
    const pIndex = get("visio/pages/pages.xml");
    const pRels = relMap(get("visio/pages/_rels/pages.xml.rels"));
    if (!pIndex) throw new Error("This .vsdx file has no pages.");
    for (const p of Array.from(xml(pIndex).getElementsByTagName("*")).filter((e) => e.localName === "Page")) {
      if (p.getAttribute("Background") === "1") continue;
      const relEl = Array.from(p.children).find((c) => c.localName === "Rel");
      const target = relEl && pRels.get(relEl.getAttribute("r:id") ?? "");
      const doc = target ? get(`visio/pages/${target}`) : null;
      if (!doc) continue;
      const sheet = Array.from(p.children).find((c) => c.localName === "PageSheet");
      const hCell = sheet && Array.from(sheet.children).find((c) => c.localName === "Cell" && c.getAttribute("N") === "PageHeight");
      const d = xml(doc);
      const root = Array.from(d.documentElement.children).find((c) => c.localName === "Shapes");
      const conns = Array.from(d.getElementsByTagName("*")).filter((e) => e.localName === "Connect");
      pages.push({
        name: p.getAttribute("NameU") ?? p.getAttribute("Name") ?? `Page ${pages.length + 1}`,
        height: num(hCell?.getAttribute("V") ?? undefined, 11),
        shapes: root ? kids(root, "Shape").map(readShape) : [],
        connects: conns.map((c) => ({ from: c.getAttribute("FromSheet") ?? "", cell: c.getAttribute("FromCell") ?? "", to: c.getAttribute("ToSheet") ?? "" })),
        rels: relMap(get(`visio/pages/_rels/${target}.rels`)),
      });
    }
  } else {
    // Visio 2003–2010 XML drawing (.vdx)
    const d = xml(new TextDecoder().decode(buf));
    if (d.getElementsByTagName("parsererror").length) throw new Error("This doesn't look like a Visio file.");
    const all = Array.from(d.getElementsByTagName("*"));
    for (const m of all.filter((e) => e.localName === "Master")) {
      const mid = m.getAttribute("ID") ?? "";
      masterNames.set(mid, m.getAttribute("NameU") ?? m.getAttribute("Name") ?? "");
      const sh = Array.from(m.children).find((c) => c.localName === "Shapes");
      if (sh) masters.set(mid, flatten(kids(sh, "Shape").map(readShape)));
    }
    for (const p of all.filter((e) => e.localName === "Page")) {
      if (p.getAttribute("Background") === "1") continue;
      const sheet = kid(p, "PageSheet");
      const props = sheet && kid(sheet, "PageProps");
      const ph = props && kid(props, "PageHeight");
      const sh = kid(p, "Shapes");
      const cs = kid(p, "Connects");
      pages.push({
        name: p.getAttribute("NameU") ?? p.getAttribute("Name") ?? `Page ${pages.length + 1}`,
        height: num(ph?.textContent ?? undefined, 11),
        shapes: sh ? kids(sh, "Shape").map(readShape) : [],
        connects: cs ? kids(cs, "Connect").map((c) => ({ from: c.getAttribute("FromSheet") ?? "", cell: c.getAttribute("FromCell") ?? "", to: c.getAttribute("ToSheet") ?? "" })) : [],
        rels: new Map(),
      });
    }
  }
  if (!pages.length) throw new Error("No pages found in this Visio file.");

  const items: Item[] = [];
  let offsetX = 0;
  for (const page of pages) {
    onProgress?.(`Reading ${page.name}…`);
    const H = page.height;
    const idMap = new Map<string, string>(); // visio id → item id
    const pageItems: Item[] = [];
    const lineEnds = new Map<string, { begin?: string; end?: string }>();
    for (const c of page.connects) {
      const e = lineEnds.get(c.from) ?? {};
      if (/^Begin/.test(c.cell)) e.begin = c.to;
      else if (/^End/.test(c.cell)) e.end = c.to;
      lineEnds.set(c.from, e);
    }

    // cell lookup with master inheritance
    const cellOf = (s: VShape, master: string | undefined, n: string) => {
      const own = s.cells.get(n);
      if (own !== undefined && own !== "" && !/^Themed|^Inh$/.test(own)) return own;
      const m = master ? masters.get(master) : undefined;
      if (!m) return undefined;
      const ms = (s.masterShape && m.get(s.masterShape)) || m.values().next().value;
      return ms?.cells.get(n);
    };

    const walk = async (list: VShape[], ox: number, oy: number, parentMaster?: string, group?: string) => {
      for (const s of list) {
        const master = s.master ?? parentMaster;
        const masterName = (master && masterNames.get(master)) || "";
        const g = (n: string, d = 0) => num(cellOf(s, master, n), d);
        const w = g("Width") * PX,
          h = g("Height") * PX;
        const is1D = s.cells.has("BeginX") || /connector|line|arrow$/i.test(masterName) || s.geo.length === 0 && s.cells.has("EndX");
        if (s.type === "Group" && s.shapes.length) {
          // children are positioned in the group's own coordinates (origin at its bottom-left)
          const left = g("PinX") - g("LocPinX"),
            bottom = g("PinY") - g("LocPinY");
          const gid = nid("vg");
          if (s.text) {
            const it = boxItem(s, master, masterName, ox, oy);
            if (it) pageItems.push({ ...it, g: gid });
          }
          await walk(s.shapes, ox + left, oy + bottom, master, gid);
          bump(report.imported, "groups");
          continue;
        }
        if (is1D && s.cells.has("BeginX")) {
          const bx = (ox + g("BeginX")) * PX,
            by = (H - (oy + g("BeginY"))) * PX,
            ex = (ox + g("EndX")) * PX,
            ey = (H - (oy + g("EndY"))) * PX;
          const ends = lineEnds.get(s.id);
          const beginArrow = g("BeginArrow") > 0,
            endArrow = g("EndArrow") > 0;
          const routeStyle = g("ShapeRouteStyle", 0);
          const it: Item = {
            id: nid("vl"),
            type: "line",
            z: 5,
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            color: color(cellOf(s, master, "LineColor")) ?? "ink",
            sw: Math.max(1, Math.round(g("LineWeight", 0.01) * PX)),
            from: { x: bx, y: by, ...(ends?.begin ? { ref: ends.begin } : {}) } as Item["from"],
            to: { x: ex, y: ey, ...(ends?.end ? { ref: ends.end } : {}) } as Item["to"],
            route: /connector/i.test(masterName) || s.geo.length > 2 ? "elbow" : routeStyle === 2 ? "curve" : "straight",
            arrows: beginArrow && endArrow ? "both" : beginArrow || endArrow ? "end" : "none",
            ...(s.text ? { text: s.text } : {}),
            ...(g("LinePattern", 1) > 1 ? { dash: true } : {}),
            ...(group ? { g: group } : {}),
          };
          // an arrow only at the start: flip the line so the arrow is at its end
          if (beginArrow && !endArrow) [it.from, it.to] = [it.to, it.from];
          pageItems.push(it);
          bump(report.imported, "connectors");
          continue;
        }
        if (s.type === "Foreign" && s.foreign) {
          const target = page.rels.get(s.foreign);
          const bytes = target && media.get(`visio/${target.replace(/^\.\.\//, "")}`);
          if (bytes && /\.(png|jpe?g|gif|bmp|webp)$/i.test(target!)) {
            try {
              const type = /png$/i.test(target!) ? "image/png" : /gif$/i.test(target!) ? "image/gif" : /webp$/i.test(target!) ? "image/webp" : "image/jpeg";
              const src = await uploader(new Blob([bytes as BlobPart], { type }));
              const x = (ox + g("PinX") - g("LocPinX")) * PX,
                y = (H - (oy + g("PinY") - g("LocPinY") + g("Height"))) * PX;
              pageItems.push({ id: nid("vi"), type: "image", z: 8, x, y, w, h, color: "#000000", src, ...(group ? { g: group } : {}) });
              bump(report.imported, "images");
            } catch {
              bump(report.skipped, "images that couldn't be saved");
            }
          } else bump(report.skipped, "embedded objects (not pictures)");
          continue;
        }
        if (w < 1 && h < 1) continue;
        const it = boxItem(s, master, masterName, ox, oy);
        if (!it) continue;
        idMap.set(s.id, it.id);
        pageItems.push(group ? { ...it, g: group } : it);
      }
    };

    /** A box-like shape (rectangle, process, decision…) or a free text label. */
    function boxItem(s: VShape, master: string | undefined, masterName: string, ox: number, oy: number): Item | null {
      const g = (n: string, d = 0) => num(cellOf(s, master, n), d);
      const w = g("Width") * PX,
        h = g("Height") * PX;
      const x = (ox + g("PinX") - g("LocPinX")) * PX,
        y = (H - (oy + g("PinY") - g("LocPinY") + g("Height"))) * PX;
      const fillPattern = cellOf(s, master, "FillPattern");
      const noFill = fillPattern === "0";
      const linePattern = cellOf(s, master, "LinePattern");
      const noLine = linePattern === "0";
      const geo = s.geo.length ? s.geo : (master && masters.get(master)?.values().next().value?.geo) || [];
      const fill = noFill ? undefined : color(cellOf(s, master, "FillForegnd")) ?? "#ffffff";
      const fs = Math.round(g("Character.Size", 0.1667) * 72 * (96 / 72)) || 16;
      const tc = color(cellOf(s, master, "Character.Color"));
      const rot = -g("Angle") * (180 / Math.PI);
      if (!fill && noLine) {
        if (!s.text) return null;
        bump(report.imported, "text");
        return { id: nid("vt"), type: "text", z: 10, x, y, w: Math.max(w, 40), h: Math.max(h, fs * 1.4), color: tc ?? "ink", fs, text: s.text, ta: "c", ...(rot ? { rot } : {}) };
      }
      bump(report.imported, "shapes");
      return {
        id: nid("vs"),
        type: "shape",
        shape: kindFor(masterName || s.nameU, geo),
        z: 10,
        x,
        y,
        w: Math.max(w, 8),
        h: Math.max(h, 8),
        color: fill ?? "#ffffff",
        ...(noFill ? { op: 0 } : {}),
        text: s.text,
        fs,
        ...(tc ? { tc } : {}),
        ...(noLine ? { sw: 0 } : { bc: color(cellOf(s, master, "LineColor")) ?? "#1d1d1f", sw: Math.max(1, Math.round(g("LineWeight", 0.01) * PX)) }),
        ...(rot ? { rot: Math.round(rot * 10) / 10 } : {}),
        ...(g("FlipX") ? { fh: true } : {}),
        ...(g("FlipY") ? { fv: true } : {}),
      };
    }

    await walk(page.shapes, 0, 0);
    // attach connector ends to the shapes they're glued to
    for (const it of pageItems) {
      if (it.type !== "line") continue;
      for (const k of ["from", "to"] as const) {
        const e = it[k] as { x: number; y: number; ref?: string };
        const target = e.ref && idMap.get(e.ref);
        it[k] = target ? { id: target } : { x: e.x, y: e.y };
      }
    }
    // lay pages side by side, each in a frame
    const boxes = pageItems.filter((i) => i.type !== "line");
    if (!boxes.length && !pageItems.length) continue;
    const minX = Math.min(...boxes.map((i) => i.x), ...pageItems.filter((i) => i.type === "line").flatMap((l) => [l.from, l.to].filter((e): e is { x: number; y: number } => !!e && "x" in e).map((e) => e.x)));
    const minY = Math.min(...boxes.map((i) => i.y), ...pageItems.filter((i) => i.type === "line").flatMap((l) => [l.from, l.to].filter((e): e is { x: number; y: number } => !!e && "y" in e).map((e) => e.y)));
    const maxX = Math.max(...boxes.map((i) => i.x + i.w), minX + 200);
    const maxY = Math.max(...boxes.map((i) => i.y + i.h), minY + 200);
    const dx = offsetX + 60 - minX,
      dy = 60 - minY;
    for (const it of pageItems) {
      if (it.type === "line") {
        for (const k of ["from", "to"] as const) {
          const e = it[k];
          if (e && "x" in e) it[k] = { x: e.x + dx, y: e.y + dy };
        }
      } else {
        it.x += dx;
        it.y += dy;
      }
    }
    if (pages.length > 1) items.push({ id: nid("vf"), type: "frame", z: 0, x: offsetX, y: 0, w: maxX - minX + 120, h: maxY - minY + 120, color: "#ffffff", text: page.name });
    items.push(...pageItems);
    offsetX += maxX - minX + 320;
  }
  if (!items.length) throw new Error("This Visio file has no shapes we could read.");
  if (report.imported.connectors) report.approximated.push("Connector bends are re-routed by Tackboard; their ends stay attached to the same shapes.");
  report.approximated.push("Visio stencil shapes are matched to the closest Tackboard shape.");
  return { name: file.name.replace(/\.(vsdx|vdx|xml)$/i, ""), items, report };
}

function relMap(xmlText: string | null) {
  const m = new Map<string, string>();
  if (!xmlText) return m;
  for (const r of Array.from(new DOMParser().parseFromString(xmlText, "application/xml").getElementsByTagName("*")).filter((e) => e.localName === "Relationship")) m.set(r.getAttribute("Id") ?? "", r.getAttribute("Target") ?? "");
  return m;
}
function flatten(list: VShape[]): Map<string, VShape> {
  const m = new Map<string, VShape>();
  const go = (l: VShape[]) => l.forEach((s) => (m.set(s.id, s), go(s.shapes)));
  go(list);
  return m;
}

/* =================== CSV =================== */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false;
  const t = text.replace(/^\uFEFF/, "");
  const delim = (t.split("\n")[0].match(/;/g)?.length ?? 0) > (t.split("\n")[0].match(/,/g)?.length ?? 0) ? ";" : t.split("\n")[0].includes("\t") && !t.split("\n")[0].includes(",") ? "\t" : ",";
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') (cell += '"'), i++;
        else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) row.push(cell), (cell = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

const NAMED: Record<string, string> = { yellow: "#ffe066", orange: "#ffb366", red: "#ff8787", pink: "#ff9ec4", purple: "#c9b6ff", violet: "#c9b6ff", blue: "#9fd3ff", "light blue": "#cfe3ff", cyan: "#99e9f2", teal: "#96f2d7", green: "#a8e6a1", "light green": "#d3f9d8", lime: "#d8f5a2", gray: "#e9ecef", grey: "#e9ecef", white: "#ffffff", black: "#495057" };

/** Sticky notes (and lines, when the export has them) from a CSV export. */
export function importCsv(text: string, name = "Imported notes"): ImportResult {
  const report: ImportResult["report"] = { imported: {}, approximated: [], skipped: {} };
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("This CSV file has no rows.");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: (string | RegExp)[]) => {
    for (const n of names) {
      const i = head.findIndex((h) => (typeof n === "string" ? h === n : n.test(h)));
      if (i >= 0) return i;
    }
    return -1;
  };
  const cText = col("text area 1", "text", "content", "body", "note", "sticky", "description", "title", "name", /text/);
  const cColor = col("fill color", "color", "colour", "background", /colou?r/);
  const cGroup = col("contained by", "group", "area", "frame", "section", "tag", "tags", "category", "column", "list");
  const cId = col("id");
  const cSrc = col("line source");
  const cDst = col("line destination");
  const cType = col("name", "shape library", "type");
  if (cText < 0) throw new Error("Couldn't find a column with the note text. The first row should be headers such as Text or Content.");

  const notes: { key: string; text: string; color: string; group: string }[] = [];
  const lines: [string, string, string][] = [];
  for (const r of rows.slice(1)) {
    const type = cType >= 0 ? (r[cType] ?? "").toLowerCase() : "";
    if (cSrc >= 0 && cDst >= 0 && r[cSrc] && r[cDst]) {
      lines.push([r[cSrc], r[cDst], (r[cText] ?? "").trim()]);
      continue;
    }
    if (/^(page|document)$/.test(type)) continue;
    const t = (r[cText] ?? "").trim();
    if (!t) {
      bump(report.skipped, "rows without text");
      continue;
    }
    const raw = cColor >= 0 ? (r[cColor] ?? "").trim().toLowerCase() : "";
    const c = /^#?[0-9a-f]{6}$/i.test(raw) ? (raw.startsWith("#") ? raw : `#${raw}`) : NAMED[raw] ?? "#ffe066";
    notes.push({ key: cId >= 0 ? r[cId] : String(notes.length), text: t, color: c, group: cGroup >= 0 ? (r[cGroup] ?? "").trim() : "" });
  }
  if (!notes.length) throw new Error("No notes with text were found in this CSV file.");

  // group names that are ids of other rows (Lucid's "Contained By") → use that row's text as the frame name
  const byKey = new Map(notes.map((n) => [n.key, n]));
  const containers = new Set(notes.map((n) => n.group).filter((g) => byKey.has(g)));
  const groups = new Map<string, typeof notes>();
  for (const n of notes) {
    if (containers.has(n.key)) continue;
    const g = n.group ? (byKey.get(n.group)?.text ?? n.group) : "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(n);
  }
  const items: Item[] = [];
  const ids = new Map<string, string>();
  const S = 180,
    GAP = 20,
    PER = 4;
  let x = 0;
  for (const [g, list] of groups) {
    const cols = Math.min(PER, list.length),
      rowsN = Math.ceil(list.length / PER);
    const w = cols * (S + GAP) + GAP,
      h = rowsN * (S + GAP) + GAP;
    if (g) items.push({ id: nid("cf"), type: "frame", z: 0, x, y: 0, w, h, color: "#ffffff", text: g }), bump(report.imported, "groups");
    list.forEach((n, i) => {
      const id = nid("cs");
      ids.set(n.key, id);
      items.push({ id, type: "sticky", z: 10, x: x + GAP + (i % PER) * (S + GAP), y: GAP + Math.floor(i / PER) * (S + GAP), w: S, h: S, color: n.color, text: n.text, fs: 16, fit: true });
      bump(report.imported, "sticky notes");
    });
    x += w + 120;
  }
  for (const [a, b, t] of lines) {
    const from = ids.get(a),
      to = ids.get(b);
    if (!from || !to) {
      bump(report.skipped, "lines to missing notes");
      continue;
    }
    items.push({ id: nid("cl"), type: "line", z: 5, x: 0, y: 0, w: 1, h: 1, color: "ink", from: { id: from }, to: { id: to }, route: "elbow", arrows: "end", ...(t ? { text: t } : {}) });
    bump(report.imported, "lines");
  }
  report.approximated.push("Notes are laid out in a grid (grouped by their area or frame); CSV exports don't include positions.");
  return { name, items, report };
}
