"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, signIn, signOut } from "@/auth";
import { canEdit, getAccess, hashPassword, joinByLink } from "@/lib/access";
import { logActivity, postWebhook, webhookAllowed } from "@/lib/notify";
import { db } from "@/lib/db";
import { boardMembers, boardStars, boards, notifications, type LinkRole, type MemberRole } from "@/lib/schema";
import { randomId } from "@/lib/id";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("Please sign in.");
  return u;
}
async function requireOwner(boardId: string) {
  const u = await requireUser();
  const { board, role } = await getAccess(boardId, u);
  if (!board || role !== "owner") throw new Error("Only the board owner can change sharing.");
  return { u, board };
}

/* ---------- auth ---------- */
export async function signInWith(provider: string, callbackUrl: string, form?: FormData) {
  const email = form?.get("email");
  await signIn(provider, { redirectTo: callbackUrl || "/boards", ...(typeof email === "string" && email ? { email } : {}) });
}
export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}

/* ---------- boards ---------- */
export async function createBoard() {
  const u = await requireUser();
  const id = randomId(12);
  await db().insert(boards).values({ id, ownerId: u.id, linkToken: randomId(24), name: "Untitled board" });
  redirect(`/b/${id}`);
}

/** Copies a board the user can open (its last saved snapshot) into a new board they own. */
export async function duplicateBoard(id: string) {
  const u = await requireUser();
  const { board, role } = await getAccess(id, u);
  if (!board || !role) throw new Error("You can't open this board.");
  const newId = randomId(12);
  await db().insert(boards).values({ id: newId, ownerId: u.id, linkToken: randomId(24), name: `Copy of ${board.name}`.slice(0, 120), snapshot: board.snapshot ?? [] });
  revalidatePath("/boards");
  redirect(`/b/${newId}`);
}

export async function renameBoard(id: string, name: string) {
  const u = await requireUser();
  const { role } = await getAccess(id, u);
  if (!canEdit(role)) throw new Error("You can't rename this board.");
  const clean = name.trim().slice(0, 120) || "Untitled board";
  await db().update(boards).set({ name: clean, updatedAt: new Date() }).where(eq(boards.id, id));
  revalidatePath("/boards");
  return clean;
}

export async function deleteBoard(id: string) {
  await requireOwner(id);
  await db().delete(boards).where(eq(boards.id, id));
  revalidatePath("/boards");
}

export async function toggleStar(id: string) {
  const u = await requireUser();
  const { role } = await getAccess(id, u);
  if (!role) throw new Error("No access");
  const [had] = await db().select().from(boardStars).where(and(eq(boardStars.userId, u.id), eq(boardStars.boardId, id)));
  if (had) await db().delete(boardStars).where(and(eq(boardStars.userId, u.id), eq(boardStars.boardId, id)));
  else await db().insert(boardStars).values({ userId: u.id, boardId: id });
  revalidatePath("/boards");
}

export async function setSpace(id: string, form: FormData) {
  await requireOwner(id);
  const space = String(form.get("space") ?? "").trim().slice(0, 60) || null;
  await db().update(boards).set({ space }).where(eq(boards.id, id));
  revalidatePath("/boards");
}

export async function leaveBoard(id: string) {
  const u = await requireUser();
  if (u.email) await db().delete(boardMembers).where(and(eq(boardMembers.boardId, id), eq(boardMembers.email, u.email)));
  revalidatePath("/boards");
}

/* ---------- sharing ---------- */
export type Sharing = {
  linkRole: LinkRole;
  linkToken: string;
  members: { email: string; role: MemberRole; via: string }[];
  hasPassword: boolean;
  expires: string | null;
  webhook: string | null;
};

async function sharing(id: string): Promise<Sharing> {
  const [b] = await db().select().from(boards).where(eq(boards.id, id));
  const members = await db().select().from(boardMembers).where(eq(boardMembers.boardId, id)).orderBy(boardMembers.addedAt);
  return {
    linkRole: b.linkRole,
    linkToken: b.linkToken,
    members: members.map((m) => ({ email: m.email, role: m.role, via: m.via })),
    hasPassword: !!b.linkPassword,
    expires: b.linkExpires ? b.linkExpires.toISOString() : null,
    webhook: b.webhook ?? null,
  };
}

export async function getSharing(id: string) {
  await requireOwner(id);
  return sharing(id);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function inviteMember(id: string, emailRaw: string, role: MemberRole, origin: string) {
  const { u, board } = await requireOwner(id);
  const email = emailRaw.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error("That doesn't look like an email address.");
  if (email === u.email) throw new Error("You already own this board.");
  const r: MemberRole = role === "viewer" || role === "commenter" ? role : "editor";
  await db()
    .insert(boardMembers)
    .values({ boardId: id, email, role: r, via: "invite" })
    .onConflictDoUpdate({ target: [boardMembers.boardId, boardMembers.email], set: { role: r, via: "invite" } });

  await logActivity(id, { id: u.id, name: u.name ?? "Owner" }, "share", `invited ${email} (${r})`);
  await db()
    .insert(notifications)
    .values({ id: randomId(14), email, boardId: id, kind: "invite", actor: u.name ?? "Someone", text: `${u.name} shared “${board.name}” with you` })
    .catch(() => {});
  let emailed = false;
  if (process.env.AUTH_RESEND_KEY) {
    const url = `${origin}/b/${id}`;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.AUTH_RESEND_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || "Tackboard <onboarding@resend.dev>",
        to: email,
        subject: `${u.name} shared “${board.name}” with you`,
        text: `${u.name} invited you to ${r === "editor" ? "edit" : r === "commenter" ? "comment on" : "view"} the board “${board.name}” on Tackboard.\n\nOpen it: ${url}\n\nSign in with this email address (${email}) to get access.`,
      }),
    }).catch(() => null);
    emailed = !!res?.ok;
  }
  return { sharing: await sharing(id), emailed };
}

export async function setMemberRole(id: string, email: string, role: MemberRole) {
  await requireOwner(id);
  await db().update(boardMembers).set({ role: role === "viewer" || role === "commenter" ? role : "editor" }).where(and(eq(boardMembers.boardId, id), eq(boardMembers.email, email)));
  return sharing(id);
}

export async function removeMember(id: string, email: string) {
  await requireOwner(id);
  await db().delete(boardMembers).where(and(eq(boardMembers.boardId, id), eq(boardMembers.email, email)));
  return sharing(id);
}

export async function setLinkRole(id: string, linkRole: LinkRole) {
  await requireOwner(id);
  const r: LinkRole = linkRole === "view" || linkRole === "comment" || linkRole === "edit" ? linkRole : "none";
  await db().update(boards).set({ linkRole: r }).where(eq(boards.id, id));
  if (r === "none") await db().delete(boardMembers).where(and(eq(boardMembers.boardId, id), eq(boardMembers.via, "link")));
  return sharing(id);
}

/** New link token: old links stop working; people who already joined keep access. */
export async function resetLink(id: string) {
  await requireOwner(id);
  await db().update(boards).set({ linkToken: randomId(24) }).where(eq(boards.id, id));
  return sharing(id);
}

/** Password form for a protected share link. */
export async function unlockBoard(id: string, token: string, form: FormData) {
  const u = await requireUser();
  const r = await joinByLink(id, token, u, String(form.get("password") ?? ""));
  if (r && r !== "password" && r !== "wrong-password" && r !== "expired") redirect(`/b/${id}`);
  redirect(`/b/${id}?t=${encodeURIComponent(token)}&e=1`);
}

/** Password and expiry for the share link (null clears them). */
export async function setLinkProtection(id: string, opts: { password?: string | null; expires?: string | null }) {
  await requireOwner(id);
  const patch: { linkPassword?: string | null; linkExpires?: Date | null } = {};
  if (opts.password !== undefined) patch.linkPassword = opts.password ? hashPassword(opts.password.slice(0, 200)) : null;
  if (opts.expires !== undefined) {
    const d = opts.expires ? new Date(opts.expires) : null;
    if (d && isNaN(d.getTime())) throw new Error("That date isn't valid.");
    patch.linkExpires = d;
  }
  await db().update(boards).set(patch).where(eq(boards.id, id));
  return sharing(id);
}

/** Connects a Slack or Microsoft Teams channel (incoming webhook) for board updates. */
export async function setWebhook(id: string, url: string | null, origin: string) {
  const { u, board } = await requireOwner(id);
  const clean = url?.trim() || null;
  if (clean && !webhookAllowed(clean)) throw new Error("Use a Slack (hooks.slack.com) or Microsoft Teams / Power Automate webhook address.");
  await db().update(boards).set({ webhook: clean }).where(eq(boards.id, id));
  if (clean) {
    await postWebhook({ ...board, webhook: clean }, `🔔 ${u.name} connected this channel to the Tackboard board “${board.name}”`, origin);
    await logActivity(id, { id: u.id, name: u.name ?? "Owner" }, "share", "connected a Slack/Teams channel");
  }
  return sharing(id);
}
