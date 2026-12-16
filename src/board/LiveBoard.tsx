"use client";

import { createClient, LiveMap, type JsonObject, type Room } from "@liveblocks/client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { renameBoard } from "@/app/actions";
import { BoardCanvas } from "./BoardCanvas";
import type { BoardEngine } from "./engine";
import { Icon } from "./icons";
import { ShareDialog } from "./ShareDialog";
import { LiveStore } from "./store";
import { serverUploader } from "./images";
import type { AiBridge } from "./AiPanel";
import type { Item, OtherUser, Pt } from "./types";

type Presence = { cursor: Pt | null; sel: string[] };
type UserInfo = { name?: string; color?: string; avatar?: string };

let client: ReturnType<typeof createClient> | null = null;
const getClient = () => (client ??= createClient({ authEndpoint: "/api/liveblocks-auth", throttle: 40 }));

type Props = {
  boardId: string;
  name: string;
  role: "owner" | "editor" | "viewer";
  snapshot: Item[];
  me: string;
};

export function LiveBoard({ boardId, name: initialName, role, snapshot, me }: Props) {
  const [store, setStore] = useState<LiveStore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("connecting");
  const [people, setPeople] = useState<OtherUser[]>([]);
  const [name, setName] = useState(initialName);
  const [share, setShare] = useState(false);
  const engRef = useRef<BoardEngine | null>(null);
  const roomRef = useRef<Room | null>(null);
  const readonly = role === "viewer";
  const uploader = useMemo(() => serverUploader(boardId), [boardId]);
  const ai = useMemo<AiBridge>(
    () => ({
      status: () => fetch("/api/ai").then((r) => r.json()),
      setupHint: "Ask whoever runs this Tackboard to add ANTHROPIC_API_KEY (Claude) or OPENAI_API_KEY (ChatGPT) to its environment variables.",
      run: async (req) => {
        const r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...req, boardId }) });
        if (!r.ok) throw new Error((await r.text()) || "The AI request failed.");
        return r.json();
      },
    }),
    [boardId],
  );

  useEffect(() => {
    const { room, leave } = getClient().enterRoom(`board:${boardId}`, {
      initialPresence: { cursor: null, sel: [] } as Presence,
      // Used only the very first time a room is created: seeds it from the saved snapshot.
      initialStorage: { items: new LiveMap(snapshot.map((i) => [i.id, i as unknown as JsonObject])) } as never,
    } as never) as unknown as { room: Room; leave: () => void };
    roomRef.current = room;
    let alive = true;

    room
      .getStorage()
      .then(({ root }) => {
        if (alive) setStore(new LiveStore(room, (root as unknown as { get(k: "items"): LiveMap<string, JsonObject> }).get("items")));
      })
      .catch((e) => setError(String(e?.message || e)));

    const offOthers = room.subscribe("others", (others) => {
      const list: OtherUser[] = others.map((o) => {
        const p = o.presence as unknown as Presence;
        const info = (o.info ?? {}) as UserInfo;
        return { connectionId: o.connectionId, name: info.name || "Guest", color: info.color || "#888", cursor: p?.cursor ?? null, sel: p?.sel ?? [] };
      });
      engRef.current?.setOthers(list);
      setPeople(list);
    });
    const offStatus = room.subscribe("status", setStatus);
    const offErr = room.subscribe("error", (e) => setError(e.message || "Couldn't connect to this board."));

    return () => {
      alive = false;
      offOthers();
      offStatus();
      offErr();
      leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);

  // Save a copy of the board to Neon a few seconds after changes stop.
  useEffect(() => {
    if (!store || readonly) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const save = (keepalive = false) =>
      fetch(`/api/boards/${boardId}/snapshot`, { method: "PUT", body: JSON.stringify({ items: store.list() }), keepalive }).catch(() => {});
    const off = store.subscribe(() => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        t = null;
        save();
      }, 4000);
    });
    const flush = () => {
      if (t) {
        clearTimeout(t);
        t = null;
        save(true);
      }
    };
    addEventListener("pagehide", flush);
    return () => {
      off();
      flush();
      removeEventListener("pagehide", flush);
    };
  }, [store, boardId, readonly]);

  const onEngine = (e: BoardEngine) => {
    engRef.current = e;
    e.setOthers(people);
    e.onPresence = (cursor, sel) => {
      const r = roomRef.current;
      if (!r) return;
      r.updatePresence((cursor === undefined ? { sel } : { cursor, sel }) as never);
    };
  };

  if (error)
    return (
      <div className="center-page">
        <div className="card panel">
          <h1>Can't open this board</h1>
          <p className="muted">{error}</p>
          <Link className="btn pri" href="/boards">
            Back to boards
          </Link>
        </div>
      </div>
    );
  if (!store)
    return (
      <div className="center-page">
        <p className="muted">Connecting to board…</p>
      </div>
    );

  const uniq = [...new Map(people.map((p) => [p.name + p.color, p])).values()];

  return (
    <>
      <BoardCanvas
        store={store}
        readonly={readonly}
        name={name}
        onRename={
          readonly
            ? undefined
            : async (n) => {
                try {
                  setName(await renameBoard(boardId, n));
                } catch {}
              }
        }
        onEngine={onEngine}
        uploader={uploader}
        me={me}
        ai={ai}
        miroImport={async (board, token) => {
          const res = await fetch("/api/import/miro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ board, token, target: boardId }) });
          if (!res.ok) throw new Error((await res.text()) || "Import failed");
          return res.json();
        }}
        left={
          <Link href="/boards" className="ib" title="All boards" aria-label="All boards">
            <Icon name="back" />
          </Link>
        }
        right={
          <>
            {status !== "connected" && <span className="badge warn">{status === "reconnecting" ? "Reconnecting…" : "Offline"}</span>}
            <div className="avatars" aria-label={`${uniq.length} other people here`}>
              {uniq.slice(0, 5).map((p) => (
                <span key={p.connectionId} className="av" style={{ background: p.color }} title={p.name}>
                  {initials(p.name)}
                </span>
              ))}
              {uniq.length > 5 && <span className="av more">+{uniq.length - 5}</span>}
            </div>
            {role === "owner" && (
              <button className="tb pri" onClick={() => setShare(true)}>
                Share
              </button>
            )}
          </>
        }
      />
      {share && <ShareDialog boardId={boardId} onClose={() => setShare(false)} />}
    </>
  );
}

function initials(n: string) {
  return (
    n
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]!.toUpperCase())
      .join("") || "?"
  );
}
