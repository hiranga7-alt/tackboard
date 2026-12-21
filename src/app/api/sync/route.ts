import { Liveblocks } from "@liveblocks/node";
import { and, desc, eq } from "drizzle-orm";
import { sanitize } from "@/board/draw";
import { db } from "@/lib/db";
import { randomId } from "@/lib/id";
import { logActivity } from "@/lib/notify";
import { boards } from "@/lib/schema";
import { userFromToken } from "@/lib/tokens";

/**
 * Sync with the desktop app (authenticated with a personal token from /settings).
 * GET lists your boards; POST uploads a desktop board (the same desktop board always updates the same web board).
 */
export async function GET(req: Request) {
  const u = await userFromToken(req);
  if (!u) return new Response("Invalid or revoked token", { status: 401 });
  const rows = await db().select({ id: boards.id, name: boards.name, updatedAt: boards.updatedAt, syncId: boards.syncId }).from(boards).where(eq(boards.ownerId, u.id)).orderBy(desc(boards.updatedAt));
  return Response.json(rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })));
}

let lb: Liveblocks | null = null;
export async function POST(req: Request) {
  const u = await userFromToken(req);
  if (!u) return new Response("Invalid or revoked token", { status: 401 });
  const text = await req.text();
  if (text.length > 8_000_000) return new Response("Board too large to upload", { status: 413 });
  let body: { syncId?: string; name?: string; items?: unknown[] };
  try {
    body = JSON.parse(text);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const syncId = String(body.syncId ?? "").slice(0, 80);
  if (!syncId) return new Response("syncId is required", { status: 400 });
  const items = sanitize(body.items ?? []);
  const name = String(body.name ?? "Desktop board").slice(0, 120) || "Desktop board";
  const [found] = await db().select().from(boards).where(and(eq(boards.ownerId, u.id), eq(boards.syncId, syncId))).limit(1);
  let id = found?.id;
  if (id) {
    await db().update(boards).set({ name, snapshot: items, updatedAt: new Date() }).where(eq(boards.id, id));
    // the live board (if it has been opened) is replaced too
    if (process.env.LIVEBLOCKS_SECRET_KEY) {
      lb ??= new Liveblocks({ secret: process.env.LIVEBLOCKS_SECRET_KEY });
      await lb
        .mutateStorage(`board:${id}`, ({ root }) => {
          const map = root.get("items") as unknown as { keys(): Iterable<string>; delete(k: string): void; set(k: string, v: unknown): void };
          for (const k of [...map.keys()]) map.delete(k);
          for (const it of items) map.set(it.id, JSON.parse(JSON.stringify(it)));
        })
        .catch(() => {});
    }
  } else {
    id = randomId(12);
    await db().insert(boards).values({ id, ownerId: u.id, linkToken: randomId(24), name, snapshot: items, syncId, space: "From desktop" });
  }
  await logActivity(id, { id: u.id, name: u.name }, "edit", "uploaded this board from the desktop app");
  return Response.json({ id, url: `${new URL(req.url).origin}/b/${id}`, created: !found });
}
