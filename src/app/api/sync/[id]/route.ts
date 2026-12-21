import { and, eq } from "drizzle-orm";
import { sanitize } from "@/board/draw";
import { db } from "@/lib/db";
import { boards } from "@/lib/schema";
import { userFromToken } from "@/lib/tokens";

/** Downloads one of your web boards into the desktop app. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await userFromToken(req);
  if (!u) return new Response("Invalid or revoked token", { status: 401 });
  const { id } = await params;
  const [b] = await db().select().from(boards).where(and(eq(boards.id, id), eq(boards.ownerId, u.id))).limit(1);
  if (!b) return new Response("Not found", { status: 404 });
  let items: unknown[] = [];
  try {
    items = sanitize(b.snapshot ?? []);
  } catch {}
  return Response.json({ id: b.id, name: b.name, items, updatedAt: b.updatedAt.toISOString() });
}
