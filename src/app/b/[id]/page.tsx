import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/auth";
import { getAccess, joinByLink } from "@/lib/access";
import { sanitize } from "@/board/draw";
import { LiveBoard } from "@/board/LiveBoard";

export const dynamic = "force-dynamic";

export default async function BoardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { id } = await params;
  const { t } = await searchParams;
  const user = await currentUser();
  if (!user) redirect(`/?callbackUrl=${encodeURIComponent(`/b/${id}${t ? `?t=${t}` : ""}`)}`);

  if (t) {
    const joined = await joinByLink(id, t, user);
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

  return (
    <LiveBoard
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
