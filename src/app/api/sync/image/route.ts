import { put } from "@vercel/blob";
import { randomId } from "@/lib/id";
import { userFromToken } from "@/lib/tokens";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** Pictures on uploaded desktop boards are stored here (needs Vercel Blob). */
export async function POST(req: Request) {
  const u = await userFromToken(req);
  if (!u) return new Response("Invalid or revoked token", { status: 401 });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return new Response("Image storage isn't configured", { status: 501 });
  const type = (req.headers.get("content-type") ?? "").split(";")[0];
  const ext = TYPES[type];
  if (!ext) return new Response("Unsupported image type", { status: 415 });
  const buf = await req.arrayBuffer();
  if (buf.byteLength > 15_000_000) return new Response("Image too large", { status: 413 });
  const blob = await put(`sync/${u.id}/${randomId(16)}.${ext}`, buf, { access: "public", contentType: type });
  return Response.json({ url: blob.url });
}
