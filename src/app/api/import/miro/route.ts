import { currentUser } from "@/auth";
import { canEdit, getAccess } from "@/lib/access";
import { put } from "@vercel/blob";
import { randomId } from "@/lib/id";
import { embedImage, importMiroBoard, MiroError, type ImageSaver } from "@/lib/miro";

export const maxDuration = 60;

/**
 * Reads a Miro board through Miro's REST API and returns it as Tackboard items.
 * The access token is used for this request only and is never stored.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const { board, token, target, raw } = (await req.json().catch(() => ({}))) as { board?: string; token?: string; target?: string; raw?: boolean };
  if (!board || !token || !target) return new Response("Board link and access token are required", { status: 400 });
  const { role } = await getAccess(target, user);
  if (!canEdit(role)) return new Response("You can't add to this board", { status: 403 });
  try {
    const save: ImageSaver = process.env.BLOB_READ_WRITE_TOKEN
      ? async (buf, type) => {
          const ext = type.split("/")[1].replace("jpeg", "jpg").replace("svg+xml", "svg");
          return (await put(`boards/${target}/miro-${randomId(12)}.${ext}`, buf, { access: "public", contentType: type })).url;
        }
      : embedImage;
    return Response.json(await importMiroBoard(board, token, save, { raw: !!raw }));
  } catch (e) {
    if (e instanceof MiroError) return new Response(e.message, { status: e.status });
    return new Response("Couldn't reach Miro. Try again in a moment.", { status: 502 });
  }
}
