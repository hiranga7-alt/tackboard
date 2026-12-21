/**
 * Writes a board as a Visio drawing (.vsdx): shapes with their text, fill, border and rotation;
 * connectors glued to the shapes they join; pictures. Opens in Visio, Lucidchart and draw.io.
 */
import { strToU8, zipSync } from "fflate";
import { lineGeom, type Getter } from "./draw";
import type { Item, ShapeKind } from "./types";

const IN = 96; // pixels per inch
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (v: number) => String(Math.round(v * 10000) / 10000);
const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve"';

/** Polygon outlines (0–1 across the box, y down) for shapes Visio has no built-in geometry for. */
const POLY: Partial<Record<ShapeKind, [number, number][]>> = {
  diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  triangle: [[0.5, 0], [1, 1], [0, 1]],
  hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  pentagon: [[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]],
  octagon: [[0.3, 0], [0.7, 0], [1, 0.3], [1, 0.7], [0.7, 1], [0.3, 1], [0, 0.7], [0, 0.3]],
  parallelogram: [[0.2, 0], [1, 0], [0.8, 1], [0, 1]],
  trapezoid: [[0.2, 0], [0.8, 0], [1, 1], [0, 1]],
  chevron: [[0, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0, 1], [0.25, 0.5]],
  arrow: [[0, 0.25], [0.6, 0.25], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.75], [0, 0.75]],
  cross: [[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]],
  star: Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5,
      r = i % 2 ? 0.2 : 0.5;
    return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)] as [number, number];
  }),
};
const hex = (c: string | undefined, d: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : c === "ink" ? "#1D1D1F" : d);

export async function exportVisio(items: Item[], get: Getter, name: string): Promise<Blob> {
  const boxes = items.filter((i) => i.type !== "line");
  if (!boxes.length) throw new Error("Nothing to export.");
  const minX = Math.min(...boxes.map((i) => i.x)) - 40,
    minY = Math.min(...boxes.map((i) => i.y)) - 40,
    maxX = Math.max(...boxes.map((i) => i.x + i.w)) + 40,
    maxY = Math.max(...boxes.map((i) => i.y + i.h)) + 40;
  const pw = (maxX - minX) / IN,
    ph = (maxY - minY) / IN;
  const X = (x: number) => (x - minX) / IN;
  const Y = (y: number) => ph - (y - minY) / IN; // Visio's y goes up
  const ids = new Map<string, number>();
  let next = 1;
  const shapes: string[] = [];
  const connects: string[] = [];
  const media: { name: string; bytes: Uint8Array; type: string }[] = [];
  const rels: string[] = [];

  for (const it of [...boxes].sort((a, b) => a.z - b.z)) {
    const id = next++;
    ids.set(it.id, id);
    const w = it.w / IN,
      h = it.h / IN;
    const pin = `<Cell N="PinX" V="${num(X(it.x + it.w / 2))}"/><Cell N="PinY" V="${num(Y(it.y + it.h / 2))}"/><Cell N="Width" V="${num(w)}"/><Cell N="Height" V="${num(h)}"/><Cell N="LocPinX" V="${num(w / 2)}" F="Width*0.5"/><Cell N="LocPinY" V="${num(h / 2)}" F="Height*0.5"/>${it.rot ? `<Cell N="Angle" V="${num((-it.rot * Math.PI) / 180)}"/>` : ""}${it.fh ? '<Cell N="FlipX" V="1"/>' : ""}${it.fv ? '<Cell N="FlipY" V="1"/>' : ""}`;
    const text = (it.text ?? "").trim();
    const fs = ((it.fs ?? 16) * 0.75) / 72; // px → pt → inches
    const tc = hex(it.tc, "#1D1D1F");
    const textXml = text ? `<Section N="Character"><Row IX="0"><Cell N="Size" V="${num(fs)}" U="PT"/><Cell N="Color" V="${tc}"/></Row></Section><Text>${esc(text)}</Text>` : "";
    if (it.type === "image" && it.src) {
      try {
        const res = await fetch(it.src);
        const blob = await res.blob();
        const ext = /png/.test(blob.type) ? "png" : /gif/.test(blob.type) ? "gif" : "jpeg";
        const mname = `image${media.length + 1}.${ext === "jpeg" ? "jpg" : ext}`;
        media.push({ name: mname, bytes: new Uint8Array(await blob.arrayBuffer()), type: ext });
        const rid = `rId${rels.length + 1}`;
        rels.push(`<Relationship Id="${rid}" Type="http://schemas.microsoft.com/visio/2010/relationships/image" Target="../media/${mname}"/>`);
        shapes.push(`<Shape ID="${id}" NameU="Picture" Type="Foreign">${pin}<Cell N="ImgWidth" V="${num(w)}"/><Cell N="ImgHeight" V="${num(h)}"/><ForeignData ForeignType="Bitmap" CompressionType="${ext.toUpperCase() === "JPEG" ? "JPEG" : ext.toUpperCase()}"><Rel r:id="${rid}"/></ForeignData></Shape>`);
        continue;
      } catch {
        // can't read the picture (another site): fall through to a placeholder box
      }
    }
    const kind: ShapeKind = it.type === "ellipse" ? "ellipse" : it.type === "shape" ? (it.shape ?? "rect") : "rect";
    const transparent = it.type === "text" || it.type === "frame" || it.type === "icon" || it.color === "none" || it.op === 0;
    const fill = transparent ? `<Cell N="FillPattern" V="${it.type === "frame" ? 1 : 0}"/>${it.type === "frame" ? '<Cell N="FillForegnd" V="#FFFFFF"/>' : ""}` : `<Cell N="FillForegnd" V="${hex(it.color, "#FFFFFF")}"/><Cell N="FillPattern" V="1"/>`;
    const noLine = it.type === "text" || it.type === "sticky" || it.type === "icon" || it.sw === 0;
    const line = noLine ? '<Cell N="LinePattern" V="0"/>' : `<Cell N="LineColor" V="${hex(it.bc, "#1D1D1F")}"/><Cell N="LineWeight" V="${num((it.sw ?? 1.5) / IN)}"/>${it.bs === "dashed" ? '<Cell N="LinePattern" V="2"/>' : it.bs === "dotted" ? '<Cell N="LinePattern" V="3"/>' : ""}`;
    let geo: string;
    if (kind === "ellipse") geo = `<Section N="Geometry" IX="0"><Row T="Ellipse" IX="1"><Cell N="X" V="${num(w / 2)}" F="Width*0.5"/><Cell N="Y" V="${num(h / 2)}" F="Height*0.5"/><Cell N="A" V="${num(w)}" F="Width*1"/><Cell N="B" V="${num(h / 2)}" F="Height*0.5"/><Cell N="C" V="${num(w / 2)}" F="Width*0.5"/><Cell N="D" V="${num(h)}" F="Height*1"/></Row></Section>`;
    else {
      const pts = POLY[kind] ?? [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      // our outlines are y-down; Visio geometry is y-up from the bottom-left
      const rows = pts.map(([px, py], i) => `<Row T="${i ? "LineTo" : "MoveTo"}" IX="${i + 1}"><Cell N="X" V="${num(px * w)}" F="Width*${num(px)}"/><Cell N="Y" V="${num((1 - py) * h)}" F="Height*${num(1 - py)}"/></Row>`);
      rows.push(`<Row T="LineTo" IX="${pts.length + 1}"><Cell N="X" V="${num(pts[0][0] * w)}" F="Geometry1.X1"/><Cell N="Y" V="${num((1 - pts[0][1]) * h)}" F="Geometry1.Y1"/></Row>`);
      geo = `<Section N="Geometry" IX="0">${rows.join("")}</Section>`;
    }
    const round = kind === "round" || it.type === "sticky" ? `<Cell N="Rounding" V="${num(Math.min(w, h) * (kind === "round" ? 0.15 : 0.02))}"/>` : "";
    const valign = it.type === "frame" ? '<Cell N="VerticalAlign" V="0"/>' : "";
    // custom data fields become Visio shape data
    const props = it.data && Object.keys(it.data).length ? `<Section N="Property">${Object.entries(it.data).map(([k, v], i) => `<Row N="${esc(`Prop${i + 1}`)}"><Cell N="Label" V="${esc(k)}"/><Cell N="Value" V="${esc(v)}" U="STR"/></Row>`).join("")}</Section>` : "";
    const label = it.type === "icon" ? `[${it.icon ?? "icon"}] ${text}` : text;
    const tx = label !== text ? `<Section N="Character"><Row IX="0"><Cell N="Size" V="${num(fs)}" U="PT"/></Row></Section><Text>${esc(label)}</Text>` : textXml;
    shapes.push(`<Shape ID="${id}" NameU="${esc(kind)}" Type="Shape">${pin}${fill}${line}${round}${valign}${geo}${props}${tx}</Shape>`);
  }

  for (const l of items.filter((i) => i.type === "line")) {
    const pts = lineGeom(l, get).pts;
    if (pts.length < 2) continue;
    const id = next++;
    const b = pts[0],
      e = pts[pts.length - 1];
    const bx = X(b.x),
      by = Y(b.y),
      ex = X(e.x),
      ey = Y(e.y);
    const lx = Math.min(...pts.map((p) => X(p.x))),
      ly = Math.min(...pts.map((p) => Y(p.y)));
    const w = Math.max(...pts.map((p) => X(p.x))) - lx || 0.01,
      h = Math.max(...pts.map((p) => Y(p.y))) - ly || 0.01;
    // the line's path, local to its own box (Visio geometry for 1-D shapes)
    const rows = pts.map((p, i) => `<Row T="${i ? "LineTo" : "MoveTo"}" IX="${i + 1}"><Cell N="X" V="${num(X(p.x) - lx)}"/><Cell N="Y" V="${num(Y(p.y) - ly)}"/></Row>`).join("");
    const arrows = l.arrows ?? "end";
    shapes.push(
      `<Shape ID="${id}" NameU="Dynamic connector" Type="Shape"><Cell N="ObjType" V="2"/><Cell N="BeginX" V="${num(bx)}"/><Cell N="BeginY" V="${num(by)}"/><Cell N="EndX" V="${num(ex)}"/><Cell N="EndY" V="${num(ey)}"/><Cell N="PinX" V="${num(lx + w / 2)}"/><Cell N="PinY" V="${num(ly + h / 2)}"/><Cell N="Width" V="${num(w)}"/><Cell N="Height" V="${num(h)}"/><Cell N="LocPinX" V="${num(w / 2)}"/><Cell N="LocPinY" V="${num(h / 2)}"/><Cell N="LineColor" V="${hex(l.color, "#1D1D1F")}"/><Cell N="LineWeight" V="${num((l.sw ?? 2) / IN)}"/>${l.dash ? '<Cell N="LinePattern" V="2"/>' : ""}<Cell N="EndArrow" V="${arrows === "none" ? 0 : 4}"/><Cell N="BeginArrow" V="${arrows === "both" ? 4 : 0}"/><Cell N="ShapeRouteStyle" V="${l.route === "elbow" ? 16 : 0}"/><Section N="Geometry" IX="0"><Cell N="NoFill" V="1"/>${rows}</Section>${l.text ? `<Text>${esc(l.text)}</Text>` : ""}</Shape>`,
    );
    for (const [end, cell] of [
      [l.from, "BeginX"],
      [l.to, "EndX"],
    ] as const) {
      if (end && "id" in end && ids.has(end.id)) connects.push(`<Connect FromSheet="${id}" FromCell="${cell}" FromPart="${cell === "BeginX" ? 9 : 12}" ToSheet="${ids.get(end.id)}" ToCell="PinX" ToPart="3"/>`);
    }
  }

  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/><Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/><Override PartName="/visio/pages/page1.xml" ContentType="application/vnd.ms-visio.page+xml"/><Override PartName="/visio/windows.xml" ContentType="application/vnd.ms-visio.windows+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/document" Target="visio/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
    ),
    "docProps/core.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(name)}</dc:title><dc:creator>Tackboard</dc:creator></cp:coreProperties>`),
    "docProps/app.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Tackboard</Application></Properties>`),
    "visio/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><VisioDocument ${NS}><DocumentSettings/><Colors/><FaceNames/><StyleSheets/></VisioDocument>`),
    "visio/_rels/document.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/pages" Target="pages/pages.xml"/><Relationship Id="rId2" Type="http://schemas.microsoft.com/visio/2010/relationships/windows" Target="windows.xml"/></Relationships>`,
    ),
    "visio/windows.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Windows ${NS}><Window ID="0" WindowType="Drawing" WindowState="1073741824" Page="0"/></Windows>`),
    "visio/pages/pages.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Pages ${NS}><Page ID="0" NameU="${esc(name)}" Name="${esc(name)}"><PageSheet><Cell N="PageWidth" V="${num(pw)}"/><Cell N="PageHeight" V="${num(ph)}"/><Cell N="DrawingScale" V="1"/><Cell N="PageScale" V="1"/></PageSheet><Rel r:id="rId1"/></Page></Pages>`),
    "visio/pages/_rels/pages.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/page" Target="page1.xml"/></Relationships>`),
    "visio/pages/page1.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><PageContents ${NS}><Shapes>${shapes.join("")}</Shapes>${connects.length ? `<Connects>${connects.join("")}</Connects>` : ""}</PageContents>`),
  };
  if (rels.length) files["visio/pages/_rels/page1.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`);
  for (const m of media) files[`visio/media/${m.name}`] = m.bytes;
  return new Blob([zipSync(files) as BlobPart], { type: "application/vnd.ms-visio.drawing" });
}
