"use server";

import { and, desc, eq } from "drizzle-orm";
import { currentUser } from "@/auth";
import { db } from "@/lib/db";
import { randomId } from "@/lib/id";
import { apiTokens } from "@/lib/schema";
import { hashToken, newToken } from "@/lib/tokens";

async function me() {
  const u = await currentUser();
  if (!u) throw new Error("Please sign in again.");
  return u;
}
export async function listTokens() {
  const u = await me();
  const rows = await db().select().from(apiTokens).where(eq(apiTokens.userId, u.id)).orderBy(desc(apiTokens.createdAt));
  return rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.createdAt.toISOString(), lastUsedAt: r.lastUsedAt?.toISOString() ?? null }));
}
/** Makes a token; the token itself is shown once and only its hash is kept. */
export async function createToken(name: string) {
  const u = await me();
  const token = newToken();
  await db().insert(apiTokens).values({ id: randomId(12), userId: u.id, name: name.trim().slice(0, 60) || "Desktop app", hash: hashToken(token) });
  return token;
}
export async function deleteToken(id: string) {
  const u = await me();
  await db().delete(apiTokens).where(and(eq(apiTokens.id, id), eq(apiTokens.userId, u.id)));
}
