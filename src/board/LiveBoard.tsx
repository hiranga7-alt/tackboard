"use client";
import { t } from "@/i18n/i18n";

import { createClient, LiveMap, LiveObject, type JsonObject, type Room } from "@liveblocks/client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { deleteBoard, duplicateBoard, renameBoard } from "@/app/actions";
import { createBoardWith, deleteTemplate, listBoards, listTemplates, saveTemplate } from "@/app/home-actions";
import { blueprintBoards, markNew, touchOpened, type TemplateStore } from "./catalog";
import type { FollowCtl } from "./Panels";
import { CallDock } from "./Call";
import { Bell } from "@/home/Bell";
import { BoardCanvas } from "./BoardCanvas";
import type { BoardEngine } from "./engine";
import { Icon } from "./icons";
import { ShareDialog } from "./ShareDialog";
import { LiveStore } from "./store";
import { serverUploader } from "./images";
import type { AiBridge } from "./AiPanel";
import type { HistoryBridge } from "./Panels";
import type { Item, OtherUser, Pt } from "./types";

type View = { cx: number; cy: number; z: number };
type Presence = { cursor: Pt | null; sel: string[]; laser?: Pt[] | null; view?: View | null };
type UserInfo = { name?: string; color?: string; avatar?: string };

let client: ReturnType<typeof createClient> | null = null;
const getClient = () => (client ??= createClient({ authEndpoint: "/api/liveblocks-auth", throttle: 40 }));

type Props = {
  boardId: string;
  meId: string;
  info?: { owner?: string; created?: string; updated?: string };
  name: string;
  role: "owner" | "editor" | "commenter" | "viewer";
  snapshot: Item[];
  me: string;
  /** People who can be @mentioned (the owner and everyone the board is shared with). */
  members?: { name: string; email?: string }[];
};

export function LiveBoard({ boardId, name: initialName, role, snapshot, me, meId, info, members = [] }: Props) {
  const [store, setStore] = useState<LiveStore | null>(null);
  const storeRef = useRef<LiveStore | null>(null);
  storeRef.current = store;
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("connecting");
  const [people, setPeople] = useState<OtherUser[]>([]);
  const [name, setName] = useState(initialName);
  const [share, setShare] = useState(false);
  const [roomState, setRoomState] = useState<Room | null>(null);
  const engRef = useRef<BoardEngine | null>(null);
  const roomRef = useRef<Room | null>(null);
  const readonly = role === "viewer" || role === "commenter";
  const canComment = role !== "viewer";
  // commenters' comments go through the server, one request at a time so they arrive in order
  const commentWriter = useMemo(() => {
    let q: Promise<unknown> = Promise.resolve();
    const send = (body: object) =>
      (q = q.then(() => fetch(`/api/boards/${boardId}/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {})));
    return { set: (items: Item[]) => void send({ set: items }), remove: (ids: string[]) => void send({ remove: ids }) };
  }, [boardId]);
  const notify = (body: object) => fetch(`/api/boards/${boardId}/notify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
  const router = useRouter();
  const uploader = useMemo(() => serverUploader(boardId), [boardId]);
  const history = useMemo<HistoryBridge>(
    () => ({
      list: async () => {
        const r = await fetch(`/api/boards/${boardId}/versions`);
        if (!r.ok) throw new Error((await r.text()) || "Couldn't load versions");
        return r.json();
      },
      get: async (v) => {
        const r = await fetch(`/api/boards/${boardId}/versions/${v}`);
        if (!r.ok) throw new Error((await r.text()) || "Couldn't load that version");
        return (await r.json()).items;
      },
      save: async (name) => {
        const r = await fetch(`/api/boards/${boardId}/versions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, items: storeRef.current?.list() }) });
        if (!r.ok) throw new Error((await r.text()) || "Couldn't save the version");
      },
    }),
    [boardId],
  );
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
      initialStorage: { items: new LiveMap(snapshot.map((i) => [i.id, i as unknown as JsonObject])), meta: new LiveObject({}) } as never,
    } as never) as unknown as { room: Room; leave: () => void };
    roomRef.current = room;
    setRoomState(room);
    let alive = true;

    room
      .getStorage()
      .then(({ root }) => {
        if (!alive) return;
        const r = root as unknown as { get(k: string): unknown; set(k: string, v: unknown): void };
        // rooms created before board settings existed get a meta object the first time an editor opens them
        if (!r.get("meta") && !readonly) r.set("meta", new LiveObject({}));
        setStore(new LiveStore(room, r.get("items") as LiveMap<string, JsonObject>, r.get("meta") as LiveObject<JsonObject> | undefined));
      })
      .catch((e) => setError(String(e?.message || e)));

    const offOthers = room.subscribe("others", (others) => {
      const list: OtherUser[] = others.map((o) => {
        const p = o.presence as unknown as Presence;
        const info = (o.info ?? {}) as UserInfo;
        return { connectionId: o.connectionId, name: info.name || "Guest", color: info.color || "#888", cursor: p?.cursor ?? null, sel: p?.sel ?? [], laser: p?.laser ?? null };
      });
      engRef.current?.setOthers(list);
      setPeople(list);
      viewsRef.current = new Map(others.map((o) => [String(o.connectionId), ((o.presence as unknown as Presence)?.view ?? null) as View | null]));
      followTick();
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
    e.onView = (v) => {
      const r = roomRef.current;
      if (r && leadRef.current?.id === myConn()) r.updatePresence({ view: v } as never);
    };
    e.setOthers(people);
    e.onPresence = (cursor, sel) => {
      const r = roomRef.current;
      if (!r) return;
      r.updatePresence((cursor === undefined ? { sel } : { cursor, sel }) as never);
    };
    e.onLaser = (pts) => roomRef.current?.updatePresence({ laser: pts } as never);
  };

  // ---- follow the presenter ----
  const viewsRef = useRef(new Map<string, View | null>());
  const leadRef = useRef<{ id: string; name: string } | null>(null);
  const [lead, setLead] = useState<{ id: string; name: string } | null>(null);
  const [following, setFollowing] = useState(true);
  const followingRef = useRef(true);
  followingRef.current = following;
  const myConn = () => String((roomRef.current as unknown as { getSelf(): { connectionId: number } | null })?.getSelf()?.connectionId ?? "");
  function followTick() {
    const l = leadRef.current;
    if (!l || !followingRef.current || l.id === myConn()) return;
    const v = viewsRef.current.get(l.id);
    if (v) engRef.current?.followView(v);
  }
  useEffect(() => {
    if (!store) return;
    const read = () => {
      const l = store.getMeta().lead ?? null;
      // a leader who left the board no longer leads
      const cur = l && (l.id === myConn() || viewsRef.current.has(l.id)) ? l : null;
      if (JSON.stringify(cur) !== JSON.stringify(leadRef.current)) {
        leadRef.current = cur;
        setLead(cur);
        setFollowing(true);
        if (cur?.id === myConn()) {
          // announce my current view straight away
          engRef.current?.announceView();
        } else roomRef.current?.updatePresence({ view: null } as never);
      }
    };
    read();
    const off = store.subscribe(read);
    const t = setInterval(read, 3000);
    return () => {
      off();
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);
  const follow: FollowCtl = {
    leader: lead?.name ?? null,
    isMe: !!lead && lead.id === myConn(),
    following,
    others: people.length,
    lead: () => {
      store?.setMeta({ lead: { id: myConn(), name: me || "Someone" } });
    },
    stopLead: () => {
      store?.setMeta({ lead: null });
      roomRef.current?.updatePresence({ view: null } as never);
    },
    setFollowing: (on) => {
      setFollowing(on);
      followingRef.current = on;
      if (on) followTick();
    },
  };

  const templates = useMemo<TemplateStore>(() => ({ list: () => listTemplates(), save: (n, items) => saveTemplate(n, items), remove: (id) => deleteTemplate(id) }), []);
  const nav = useMemo(() => ({ list: () => listBoards(), href: (id: string) => `/b/${id}`, home: "/boards" }), []);
  useEffect(() => touchOpened(boardId), [boardId]);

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
        meId={meId}
        boardKey={boardId}
        history={history}
        info={info}
        mediaUploader={
          readonly
            ? undefined
            : async (blob, onProgress) => {
                const { upload } = await import("@vercel/blob/client");
                const ext = blob.type.includes("mp4") ? "mp4" : "webm";
                const r = await upload(`boards/${boardId}/talktrack.${ext}`, blob, {
                  access: "public",
                  handleUploadUrl: "/api/upload/video",
                  clientPayload: boardId,
                  onUploadProgress: (p) => onProgress?.(Math.round(p.percentage)),
                });
                return r.url;
              }
        }
        ai={ai}
        onNewBoard={async () => {
          const id = await createBoardWith({ name: t("Untitled board") });
          markNew(id);
          router.push(`/b/${id}`);
        }}
        templates={templates}
        boards={nav}
        follow={follow}
        canComment={canComment}
        commentWriter={role === "commenter" ? commentWriter : undefined}
        people={members}
        onMention={(who, text) => void notify({ kind: "mention", emails: who.map((p) => p.email).filter(Boolean), text })}
        onComment={(text) => void notify({ kind: "comment", text })}
        activity={async () => {
          const r = await fetch(`/api/boards/${boardId}/activity`);
          if (!r.ok) throw new Error("Couldn't load activity");
          return r.json();
        }}
        onBlueprint={async (bp) => {
          const made = await blueprintBoards(bp);
          let first = "";
          for (const b of made) first ||= await createBoardWith({ name: b.name, items: b.items, space: bp.name });
          router.push(`/b/${first}`);
        }}
        onDuplicateBoard={async () => {
          // save the latest copy first so the duplicate is up to date
          await fetch(`/api/boards/${boardId}/snapshot`, { method: "PUT", body: JSON.stringify({ items: store.list() }) }).catch(() => {});
          await duplicateBoard(boardId);
        }}
        onDeleteBoard={
          role === "owner"
            ? async () => {
                await deleteBoard(boardId);
                router.push("/boards");
              }
            : undefined
        }
        miroImport={async (board, token, raw) => {
          const res = await fetch("/api/import/miro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ board, token, target: boardId, raw }) });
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
            <Bell />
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
      {roomState && store && <CallDock room={roomState} />}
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
