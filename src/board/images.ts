/** Turns an image blob into a `src` the board can store (a hosted URL or a data URL). */
export type Uploader = (blob: Blob) => Promise<string>;

const canvasBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't read image"))), type, q));

export async function imageSize(blob: Blob) {
  const bmp = await createImageBitmap(blob);
  const s = { w: bmp.width, h: bmp.height };
  bmp.close();
  return s;
}

/** Downscales big images so uploads stay small (long side ≤ maxSide). */
export async function prepareImage(file: Blob, maxSide = 2000): Promise<{ blob: Blob; w: number; h: number }> {
  if (!file.type.startsWith("image/")) throw new Error("That file isn't an image.");
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * s),
    h = Math.round(bmp.height * s);
  if (s === 1 && file.size < 1_500_000 && /^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
    bmp.close();
    return { blob: file, w, h };
  }
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  let blob = await canvasBlob(c, file.type === "image/png" ? "image/png" : "image/jpeg", 0.88);
  if (blob.size > 2_500_000) blob = await canvasBlob(c, "image/jpeg", 0.85);
  return { blob, w, h };
}

/** Compresses to a data URL under `maxBytes` (used when there's no file storage, e.g. the demo board). */
export async function toDataURL(blob: Blob, maxBytes = 300_000): Promise<string> {
  const bmp = await createImageBitmap(blob);
  let side = Math.min(1400, Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  for (let i = 0; i < 6; i++) {
    const s = side / Math.max(bmp.width, bmp.height);
    c.width = Math.max(1, Math.round(bmp.width * s));
    c.height = Math.max(1, Math.round(bmp.height * s));
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL("image/jpeg", 0.8);
    if (url.length * 0.75 <= maxBytes || side < 300) {
      bmp.close();
      return url;
    }
    side *= 0.75;
  }
  bmp.close();
  return c.toDataURL("image/jpeg", 0.6);
}

export const dataUrlUploader: Uploader = (b) => toDataURL(b);

/** Uploads to /api/upload (Vercel Blob); falls back to a data URL if storage isn't configured. */
export function serverUploader(boardId: string): Uploader {
  let noStorage = false;
  return async (blob) => {
    if (!noStorage) {
      const res = await fetch(`/api/upload?board=${encodeURIComponent(boardId)}`, { method: "POST", body: blob, headers: { "Content-Type": blob.type || "image/png" } });
      if (res.ok) return ((await res.json()) as { url: string }).url;
      if (res.status !== 501) throw new Error((await res.text()) || "Upload failed");
      noStorage = true;
    }
    return toDataURL(blob);
  };
}
