import { count, desc, eq } from "drizzle-orm";
import { currentUser, isAdmin } from "@/auth";
import { db } from "@/lib/db";
import { boards, users } from "@/lib/schema";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** All people as a spreadsheet (admins only). */
export async function GET() {
  const me = await currentUser();
  if (!me || !isAdmin(me.email)) return new Response("Admins only", { status: 403 });
  const owned = db().select({ ownerId: boards.ownerId, n: count().as("n") }).from(boards).groupBy(boards.ownerId).as("owned");
  const rows = await db().select({ name: users.name, email: users.email, createdAt: users.createdAt, disabled: users.disabled, boards: owned.n }).from(users).leftJoin(owned, eq(owned.ownerId, users.id)).orderBy(desc(users.createdAt));
  const csv = [["Name", "Email", "Joined", "Boards", "Turned off"], ...rows.map((r) => [r.name, r.email, r.createdAt?.toISOString().slice(0, 10), r.boards ?? 0, r.disabled ? "yes" : ""])].map((r) => r.map(cell).join(",")).join("\n");
  return new Response("\uFEFF" + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="tackboard-people.csv"' } });
}
