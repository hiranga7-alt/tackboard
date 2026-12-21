import { count, countDistinct, desc, eq, gt, max, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser, isAdmin, providerList } from "@/auth";
import { db } from "@/lib/db";
import { activity, boards, users } from "@/lib/schema";
import { UserRow } from "./UserRow";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await currentUser();
  if (!me) redirect("/?callbackUrl=/admin");
  if (!isAdmin(me.email)) notFound();
  const { q = "" } = await searchParams;
  const d = db();
  const week = new Date(Date.now() - 7 * 86400_000),
    month = new Date(Date.now() - 30 * 86400_000);

  const [[{ nUsers }], [{ nBoards }], [{ nActiveBoards }], [{ nActiveUsers }], [{ nDisabled }]] = await Promise.all([
    d.select({ nUsers: count() }).from(users),
    d.select({ nBoards: count() }).from(boards),
    d.select({ nActiveBoards: count() }).from(boards).where(gt(boards.updatedAt, week)),
    d.select({ nActiveUsers: countDistinct(activity.actorId) }).from(activity).where(gt(activity.createdAt, week)),
    d.select({ nDisabled: count() }).from(users).where(eq(users.disabled, true)),
  ]);
  const day = sql<string>`to_char(date_trunc('day', ${activity.createdAt}), 'YYYY-MM-DD')`;
  const perDay = await d.select({ day, n: count(), people: countDistinct(activity.actorId) }).from(activity).where(gt(activity.createdAt, month)).groupBy(day).orderBy(day);
  const wk = sql<string>`to_char(date_trunc('week', ${boards.createdAt}), 'YYYY-MM-DD')`;
  const created = await d.select({ wk, n: count() }).from(boards).where(gt(boards.createdAt, new Date(Date.now() - 84 * 86400_000))).groupBy(wk).orderBy(wk);
  const byKind = await d.select({ kind: activity.kind, n: count() }).from(activity).where(gt(activity.createdAt, month)).groupBy(activity.kind);
  const top = await d.select({ id: activity.boardId, name: boards.name, n: count() }).from(activity).innerJoin(boards, eq(boards.id, activity.boardId)).where(gt(activity.createdAt, month)).groupBy(activity.boardId, boards.name).orderBy(desc(count())).limit(8);

  const owned = d.select({ ownerId: boards.ownerId, n: count().as("n") }).from(boards).groupBy(boards.ownerId).as("owned");
  const last = d.select({ actorId: activity.actorId, at: max(activity.createdAt).as("at") }).from(activity).groupBy(activity.actorId).as("last");
  const people = await d
    .select({ id: users.id, name: users.name, email: users.email, createdAt: users.createdAt, disabled: users.disabled, boards: owned.n, lastActive: last.at })
    .from(users)
    .leftJoin(owned, eq(owned.ownerId, users.id))
    .leftJoin(last, eq(last.actorId, users.id))
    .where(q ? sql`(${users.email} ilike ${"%" + q + "%"} or ${users.name} ilike ${"%" + q + "%"})` : undefined)
    .orderBy(desc(users.createdAt))
    .limit(500);

  const days: { day: string; n: number; people: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    const key = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
    const row = perDay.find((r) => r.day === key);
    days.push({ day: key, n: row?.n ?? 0, people: row?.people ?? 0 });
  }
  const peak = Math.max(1, ...days.map((x) => x.n));
  const env = (k: string) => !!process.env[k];
  const domains = process.env.ALLOWED_EMAIL_DOMAINS?.trim();

  return (
    <main className="admin">
      <p>
        <Link href="/boards">← Boards</Link> · <Link href="/settings">Settings</Link>
      </p>
      <h1>Admin</h1>
      <div className="stats">
        <Stat label="People" value={nUsers} sub={nDisabled ? `${nDisabled} turned off` : undefined} />
        <Stat label="Active this week" value={nActiveUsers} sub="people who edited or commented" />
        <Stat label="Boards" value={nBoards} sub={`${nActiveBoards} changed this week`} />
        <Stat label="Actions, 30 days" value={days.reduce((s, x) => s + x.n, 0)} sub={byKind.map((k) => `${k.n} ${k.kind}`).join(" · ") || "none yet"} />
      </div>

      <h2>Activity, last 30 days</h2>
      <div className="bars" role="img" aria-label="Activity per day for the last 30 days">
        {days.map((x) => (
          <div key={x.day} className="bar-col" title={`${x.day}: ${x.n} actions by ${x.people} people`}>
            <div className="bar-fill" style={{ height: `${(x.n / peak) * 100}%` }} />
          </div>
        ))}
      </div>
      <p className="muted small">
        {days[0].day} to {days[29].day}. Edits are counted at most once per person per board every 30 minutes.
      </p>

      <div className="two-col">
        <section>
          <h2>Busiest boards</h2>
          <ol className="small">
            {top.map((b) => (
              <li key={b.id}>
                <Link href={`/b/${b.id}`} translate="no">{b.name}</Link> <span className="muted">· {b.n}</span>
              </li>
            ))}
            {!top.length && <li className="muted">No activity yet.</li>}
          </ol>
        </section>
        <section>
          <h2>New boards per week</h2>
          <ul className="small plain">
            {created.map((w) => (
              <li key={w.wk}>
                Week of {w.wk}: <b>{w.n}</b>
              </li>
            ))}
            {!created.length && <li className="muted">None in the last 12 weeks.</li>}
          </ul>
        </section>
      </div>

      <h2>People</h2>
      <form className="row">
        <input className="field grow" name="q" defaultValue={q} placeholder="Search by name or email" aria-label="Search people" />
        <button className="btn">Search</button>
        <a className="btn" href="/api/admin/users">
          Download as CSV
        </a>
      </form>
      <table className="btable">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Joined</th>
            <th>Boards</th>
            <th>Last active</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {people.map((u) => (
            <UserRow key={u.id} u={{ id: u.id, name: u.name ?? "", email: u.email ?? "", createdAt: u.createdAt?.toISOString() ?? null, disabled: !!u.disabled, boards: Number(u.boards ?? 0), lastActive: u.lastActive ? new Date(u.lastActive).toISOString() : null, admin: isAdmin(u.email), self: u.id === me.id }} />
          ))}
        </tbody>
      </table>

      <h2>Sign-in and integrations</h2>
      <ul className="small plain checks">
        <li>Sign-in options: {providerList().map((p) => p.name).join(", ") || "none"}</li>
        <li>{env("AUTH_MICROSOFT_ENTRA_ID_ID") ? "✓" : "–"} Microsoft (Entra ID) single sign-on</li>
        <li>{env("AUTH_GOOGLE_HD") ? "✓" : "–"} Google limited to the Workspace domain {process.env.AUTH_GOOGLE_HD ?? ""}</li>
        <li>{domains ? `✓ Only these email domains can sign in: ${domains}` : "– Anyone with an account on the sign-in providers can sign in (set ALLOWED_EMAIL_DOMAINS to limit it)"}</li>
        <li>{env("AUTH_RESEND_KEY") ? "✓" : "–"} Email (invites, mentions, sign-in links)</li>
        <li>{env("BLOB_READ_WRITE_TOKEN") ? "✓" : "–"} File storage (pictures, recordings)</li>
        <li>{env("ANTHROPIC_API_KEY") || env("OPENAI_API_KEY") ? "✓" : "–"} AI assistant</li>
        <li>{env("NEXT_PUBLIC_TURN_URL") ? "✓ Call relay (TURN) set" : "– Calls use direct connections only (set NEXT_PUBLIC_TURN_URL for strict company networks)"}</li>
        <li>Admins: {process.env.ADMIN_EMAILS}</li>
      </ul>
    </main>
  );
}

function Stat({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="stat panel">
      <small className="muted">{label}</small>
      <b>{value.toLocaleString()}</b>
      {sub && <small className="muted">{sub}</small>}
    </div>
  );
}
