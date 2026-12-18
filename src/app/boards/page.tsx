import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/auth";
import { db } from "@/lib/db";
import { boardMembers, boardStars, boards } from "@/lib/schema";
import { createBoard, deleteBoard, leaveBoard, setSpace, signOutAction, toggleStar } from "../actions";
import { Mark } from "../Mark";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your boards" };

type Row = { id: string; name: string; updatedAt: Date; snapshot: unknown; role: string; space?: string | null; starred?: boolean };

export default async function BoardsPage({ searchParams }: { searchParams: Promise<{ view?: string; space?: string; q?: string }> }) {
  const sp = await searchParams;
  const user = await currentUser();
  if (!user) redirect("/?callbackUrl=/boards");

  const owned: Row[] = (await db().select().from(boards).where(eq(boards.ownerId, user.id)).orderBy(desc(boards.updatedAt))).map((b) => ({ ...b, role: "owner" }));
  const starred = new Set((await db().select({ id: boardStars.boardId }).from(boardStars).where(eq(boardStars.userId, user.id))).map((r) => r.id));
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

  const all = [...owned, ...shared].map((b) => ({ ...b, starred: starred.has(b.id) }));
  const spaces = [...new Set(owned.map((b) => b.space).filter((x): x is string => !!x))].sort();
  const q = (sp.q ?? "").trim().toLowerCase();
  const shown = all.filter(
    (b) =>
      (sp.view === "starred" ? b.starred : sp.view === "shared" ? b.role !== "owner" : sp.view === "space" ? b.space === sp.space : true) && (!q || b.name.toLowerCase().includes(q)),
  );
  const title = sp.view === "starred" ? "Starred" : sp.view === "shared" ? "Shared with me" : sp.view === "space" ? (sp.space ?? "Space") : "All boards";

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
      <div className="dash-wrap">
        <aside className="side" aria-label="Boards navigation">
          <form action="/boards">
            {sp.view && <input type="hidden" name="view" value={sp.view} />}
            {sp.space && <input type="hidden" name="space" value={sp.space} />}
            <input className="field" type="search" name="q" placeholder="Search boards" defaultValue={sp.q ?? ""} aria-label="Search boards" />
          </form>
          <Link className="side-item" href="/boards" aria-current={!sp.view ? "page" : undefined}>
            All boards <small>{all.length}</small>
          </Link>
          <Link className="side-item" href="/boards?view=starred" aria-current={sp.view === "starred" ? "page" : undefined}>
            ★ Starred <small>{all.filter((b) => b.starred).length}</small>
          </Link>
          <Link className="side-item" href="/boards?view=shared" aria-current={sp.view === "shared" ? "page" : undefined}>
            Shared with me <small>{shared.length}</small>
          </Link>
          <p className="side-h">Spaces</p>
          {spaces.map((name) => (
            <Link key={name} className="side-item" href={`/boards?view=space&space=${encodeURIComponent(name)}`} aria-current={sp.view === "space" && sp.space === name ? "page" : undefined}>
              {name} <small>{owned.filter((b) => b.space === name).length}</small>
            </Link>
          ))}
          <p className="muted small" style={{ padding: "4px 10px" }}>
            Put a board in a space with “Move to” on its card.
          </p>
        </aside>
        <main className="dash">
          <h1>{title}</h1>
          <div className="grid" style={{ marginTop: 20 }}>
            {sp.view !== "shared" && (
              <form action={createBoard}>
                <button className="newcard">+ New board</button>
              </form>
            )}
            {shown.map((b) => (
              <BoardCard key={b.id} b={b} spaces={spaces} />
            ))}
          </div>
          {!shown.length && <p className="empty" style={{ marginTop: 16 }}>{sp.q ? `No boards match “${sp.q}”.` : sp.view === "starred" ? "Star a board to keep it here." : sp.view === "shared" ? `When someone invites ${user.email ?? "you"}, their boards show up here.` : "No boards here yet."}</p>}
        </main>
      </div>
    </>
  );
}

function BoardCard({ b, spaces }: { b: Row; spaces: string[] }) {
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
        <form action={toggleStar.bind(null, b.id)}>
          <button className={"star" + (b.starred ? " on" : "")} aria-label={b.starred ? "Unstar" : "Star"} title={b.starred ? "Unstar" : "Star"}>
            ★
          </button>
        </form>
        <Link href={`/b/${b.id}`} className="grow" style={{ textDecoration: "none" }}>
          <b>{b.name}</b>
          <small className="muted">
            {b.role === "owner" ? "Owner" : b.role === "editor" ? "Can edit" : "Can view"} · {items.length} items · {b.updatedAt.toLocaleDateString("en", { month: "short", day: "numeric" })}
            {b.space ? ` · ${b.space}` : ""}
          </small>
        </Link>
        {b.role === "owner" && (
          <details className="move">
            <summary className="tb" title="Move to space">
              Move
            </summary>
            <form action={setSpace.bind(null, b.id)} className="move-pop panel">
              <input className="field" name="space" list={`spaces-${b.id}`} defaultValue={b.space ?? ""} placeholder="Space name (empty = none)" aria-label="Space" />
              <datalist id={`spaces-${b.id}`}>
                {spaces.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <button className="btn pri">Move</button>
            </form>
          </details>
        )}
        <form action={b.role === "owner" ? deleteBoard.bind(null, b.id) : leaveBoard.bind(null, b.id)}>
          <button className="tb" title={b.role === "owner" ? "Delete board" : "Leave board"}>
            {b.role === "owner" ? "Delete" : "Leave"}
          </button>
        </form>
      </div>
    </div>
  );
}
