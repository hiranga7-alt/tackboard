import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { apiTokens, users } from "./schema";

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const newToken = () => `tbk_${randomBytes(24).toString("base64url")}`;

/** The user a request's "Authorization: Bearer tbk_…" token belongs to, or null. */
export async function userFromToken(req: Request) {
  const h = req.headers.get("authorization") ?? "";
  const m = h.match(/^Bearer\s+(tbk_[\w-]+)$/);
  if (!m) return null;
  const [row] = await db()
    .select({ id: users.id, email: users.email, name: users.name, disabled: users.disabled, tid: apiTokens.id })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(eq(apiTokens.hash, hashToken(m[1])))
    .limit(1);
  if (!row || row.disabled) return null;
  await db().update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.tid)).catch(() => {});
  return { id: row.id, email: row.email?.toLowerCase() ?? null, name: row.name ?? row.email ?? "Someone", image: null };
}
