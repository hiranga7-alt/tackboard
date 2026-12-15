import { strFromU8, unzipSync } from "fflate";
import { prepareImage, type Uploader } from "./images";
import type { Item } from "./types";

const IMG = /\.(png|jpe?g|gif|webp)$/i;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

export type RtbResult = { name: string; items: Item[]; images: number; encrypted: boolean };

/**
 * Reads a Miro `.rtb` backup. These are zip archives; the board layout (canvas.json)
 * is encrypted by Miro, so what can be recovered is the board name and its embedded images.
 */
export async function importRtb(file: File, upload: Uploader, progress?: (done: number, total: number) => void): Promise<RtbResult> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error("This doesn't look like a Miro backup: .rtb files are zip archives, and this one couldn't be opened.");
  }
  const json = (n: string) => {
    try {
      return files[n] ? JSON.parse(strFromU8(files[n])) : null;
    } catch {
      return null;
    }
  };
  const meta = json("meta.json") as { encryptionVersion?: string } | null;
  const board = json("board.json") as { name?: string } | null;
  if (!meta && !board) throw new Error("This zip has no Miro board inside (missing board.json and meta.json).");
  const name = (board?.name || file.name.replace(/\.rtb$/i, "")).slice(0, 120);
  const encrypted = !!meta?.encryptionVersion || json("canvas.json") === null;

  const names = Object.keys(files).filter((n) => IMG.test(n) && !n.startsWith("__MACOSX"));
  const items: Item[] = [];
  const CELL = 520,
    GAP = 40,
    cols = Math.max(1, Math.ceil(Math.sqrt(names.length)));
  let x = 0,
    y = 0,
    rowH = 0,
    z = 10,
    done = 0;
  for (const [i, n] of names.entries()) {
    const ext = n.split(".").pop()!.toLowerCase();
    try {
      const raw = new Blob([files[n] as BlobPart], { type: MIME[ext] || "image/png" });
      const { blob, w, h } = await prepareImage(raw);
      const src = await upload(blob);
      const s = Math.min(1, (CELL - GAP) / Math.max(w, h));
      items.push({ id: `rtb-${i}`, type: "image", z: z++, x, y, w: Math.round(w * s), h: Math.round(h * s), color: "none", src });
      rowH = Math.max(rowH, h * s);
    } catch {
      // skip images the browser can't decode
    }
    progress?.(++done, names.length);
    if ((i + 1) % cols === 0) {
      x = 0;
      y += rowH + GAP;
      rowH = 0;
    } else x += CELL;
  }
  const contentW = Math.min(names.length, cols) * CELL;
  const contentH = y + rowH;
  const note = encrypted
    ? `Imported from a Miro backup. Miro encrypts the board layout inside .rtb files, so only its ${items.length} image${items.length === 1 ? "" : "s"} could be brought in. Use "Import from Miro" with a board link to bring in stickies, shapes and connectors.`
    : `Imported ${items.length} images from a Miro backup.`;
  const head: Item[] = [
    { id: "rtb-frame", type: "frame", z: 0, x: -40, y: -140, w: Math.max(contentW, 700) + 40, h: contentH + 180, text: name, color: "#ffffff" },
    { id: "rtb-title", type: "text", z: z++, x: 0, y: -110, w: Math.max(contentW, 660) - GAP, h: 44, text: name, color: "ink", fs: 28 },
    { id: "rtb-note", type: "text", z: z++, x: 0, y: -60, w: Math.max(contentW, 660) - GAP, h: 44, text: note, color: "#8a8a8f", fs: 14 },
  ];
  return { name, items: [...head, ...items], images: items.length, encrypted };
}
