import "@fontsource-variable/hanken-grotesk";
import "../../src/app/globals.css";
import "./desktop.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BoardCanvas } from "@/board/BoardCanvas";
import { sanitize } from "@/board/draw";
import type { Uploader } from "@/board/images";
import type { AiBridge } from "@/board/AiPanel";
import { STATUS, type HistoryBridge } from "@/board/Panels";
import { importRtb } from "@/board/importRtb";
import { MemoryStore } from "@/board/store";
import { Icon } from "@/board/icons";
import type { BoardMeta, Item } from "@/board/types";

type Summary = { id: string; name: string; updatedAt: string; count: number; colors: string[]; starred: boolean; space: string; status: string };

/* ---------------- API ---------------- */
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  if (!r.ok) throw new Error((await r.text()) || `Request failed (${r.status})`);
  return r.json();
}
const createBoard = (name: string, items: unknown[] = []) => api<{ id: string }>("/api/boards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, items }) });
const uploader: Uploader = async (blob) => {
  const r = await fetch("/api/upload", { method: "POST", body: blob, headers: { "Content-Type": blob.type || "image/png" } });
  if (!r.ok) throw new Error((await r.text()) || "Couldn't save the image");
  return ((await r.json()) as { url: string }).url;
};

const mediaUploader = async (blob: Blob) => {
  const r = await fetch("/api/upload", { method: "POST", body: blob, headers: { "Content-Type": (blob.type || "video/webm").split(";")[0] } });
  if (!r.ok) throw new Error((await r.text()) || "Couldn't save the recording");
  return ((await r.json()) as { url: string }).url;
};

const ai: AiBridge = {
  status: () => api("/api/ai"),
  saveKeys: async (keys) => {
    await api("/api/ai/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(keys) });
  },
  run: async (req) => {
    const r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
    if (!r.ok) throw new Error((await r.text()) || "The AI request failed.");
    return r.json();
  },
};

/* ---------------- routing: #/ and #/b/<id> ---------------- */
function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const m = hash.match(/^#\/b\/([A-Za-z0-9_-]+)/);
  return m ? { board: m[1] } : { board: null };
}

function App() {
  const [quit, setQuit] = useState(false);
  const { board } = useRoute();
  if (quit)
    return (
      <div className="center-page">
        <div className="card panel">
          <h1>Tackboard has closed</h1>
          <p className="muted">Your boards are saved. You can close this tab. Open Tackboard again from its app icon.</p>
        </div>
      </div>
    );
  return board ? <BoardView key={board} id={board} /> : <Home onQuit={() => setQuit(true)} />;
}

/* ---------------- home: list of boards ---------------- */
type View = { kind: "all" } | { kind: "starred" } | { kind: "space"; name: string };
const putBoard = (id: string, body: object) => fetch(`/api/boards/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function Home({ onQuit }: { onQuit: () => void }) {
  const [boards, setBoards] = useState<Summary[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "all" });
  const [q, setQ] = useState("");
  const [newSpace, setNewSpace] = useState<string | null>(null);
  const [extraSpaces, setExtraSpaces] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const load = () => api<Summary[]>("/api/boards").then(setBoards, (e) => setMsg(e.message));
  useEffect(() => {
    load();
    document.title = "Tackboard";
  }, []);

  const spaces = [...new Set([...(boards ?? []).map((b) => b.space).filter(Boolean), ...extraSpaces])].sort();
  const shown = (boards ?? []).filter(
    (b) => (view.kind === "all" || (view.kind === "starred" ? b.starred : b.space === view.name)) && (!q.trim() || b.name.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const open = (id: string) => (location.hash = `#/b/${id}`);
  const importFile = async (f: File) => {
    setBusy("Importing…");
    try {
      if (/\.rtb$/i.test(f.name)) {
        const r = await importRtb(f, uploader, (d, t) => setBusy(`Importing images ${d} of ${t}…`));
        open((await createBoard(r.name, r.items)).id);
      } else {
        const d = JSON.parse(await f.text());
        const items = sanitize(Array.isArray(d) ? d : d.items);
        open((await createBoard(d.name || f.name.replace(/\.json$/i, ""), items)).id);
      }
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const title = view.kind === "all" ? "All boards" : view.kind === "starred" ? "Starred" : view.name;

  return (
    <>
      <header className="dash-top">
        <span className="brand">
          <Mark /> Tackboard
        </span>
        <span className="sp" />
        <button className="btn" onClick={() => fetch("/api/open-data", { method: "POST" })}>
          Show files
        </button>
        <button
          className="btn"
          onClick={async () => {
            await fetch("/api/quit", { method: "POST" }).catch(() => {});
            onQuit();
          }}
        >
          Quit
        </button>
      </header>
      <div className="dash-wrap">
        <aside className="side" aria-label="Boards navigation">
          <input className="field" type="search" placeholder="Search boards" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search boards" />
          <button className="side-item" aria-current={view.kind === "all"} onClick={() => setView({ kind: "all" })}>
            All boards <small>{boards?.length ?? ""}</small>
          </button>
          <button className="side-item" aria-current={view.kind === "starred"} onClick={() => setView({ kind: "starred" })}>
            ★ Starred <small>{boards?.filter((b) => b.starred).length ?? ""}</small>
          </button>
          <p className="side-h">Spaces</p>
          {spaces.map((sp) => (
            <button key={sp} className="side-item" aria-current={view.kind === "space" && view.name === sp} onClick={() => setView({ kind: "space", name: sp })}>
              {sp} <small>{boards?.filter((b) => b.space === sp).length ?? ""}</small>
            </button>
          ))}
          {newSpace === null ? (
            <button className="side-item muted" onClick={() => setNewSpace("")}>
              + New space
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const n = newSpace.trim();
                if (n) {
                  setExtraSpaces([...extraSpaces, n]);
                  setView({ kind: "space", name: n });
                }
                setNewSpace(null);
              }}
            >
              <input className="field" autoFocus placeholder="Space name" value={newSpace} onChange={(e) => setNewSpace(e.target.value)} onBlur={() => setNewSpace(null)} aria-label="New space name" />
            </form>
          )}
        </aside>
        <main className="dash">
          <h1>{title}</h1>
          <p className="muted">Saved on this computer. Works without internet.</p>
          {msg && <p className="note">{msg}</p>}
          <div className="grid" style={{ marginTop: 20 }}>
            <button
              className="newcard"
              onClick={async () => {
                const { id } = await createBoard("Untitled board");
                if (view.kind === "space") await putBoard(id, { space: view.name });
                if (view.kind === "starred") await putBoard(id, { starred: true });
                open(id);
              }}
            >
              + New board
            </button>
            <button className="newcard" onClick={() => file.current?.click()} disabled={!!busy}>
              {busy ?? "Import .json or Miro .rtb"}
            </button>
            {shown.map((b) => (
              <div className="bcard" key={b.id}>
                <a className="open" href={`#/b/${b.id}`}>
                  <div className="thumb">
                    {b.colors.map((c, i) => (
                      <span key={i} style={{ background: c, left: 16 + (i % 6) * 34, top: 18 + Math.floor(i / 6) * 40 }} />
                    ))}
                    {b.status && STATUS[b.status as keyof typeof STATUS] && (
                      <i className="badge status" style={{ position: "absolute", right: 8, top: 8, background: STATUS[b.status as keyof typeof STATUS].color }}>
                        {STATUS[b.status as keyof typeof STATUS].label}
                      </i>
                    )}
                  </div>
                </a>
                <div className="bmeta">
                  <button className={"star" + (b.starred ? " on" : "")} aria-pressed={b.starred} aria-label={b.starred ? "Unstar" : "Star"} title={b.starred ? "Unstar" : "Star"} onClick={async () => (await putBoard(b.id, { starred: !b.starred }), load())}>
                    ★
                  </button>
                  <a href={`#/b/${b.id}`} className="grow" style={{ textDecoration: "none" }}>
                    <b>{b.name}</b>
                    <small className="muted">
                      {b.count} items · {new Date(b.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      {b.space ? ` · ${b.space}` : ""}
                    </small>
                  </a>
                  <select className="mini" aria-label="Move to space" value={b.space} onChange={async (e) => (await putBoard(b.id, { space: e.target.value }), load())} title="Move to space">
                    <option value="">No space</option>
                    {spaces.map((sp) => (
                      <option key={sp} value={sp}>
                        {sp}
                      </option>
                    ))}
                  </select>
                  <button
                    className="tb"
                    onClick={async () => {
                      if (b.id !== pendingDelete.current) {
                        pendingDelete.current = b.id;
                        setMsg(`Click Delete again to move "${b.name}" to the trash folder.`);
                        return;
                      }
                      pendingDelete.current = null;
                      await api(`/api/boards/${b.id}`, { method: "DELETE" });
                      setMsg(`Moved "${b.name}" to the trash folder (Show files → trash).`);
                      load();
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
          {boards && !shown.length && <p className="empty" style={{ marginTop: 16 }}>{q ? `No boards match "${q}".` : view.kind === "starred" ? "Star a board to keep it here." : "No boards here yet."}</p>}
        </main>
      </div>
      <input ref={file} type="file" accept=".json,.rtb,application/json" hidden onChange={(e) => (e.target.files?.[0] && importFile(e.target.files[0]), (e.target.value = ""))} />
    </>
  );
}
const pendingDelete = { current: null as string | null };

/* ---------------- board ---------------- */
function BoardView({ id }: { id: string }) {
  const [board, setBoard] = useState<{ name: string; items: Item[]; meta: BoardMeta; createdAt?: string; updatedAt?: string } | null>(null);
  const history = useMemo<HistoryBridge>(
    () => ({
      list: () => api(`/api/boards/${id}/versions`),
      get: async (v) => (await api<{ items: unknown[] }>(`/api/boards/${id}/versions/${v}`)).items,
      save: async (name) => {
        // save the latest edits first so the version includes them
        await new Promise((r) => setTimeout(r, 700));
        await api(`/api/boards/${id}/versions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      },
    }),
    [id],
  );
  const [err, setErr] = useState<string | null>(null);
  const [status, setStatus] = useState<"saved" | "saving" | "error">("saved");

  useEffect(() => {
    api<{ name: string; items: unknown[]; meta?: BoardMeta; createdAt: string; updatedAt: string }>(`/api/boards/${id}`).then(
      (b) => {
        setBoard({ name: b.name, items: sanitize(b.items), meta: b.meta ?? {}, createdAt: b.createdAt, updatedAt: b.updatedAt });
        document.title = `${b.name} · Tackboard`;
      },
      (e) => setErr(e.message),
    );
  }, [id]);

  const store = useMemo(() => (board ? new MemoryStore(board.items, board.meta) : null), [board === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // autosave a moment after each change
  useEffect(() => {
    if (!store) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const save = (keepalive = false) => {
      setStatus("saving");
      return fetch(`/api/boards/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: store.list(), meta: store.getMeta() }), keepalive })
        .then((r) => setStatus(r.ok ? "saved" : "error"))
        .catch(() => setStatus("error"));
    };
    const off = store.subscribe(() => {
      if (t) clearTimeout(t);
      setStatus("saving");
      t = setTimeout(() => {
        t = null;
        save();
      }, 600);
    });
    const flush = () => {
      if (t) {
        clearTimeout(t);
        t = null;
        save(true);
      }
    };
    addEventListener("pagehide", flush);
    addEventListener("hashchange", flush);
    return () => {
      off();
      flush();
      removeEventListener("pagehide", flush);
      removeEventListener("hashchange", flush);
    };
  }, [store, id]);

  if (err)
    return (
      <div className="center-page">
        <div className="card panel">
          <h1>Can't open this board</h1>
          <p className="muted">{err}</p>
          <a className="btn pri" href="#/">
            All boards
          </a>
        </div>
      </div>
    );
  if (!board || !store) return <div className="center-page muted">Opening…</div>;

  return (
    <BoardCanvas
      store={store}
      name={board.name}
      uploader={uploader}
      ai={ai}
      boardKey={id}
      mediaUploader={mediaUploader}
      meId="local"
      history={history}
      info={{ created: board.createdAt, updated: board.updatedAt, location: "This computer (Show files → boards)" }}
      onNewBoard={async () => (location.hash = `#/b/${(await createBoard("Untitled board")).id}`)}
      onDuplicateBoard={async () => {
        const name = (document.querySelector("input.name") as HTMLInputElement | null)?.value || board.name;
        location.hash = `#/b/${(await api<{ id: string }>("/api/boards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: `Copy of ${name}`, items: store.list(), meta: store.getMeta() }) })).id}`;
      }}
      onDeleteBoard={async () => {
        await api(`/api/boards/${id}`, { method: "DELETE" });
        location.hash = "#/";
      }}
      onRename={async (name) => {
        await fetch(`/api/boards/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
        document.title = `${name} · Tackboard`;
      }}
      miroImport={async (b, token, raw) => {
        const r = await fetch("/api/import/miro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ board: b, token, raw }) });
        if (!r.ok) throw new Error((await r.text()) || "Import failed");
        return r.json();
      }}
      left={
        <a href="#/" className="ib" title="All boards" aria-label="All boards">
          <Icon name="back" />
        </a>
      }
      right={
        <span className={`save ${status}`} role="status">
          {status === "saved" ? "Saved" : status === "saving" ? "Saving…" : "Not saved: is Tackboard still running?"}
        </span>
      }
    />
  );
}

function Mark() {
  return (
    <span className="mark" aria-hidden>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="#1d1d1f">
        <circle cx="12" cy="9" r="6" />
        <path d="M11 14h2v9h-2z" />
      </svg>
    </span>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
