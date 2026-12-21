import { Liveblocks } from "@liveblocks/node";
import { currentUser } from "@/auth";
import { sanitize } from "@/board/draw";
import { canComment, getAccess } from "@/lib/access";

let lb: Liveblocks | null = null;
type Json = Record<string, unknown>;

/**
 * Commenters can't write to the live board directly. Their comments and reactions come here,
 * are checked, and are written into the board's room on their behalf.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const secret = process.env.LIVEBLOCKS_SECRET_KEY;
  if (!secret) return new Response("Live editing isn't set up", { status: 500 });
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const { role } = await getAccess(id, user);
  if (!canComment(role)) return new Response("You can't comment on this board", { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { set?: unknown[]; remove?: unknown[] };
  const set = Array.isArray(body.set) ? sanitize(body.set.slice(0, 50)) : [];
  const remove = Array.isArray(body.remove) ? body.remove.filter((x): x is string => typeof x === "string").slice(0, 50) : [];
  lb ??= new Liveblocks({ secret });
  await lb.mutateStorage(`board:${id}`, ({ root }) => {
    const items = root.get("items") as unknown as { get(k: string): unknown; set(k: string, v: unknown): void; delete(k: string): void };
    for (const it of set) {
      const cur = items.get(it.id) as Json | undefined;
      if (it.type === "comment") {
        // new comments carry the commenter's name; replies keep their authors
        if (cur && cur.type !== "comment") continue;
        const next = JSON.parse(JSON.stringify({ ...it, author: cur ? cur.author : user.name ?? "Someone" }));
        items.set(it.id, next);
      } else if (cur) {
        // on anything else, only reactions may change
        const next: Json = { ...cur };
        if (it.reacts) next.reacts = JSON.parse(JSON.stringify(it.reacts));
        else delete next.reacts;
        items.set(it.id, next);
      }
    }
    for (const rid of remove) {
      const cur = items.get(rid) as Json | undefined;
      if (cur?.type === "comment" && (cur.author === user.name || role !== "commenter")) items.delete(rid);
    }
  });
  return Response.json({ ok: true });
}
