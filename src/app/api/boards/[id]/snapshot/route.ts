import { desc, eq } from "drizzle-orm";
import { currentUser } from "@/auth";
import { canEdit, getAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { boardVersions, boards } from "@/lib/schema";
import { randomId } from "@/lib/id";
import { logEdit } from "@/lib/notify";

const MAX_BYTES = 5_000_000;

/** Editors' browsers save a copy of the board here every few seconds while it changes. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const { board, role } = await getAccess(id, user);
  if (!board || !canEdit(role)) return new Response("Read-only", { status: 403 });

  const text = await req.text();
  if (text.length > MAX_BYTES) return new Response("Board too large to snapshot", { status: 413 });
  let items: unknown;
  try {
    items = JSON.parse(text).items;
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  if (!Array.isArray(items)) return new Response("items must be an array", { status: 400 });

  await db().update(boards).set({ snapshot: items, updatedAt: new Date() }).where(eq(boards.id, id));
  // keep an automatic version at most every 10 minutes
  const [last] = await db().select({ createdAt: boardVersions.createdAt }).from(boardVersions).where(eq(boardVersions.boardId, id)).orderBy(desc(boardVersions.createdAt)).limit(1);
  if (items.length && (!last || Date.now() - last.createdAt.getTime() > 10 * 60_000)) {
    await db().insert(boardVersions).values({ id: randomId(14), boardId: id, items, count: items.length });
  }
  await logEdit(board, { id: user.id, name: user.name ?? "Someone" }, new URL(req.url).origin);
  return new Response(null, { status: 204 });
}
