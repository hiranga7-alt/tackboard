"use server";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/auth";
import { sanitize } from "@/board/draw";
import { getAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { randomId } from "@/lib/id";
import { boardMembers, boardStars, boards, users, userTemplates } from "@/lib/schema";
import type { HomeBoard } from "@/home/types";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("Please sign in again.");
  return u;
}

const summary = (snap: unknown) => {
  const items = Array.isArray(snap) ? (snap as { type?: string; color?: string; meta?: unknown }[]) : [];
  return { count: items.length, colors: items.filter((i) => i.type === "sticky").slice(0, 12).map((i) => String(i.color ?? "#ffe066")) };
};

/** Every board the person owns or was invited to. */
export async function listBoards(): Promise<HomeBoard[]> {
  const u = await requireUser();
  const starred = new Set((await db().select({ id: boardStars.boardId }).from(boardStars).where(eq(boardStars.userId, u.id))).map((r) => r.id));
  const owned = await db().select().from(boards).where(eq(boards.ownerId, u.id)).orderBy(desc(boards.updatedAt));
  const shared = u.email
    ? await db()
        .select({ id: boards.id, name: boards.name, updatedAt: boards.updatedAt, snapshot: boards.snapshot, role: boardMembers.role, owner: users.name })
        .from(boardMembers)
        .innerJoin(boards, eq(boards.id, boardMembers.boardId))
        .leftJoin(users, eq(users.id, boards.ownerId))
        .where(eq(boardMembers.email, u.email))
        .orderBy(desc(boards.updatedAt))
    : [];
  return [
    ...owned.map((b) => ({ id: b.id, name: b.name, updatedAt: b.updatedAt.toISOString(), ...summary(b.snapshot), starred: starred.has(b.id), space: b.space ?? "", role: "owner" as const, owner: u.name ?? "You" })),
    ...shared
      .filter((b) => !owned.some((o) => o.id === b.id))
      .map((b) => ({ id: b.id, name: b.name, updatedAt: b.updatedAt.toISOString(), ...summary(b.snapshot), starred: starred.has(b.id), space: "", role: b.role, owner: b.owner ?? "" })),
  ];
}

/** Creates a board, optionally with starting content and in a space. Returns its id. */
export async function createBoardWith(o: { name?: string; items?: unknown[]; space?: string }) {
  const u = await requireUser();
  const id = randomId(12);
  const items = o.items?.length ? sanitize(o.items) : [];
  await db()
    .insert(boards)
    .values({ id, ownerId: u.id, linkToken: randomId(24), name: (o.name ?? "").trim().slice(0, 120) || "Untitled board", snapshot: items, space: o.space?.trim().slice(0, 60) || null });
  revalidatePath("/boards");
  return id;
}

/** Fills a just-created board (before anyone opens it) with imported content. */
export async function setBoardContent(id: string, items: unknown[]) {
  const u = await requireUser();
  const { role } = await getAccess(id, u);
  if (role !== "owner") throw new Error("Only the owner can do this.");
  await db().update(boards).set({ snapshot: sanitize(items), updatedAt: new Date() }).where(eq(boards.id, id));
}

export async function starBoard(id: string, on: boolean) {
  const u = await requireUser();
  const { role } = await getAccess(id, u);
  if (!role) throw new Error("You can't open this board.");
  await db().delete(boardStars).where(and(eq(boardStars.userId, u.id), eq(boardStars.boardId, id)));
  if (on) await db().insert(boardStars).values({ userId: u.id, boardId: id });
}

export async function moveBoard(id: string, space: string) {
  const u = await requireUser();
  const { role } = await getAccess(id, u);
  if (role !== "owner") throw new Error("Only the owner can move a board.");
  await db().update(boards).set({ space: space.trim().slice(0, 60) || null }).where(eq(boards.id, id));
}

/** Deletes a board you own, or leaves one shared with you. */
export async function removeBoard(id: string) {
  const u = await requireUser();
  const { role } = await getAccess(id, u);
  if (role === "owner") {
    await db().delete(boards).where(eq(boards.id, id));
    return "Board deleted.";
  }
  if (u.email) await db().delete(boardMembers).where(and(eq(boardMembers.boardId, id), eq(boardMembers.email, u.email)));
  return "You left the board.";
}

/* ---------- my templates ---------- */
export async function listTemplates() {
  const u = await requireUser();
  const rows = await db().select().from(userTemplates).where(eq(userTemplates.userId, u.id)).orderBy(desc(userTemplates.createdAt));
  return rows.map((r) => ({ id: r.id, name: r.name, items: sanitize(r.items), createdAt: r.createdAt.toISOString() }));
}
export async function saveTemplate(name: string, items: unknown[]) {
  const u = await requireUser();
  const clean = sanitize(items);
  if (!clean.length) throw new Error("There's nothing to save.");
  if (clean.length > 5000) throw new Error("That's too big for a template (5,000 items at most).");
  await db().insert(userTemplates).values({ id: randomId(12), userId: u.id, name: name.trim().slice(0, 80) || "My template", items: clean });
}
export async function deleteTemplate(id: string) {
  const u = await requireUser();
  await db().delete(userTemplates).where(and(eq(userTemplates.id, id), eq(userTemplates.userId, u.id)));
}
