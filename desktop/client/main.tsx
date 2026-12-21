import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/noto-sans-sinhala";
import "../../src/app/globals.css";
import "./desktop.css";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { BoardCanvas } from "@/board/BoardCanvas";
import { sanitize } from "@/board/draw";
import { blueprintBoards, markNew, touchOpened, type Blueprint, type TemplateStore } from "@/board/catalog";
import type { BoardsNav } from "@/board/BoardCanvas";
import { Home, type HomeBackend } from "@/home/Home";
import { SyncPanel } from "./SyncPanel";
import { initI18n, t } from "@/i18n/i18n";
import type { HomeBoard } from "@/home/types";
import type { Uploader } from "@/board/images";
import type { AiBridge } from "@/board/AiPanel";
import type { HistoryBridge } from "@/board/Panels";
import { MemoryStore } from "@/board/store";
import { Icon } from "@/board/icons";
import type { BoardMeta, Item } from "@/board/types";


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
  return board ? <BoardView key={board} id={board} /> : <DesktopHome onQuit={() => setQuit(true)} />;
}

/* ---------------- home ---------------- */
const putBoard = (id: string, body: object) => fetch(`/api/boards/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const templates: TemplateStore = {
  list: () => api("/api/templates"),
  save: async (name, items) => {
    await api("/api/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, items }) });
  },
  remove: async (id) => {
    await api(`/api/templates/${id}`, { method: "DELETE" });
  },
};
const listBoards = () => api<HomeBoard[]>("/api/boards");
const boardsNav: BoardsNav = { list: listBoards, href: (id) => `#/b/${id}`, home: "#/" };
/** Makes the boards of a blueprint in a new space and shows it on the home page. */
async function makeBlueprint(bp: Blueprint) {
  let name = bp.name;
  const taken = new Set((await listBoards()).map((b) => b.space));
  for (let i = 2; taken.has(name); i++) name = `${bp.name} ${i}`;
  const made = await blueprintBoards(bp);
  let first = "";
  for (const b of made) {
    const id = (await api<{ id: string }>("/api/boards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: b.name, items: b.items, space: name }) })).id;
    first ||= id;
  }
  location.hash = `#/b/${first}`;
}

function DesktopHome({ onQuit }: { onQuit: () => void }) {
  const [ai, setAi] = useState(false);
  const [sync, setSync] = useState(false);
  const [homeKey, setHomeKey] = useState(0);
  useEffect(() => {
    document.title = "Tackboard";
    api<{ providers: string[] }>("/api/ai").then((s) => setAi(s.providers.length > 0), () => {});
  }, []);
  const backend = useMemo<HomeBackend>(
    () => ({
      ai,
      note: "Saved on this computer. Works without internet.",
      list: listBoards,
      create: async (o) => (await api<{ id: string }>("/api/boards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: o.name, items: o.items ?? [], space: o.space ?? "" }) })).id,
      href: (id) => `#/b/${id}`,
      star: async (id, on) => void (await putBoard(id, { starred: on })),
      move: async (id, sp) => void (await putBoard(id, { space: sp })),
      remove: async (b) => {
        await api(`/api/boards/${b.id}`, { method: "DELETE" });
        return `Moved “${b.name}” to the trash folder (Show files → trash).`;
      },
      uploader,
      templates,
      actions: (
        <>
          <button className="btn" onClick={() => setSync(true)}>
            Backups &amp; sync
          </button>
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
        </>
      ),
    }),
    [ai, onQuit],
  );
  return (
    <>
      <Home key={homeKey} backend={backend} />
      {sync && <SyncPanel onClose={() => setSync(false)} onChanged={() => setHomeKey((k) => k + 1)} />}
    </>
  );
}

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
        touchOpened(id);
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
      onNewBoard={async () => {
        const nid = (await createBoard(t("Untitled board"))).id;
        markNew(nid);
        location.hash = `#/b/${nid}`;
      }}
      templates={templates}
      onBlueprint={makeBlueprint}
      boards={boardsNav}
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

// Apply the saved language first so the app never flashes in English.
void initI18n().finally(() => createRoot(document.getElementById("root")!).render(<App />));
