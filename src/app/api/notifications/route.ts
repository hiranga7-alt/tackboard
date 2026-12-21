import { and, desc, eq, isNull } from "drizzle-orm";
import { currentUser } from "@/auth";
import { db } from "@/lib/db";
import { boards, notifications } from "@/lib/schema";

/** The signed-in person's notifications, newest first. */
export async function GET() {
  const user = await currentUser();
  if (!user?.email) return Response.json([]);
  const rows = await db()
    .select({ id: notifications.id, kind: notifications.kind, actor: notifications.actor, text: notifications.text, at: notifications.createdAt, readAt: notifications.readAt, boardId: notifications.boardId, board: boards.name })
    .from(notifications)
    .leftJoin(boards, eq(boards.id, notifications.boardId))
    .where(eq(notifications.email, user.email.toLowerCase()))
    .orderBy(desc(notifications.createdAt))
    .limit(50);
  return Response.json(rows.map((r) => ({ ...r, at: r.at.getTime(), read: !!r.readAt })));
}

/** Marks all as read. */
export async function POST() {
  const user = await currentUser();
  if (!user?.email) return new Response(null, { status: 204 });
  await db().update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.email, user.email.toLowerCase()), isNull(notifications.readAt)));
  return new Response(null, { status: 204 });
}
