import { drawItem, loadImages, union, type Getter } from "./draw";
import { LIGHT_THEME, type Item } from "./types";

export type ExportFormat = "png" | "jpg" | "pdf" | "json";

const MAX_SIDE = 8000; // browsers refuse very large canvases
const PAD = 40;

function safeName(name: string) {
  return (name.replace(/[^\p{L}\p{N} _.-]+/gu, "").trim() || "board").slice(0, 80);
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Renders items onto an offscreen canvas at `scale` × (2 = crisp on retina and in print). */
export function renderImage(items: Item[], get: Getter, scale = 2, background: string | null = "#ffffff") {
  const u = union(items, get);
  if (!u) throw new Error("Nothing to export.");
  const w = u.w + PAD * 2,
    h = u.h + PAD * 2;
  const s = Math.min(scale, MAX_SIDE / w, MAX_SIDE / h);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * s));
  canvas.height = Math.max(1, Math.round(h * s));
  const ctx = canvas.getContext("2d")!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(s, 0, 0, s, (PAD - u.x) * s, (PAD - u.y) * s);
  const font = getComputedStyle(document.body).fontFamily || LIGHT_THEME.font;
  const theme = { ...LIGHT_THEME, font };
  for (const it of [...items].sort((a, b) => a.z - b.z)) drawItem(ctx, it, get, theme, 10);
  return { canvas, width: w, height: h };
}

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Export failed"))), type, q));

export async function exportBoard(format: ExportFormat, items: Item[], get: Getter, boardName: string) {
  const name = safeName(boardName);
  if (format === "json") {
    const blob = new Blob([JSON.stringify({ app: "tackboard", version: 2, name: boardName, items }, null, 1)], { type: "application/json" });
    return download(blob, `${name}.json`);
  }
  await document.fonts?.ready;
  await loadImages(items);
  if (format === "png") {
    const { canvas } = renderImage(items, get, 2, null);
    return download(await toBlob(canvas, "image/png"), `${name}.png`);
  }
  if (format === "jpg") {
    const { canvas } = renderImage(items, get, 2, "#ffffff");
    return download(await toBlob(canvas, "image/jpeg", 0.92), `${name}.jpg`);
  }
  // PDF: one page sized to the board, with the image placed at full resolution
  const { canvas, width, height } = renderImage(items, get, 2, "#ffffff");
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: width >= height ? "landscape" : "portrait", unit: "pt", format: [width * 0.75, height * 0.75], compress: true });
  doc.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, width * 0.75, height * 0.75);
  doc.setProperties({ title: boardName, creator: "Tackboard" });
  download(doc.output("blob"), `${name}.pdf`);
}
