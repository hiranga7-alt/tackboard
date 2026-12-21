import { Liveblocks } from "@liveblocks/node";
import { currentUser } from "@/auth";
import { canEdit, getAccess } from "@/lib/access";
import { colorFor } from "@/lib/colors";

let lb: Liveblocks | null = null;

/**
 * Liveblocks calls this before a browser joins a board's room.
 * Access comes from our own database: editors get write access, viewers read-only.
 */
export async function POST(req: Request) {
  const secret = process.env.LIVEBLOCKS_SECRET_KEY;
  if (!secret) return new Response("LIVEBLOCKS_SECRET_KEY is not set", { status: 500 });
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });

  const { room } = (await req.json().catch(() => ({}))) as { room?: string };
  const boardId = room?.startsWith("board:") ? room.slice(6) : null;
  if (!boardId) return new Response("Unknown room", { status: 400 });

  const { role } = await getAccess(boardId, user);
  if (!role) return new Response("No access to this board", { status: 403 });

  lb ??= new Liveblocks({ secret });
  const session = lb.prepareSession(user.id, {
    userInfo: { name: user.name, color: colorFor(user.id), avatar: user.image ?? undefined },
  });
  // editors write everything; commenters and viewers read the board and share their cursor
  // (commenters' comments are written by /api/boards/[id]/comments after a permission check)
  session.allow(room!, canEdit(role) ? ["*:write"] : ["room:read", "room:presence:write"]);
  const { status, body } = await session.authorize();
  return new Response(body, { status, headers: { "Content-Type": "application/json" } });
}
