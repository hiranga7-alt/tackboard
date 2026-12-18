import { and, desc, eq, isNull, lt } from "drizzle-orm";
import { currentUser } from "@/auth";
import { canEdit, getAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { randomId } from "@/lib/id";
import { boardVersions, boards } from "@/lib/schema";

type Ctx = { params: Promise<{ id: string }> };

/** Lists a board's saved versions (newest first). */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const { role } = await getAccess(id, user);
  if (!role) return new Response("No access", { status: 403 });
  const rows = await db()
    .select({ id: boardVersions.id, name: boardVersions.name, count: boardVersions.count, createdAt: boardVersions.createdAt })
    .from(boardVersions)
    .where(eq(boardVersions.boardId, id))
    .orderBy(desc(boardVersions.createdAt))
    .limit(200);
  return Response.json(rows.map((r) => ({ id: r.id, name: r.name ?? undefined, count: r.count, at: r.createdAt.getTime() })));
}

/** Saves the board's current snapshot as a named version. */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const { board, role } = await getAccess(id, user);
  if (!board || !canEdit(role)) return new Response("Read-only", { status: 403 });
  const { name, items } = (await req.json().catch(() => ({}))) as { name?: string; items?: unknown[] };
  const snap = Array.isArray(items) ? items : (board.snapshot ?? []);
  await db().insert(boardVersions).values({ id: randomId(14), boardId: id, name: String(name || "Saved version").slice(0, 120), items: snap, count: snap.length });
  // keep at most 200 automatic versions per board
  const old = await db().select({ createdAt: boardVersions.createdAt }).from(boardVersions).where(and(eq(boardVersions.boardId, id), isNull(boardVersions.name))).orderBy(desc(boardVersions.createdAt)).offset(200).limit(1);
  if (old[0]) await db().delete(boardVersions).where(and(eq(boardVersions.boardId, id), isNull(boardVersions.name), lt(boardVersions.createdAt, old[0].createdAt)));
  void boards;
  return Response.json({ ok: true }, { status: 201 });
}
