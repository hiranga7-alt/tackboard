import { eq } from "drizzle-orm";
import { currentUser } from "@/auth";
import { canComment, getAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { logActivity, notifyPeople, postWebhook } from "@/lib/notify";
import { boardMembers, users } from "@/lib/schema";

/** A comment was added or someone was @mentioned: tell the right people. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const { board, role } = await getAccess(id, user);
  if (!board || !canComment(role)) return new Response("No access", { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { kind?: string; emails?: unknown; text?: unknown };
  const text = String(body.text ?? "").slice(0, 1000);
  const origin = new URL(req.url).origin;
  const url = `${origin}/b/${id}`;
  const name = user.name ?? "Someone";
  if (body.kind === "mention") {
    // only people who can open the board can be notified
    const members = await db().select({ email: boardMembers.email }).from(boardMembers).where(eq(boardMembers.boardId, id));
    const [owner] = await db().select({ email: users.email }).from(users).where(eq(users.id, board.ownerId));
    const allowed = new Set([...members.map((m) => m.email.toLowerCase()), owner?.email?.toLowerCase()].filter(Boolean) as string[]);
    const emails = (Array.isArray(body.emails) ? body.emails : []).map((e) => String(e).toLowerCase()).filter((e) => allowed.has(e) && e !== user.email?.toLowerCase());
    const n = await notifyPeople(emails, { boardId: id, kind: "mention", actor: name, text: `${name} mentioned you on “${board.name}”: ${text}`, subject: `${name} mentioned you on “${board.name}”`, url });
    await logActivity(id, { id: user.id, name }, "mention", `mentioned ${emails.length} ${emails.length === 1 ? "person" : "people"}`);
    await postWebhook(board, `💬 ${name} mentioned someone on “${board.name}”: ${text}`, origin);
    return Response.json({ notified: n });
  }
  if (body.kind === "comment") {
    await logActivity(id, { id: user.id, name }, "comment", `commented: ${text}`);
    await postWebhook(board, `💬 ${name} commented on “${board.name}”: ${text}`, origin);
    // let the owner know about comments from other people
    if (board.ownerId !== user.id) {
      const [owner] = await db().select({ email: users.email }).from(users).where(eq(users.id, board.ownerId));
      if (owner?.email) await notifyPeople([owner.email], { boardId: id, kind: "comment", actor: name, text: `${name} commented on “${board.name}”: ${text}`, subject: `New comment on “${board.name}”`, url });
    }
    return Response.json({ ok: true });
  }
  return new Response("Unknown kind", { status: 400 });
}
