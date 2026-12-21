import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { boardMembers, boards } from "./schema";
import type { CurrentUser } from "@/auth";

export type Role = "owner" | "editor" | "commenter" | "viewer";

export const canEdit = (r: Role | null) => r === "owner" || r === "editor";
export const canComment = (r: Role | null) => canEdit(r) || r === "commenter";

/** Works out what a user may do on a board. Returns role null when they have no access. */
export async function getAccess(boardId: string, user: CurrentUser) {
  const [board] = await db().select().from(boards).where(eq(boards.id, boardId)).limit(1);
  if (!board) return { board: null, role: null as Role | null };
  if (board.ownerId === user.id) return { board, role: "owner" as Role };
  if (user.email) {
    const [m] = await db()
      .select()
      .from(boardMembers)
      .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.email, user.email)))
      .limit(1);
    if (m) return { board, role: m.role as Role };
  }
  return { board, role: null as Role | null };
}

export function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(pw, salt, 32).toString("hex")}`;
}
export function checkPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const got = scryptSync(pw, Buffer.from(salt, "hex"), 32);
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

export type JoinResult = Role | null | "password" | "wrong-password" | "expired";

/** Called when someone opens a share link: adds them as a member with the link's role. */
export async function joinByLink(boardId: string, token: string, user: CurrentUser, password?: string): Promise<JoinResult> {
  const { board, role } = await getAccess(boardId, user);
  if (!board || role) return role;
  if (board.linkRole === "none" || token !== board.linkToken || !user.email) return null;
  if (board.linkExpires && board.linkExpires.getTime() < Date.now()) return "expired";
  if (board.linkPassword) {
    if (!password) return "password";
    if (!checkPassword(password, board.linkPassword)) return "wrong-password";
  }
  const newRole = board.linkRole === "edit" ? "editor" : board.linkRole === "comment" ? "commenter" : "viewer";
  await db().insert(boardMembers).values({ boardId, email: user.email, role: newRole, via: "link" }).onConflictDoNothing();
  return newRole as Role;
}
