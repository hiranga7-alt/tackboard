import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/auth";
import { eq } from "drizzle-orm";
import { getAccess, joinByLink } from "@/lib/access";
import { db } from "@/lib/db";
import { boardMembers, users } from "@/lib/schema";
import { unlockBoard } from "@/app/actions";
import { sanitize } from "@/board/draw";
import { LiveBoard } from "@/board/LiveBoard";

export const dynamic = "force-dynamic";

export default async function BoardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; e?: string }> }) {
  const { id } = await params;
  const { t, e } = await searchParams;
  const user = await currentUser();
  if (!user) redirect(`/?callbackUrl=${encodeURIComponent(`/b/${id}${t ? `?t=${t}` : ""}`)}`);

  if (t) {
    const joined = await joinByLink(id, t, user);
    if (joined === "expired")
      return (
        <div className="center-page">
          <div className="card panel">
            <h1>This link has expired</h1>
            <p className="muted">Ask the board owner for a new link.</p>
          </div>
        </div>
      );
    if (joined === "password" || joined === "wrong-password")
      return (
        <div className="center-page">
          <form className="card panel" action={unlockBoard.bind(null, id, t)}>
            <h1>This board is protected</h1>
            <p className="muted">Enter the password the owner gave you.</p>
            <input className="field" type="password" name="password" autoFocus required aria-label="Password" />
            {e && <p className="err">That password isn't right.</p>}
            <button className="btn pri">Open board</button>
          </form>
        </div>
      );
    if (joined) redirect(`/b/${id}`); // drop the token from the address bar
  }
  const { board, role } = await getAccess(id, user);
  if (!board) notFound();
  if (!role)
    return (
      <div className="center-page">
        <div className="card panel">
          <h1>You don't have access</h1>
          <p className="muted">
            You're signed in as {user.email ?? user.name}. Ask the board owner to invite this email address, or to send you a share link.
          </p>
          <Link className="btn pri" href="/boards">
            Your boards
          </Link>
        </div>
      </div>
    );
  if (!process.env.LIVEBLOCKS_SECRET_KEY)
    return (
      <div className="center-page">
        <div className="card panel">
          <h1>Live editing isn't set up</h1>
          <p className="muted">Add LIVEBLOCKS_SECRET_KEY to the environment variables and redeploy. See README.md.</p>
        </div>
      </div>
    );

  let snapshot: ReturnType<typeof sanitize> = [];
  try {
    snapshot = sanitize(board.snapshot ?? []);
  } catch {}

  // the owner and everyone the board is shared with can be @mentioned
  const [owner] = await db().select({ name: users.name, email: users.email }).from(users).where(eq(users.id, board.ownerId));
  const shared = await db().select({ email: boardMembers.email, name: users.name }).from(boardMembers).leftJoin(users, eq(users.email, boardMembers.email)).where(eq(boardMembers.boardId, board.id));
  const members = [owner, ...shared]
    .filter((m): m is { name: string | null; email: string | null } => !!m?.email && m.email !== user.email)
    .map((m) => ({ name: m.name || m.email!.split("@")[0], email: m.email! }));

  return (
    <LiveBoard
      members={members}
      boardId={board.id}
      name={board.name}
      role={role}
      snapshot={snapshot}
      me={user.name}
      meId={user.id}
      info={{ owner: role === "owner" ? `${user.name} (you)` : undefined, created: board.createdAt.toISOString(), updated: board.updatedAt.toISOString() }}
    />
  );
}

export async function generateMetadata() {
  return { title: "Board" };
}
