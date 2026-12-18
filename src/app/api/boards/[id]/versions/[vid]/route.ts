import { and, eq } from "drizzle-orm";
import { currentUser } from "@/auth";
import { getAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { boardVersions } from "@/lib/schema";

/** Returns the items of one saved version. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; vid: string }> }) {
  const { id, vid } = await params;
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const { role } = await getAccess(id, user);
  if (!role) return new Response("No access", { status: 403 });
  const [v] = await db().select().from(boardVersions).where(and(eq(boardVersions.id, vid), eq(boardVersions.boardId, id))).limit(1);
  if (!v) return new Response("Version not found", { status: 404 });
  return Response.json({ items: v.items });
}
