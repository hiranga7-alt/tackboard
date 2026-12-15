import { put } from "@vercel/blob";
import { currentUser } from "@/auth";
import { canEdit, getAccess } from "@/lib/access";
import { randomId } from "@/lib/id";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
const MAX = 4_000_000; // Vercel functions accept bodies up to ~4.5 MB

/** Stores an image for a board in Vercel Blob. Returns 501 when Blob isn't set up (the browser then embeds it). */
export async function POST(req: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return new Response("Image storage isn't configured", { status: 501 });
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const boardId = new URL(req.url).searchParams.get("board") || "";
  const { role } = await getAccess(boardId, user);
  if (!canEdit(role)) return new Response("You can't add images to this board", { status: 403 });

  const type = (req.headers.get("content-type") || "").split(";")[0];
  const ext = TYPES[type];
  if (!ext) return new Response("Only PNG, JPG, WebP or GIF images", { status: 415 });
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX) return new Response("Image is larger than 4 MB", { status: 413 });

  const blob = await put(`boards/${boardId}/${randomId(16)}.${ext}`, buf, { access: "public", contentType: type });
  return Response.json({ url: blob.url });
}
