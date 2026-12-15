import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/auth";
import { db } from "@/lib/db";
import { boardMembers, boards } from "@/lib/schema";
import { createBoard, deleteBoard, leaveBoard, signOutAction } from "../actions";
import { Mark } from "../Mark";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your boards" };

type Row = { id: string; name: string; updatedAt: Date; snapshot: unknown; role: string };

export default async function BoardsPage() {
  const user = await currentUser();
  if (!user) redirect("/?callbackUrl=/boards");

  const owned: Row[] = (await db().select().from(boards).where(eq(boards.ownerId, user.id)).orderBy(desc(boards.updatedAt))).map((b) => ({ ...b, role: "owner" }));
  const shared: Row[] = user.email
    ? (
        await db()
          .select({ id: boards.id, name: boards.name, updatedAt: boards.updatedAt, snapshot: boards.snapshot, role: boardMembers.role })
          .from(boardMembers)
          .innerJoin(boards, eq(boards.id, boardMembers.boardId))
          .where(eq(boardMembers.email, user.email))
          .orderBy(desc(boards.updatedAt))
      ).filter((b) => !owned.some((o) => o.id === b.id))
    : [];

  return (
    <>
      <header className="dash-top">
        <Link href="/boards" className="brand">
          <Mark /> Tackboard
        </Link>
        <span className="sp" />
        <span className="me">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {user.image && <img src={user.image} alt="" />}
          {user.name}
        </span>
        <form action={signOutAction}>
          <button className="btn">Sign out</button>
        </form>
      </header>
      <main className="dash">
        <h1>Your boards</h1>
        <h2>Owned by you</h2>
        <div className="grid">
          <form action={createBoard}>
            <button className="newcard">+ New board</button>
          </form>
          {owned.map((b) => (
            <BoardCard key={b.id} b={b} />
          ))}
        </div>
        <h2>Shared with you</h2>
        {shared.length ? (
          <div className="grid">
            {shared.map((b) => (
              <BoardCard key={b.id} b={b} />
            ))}
          </div>
        ) : (
          <p className="empty">Nothing yet. When someone invites {user.email ?? "you"}, their boards show up here.</p>
        )}
      </main>
    </>
  );
}

function BoardCard({ b }: { b: Row }) {
  const items = Array.isArray(b.snapshot) ? (b.snapshot as { type?: string; color?: string }[]) : [];
  const dots = items.filter((i) => i.type === "sticky").slice(0, 12);
  return (
    <div className="bcard">
      <Link className="open" href={`/b/${b.id}`}>
        <div className="thumb">
          {dots.map((d, i) => (
            <span key={i} style={{ background: d.color, left: 16 + (i % 6) * 34, top: 18 + Math.floor(i / 6) * 40 }} />
          ))}
        </div>
      </Link>
      <div className="bmeta">
        <Link href={`/b/${b.id}`} className="grow" style={{ textDecoration: "none" }}>
          <b>{b.name}</b>
          <small className="muted">
            {b.role === "owner" ? "Owner" : b.role === "editor" ? "Can edit" : "Can view"} · {items.length} items · {b.updatedAt.toLocaleDateString("en", { month: "short", day: "numeric" })}
          </small>
        </Link>
        <form action={b.role === "owner" ? deleteBoard.bind(null, b.id) : leaveBoard.bind(null, b.id)}>
          <button className="tb" title={b.role === "owner" ? "Delete board" : "Leave board"}>
            {b.role === "owner" ? "Delete" : "Leave"}
          </button>
        </form>
      </div>
    </div>
  );
}
