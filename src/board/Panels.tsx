"use client";
import { getLang } from "@/i18n/i18n";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { checkBoard } from "./a11y";
import { sanitize } from "./draw";
import type { BoardEngine } from "./engine";
import type { BoardMeta, BoardStatus, Item } from "./types";

/* ================= shared bits ================= */

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"box panel" + (wide ? " wide" : "")} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
const label = (i: Item) => (i.type === "table" ? (i.rows ?? []).flat().filter(Boolean).join(" · ") : i.text || i.icon || i.type).replace(/\s+/g, " ").slice(0, 70) || i.type;
const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleString(getLang(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

export const STATUS: Record<BoardStatus, { label: string; color: string }> = {
  progress: { label: "In progress", color: "#2f5bff" },
  review: { label: "In review", color: "#f76b15" },
  approved: { label: "Approved", color: "#12a594" },
  archived: { label: "Archived", color: "#868e96" },
};

/* ================= Engage: timer + voting ================= */

function beep() {
  try {
    const a = new AudioContext();
    const o = a.createOscillator(),
      g = a.createGain();
    o.connect(g);
    g.connect(a.destination);
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.8);
    o.start();
    o.stop(a.currentTime + 0.8);
  } catch {}
}
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The live timer chip and voting banner everyone sees, at the top of the board. */
export function EngageStrip({ eng, meta, readonly, onOpen }: { eng: BoardEngine; meta: BoardMeta; readonly: boolean; onOpen: () => void }) {
  const [, tick] = useState(0);
  const rang = useRef<number | null>(null);
  const t = meta.timer;
  useEffect(() => {
    if (!t?.end) return;
    const i = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(i);
  }, [t?.end]);
  const left = t ? (t.end ? t.end - Date.now() : (t.left ?? t.dur)) : 0;
  useEffect(() => {
    if (t?.end && left <= 0 && rang.current !== t.end) {
      rang.current = t.end;
      beep();
    }
  });
  const v = meta.vote;
  const mine = v?.votes[eng.meId]?.length ?? 0;
  if (!t && !v) return null;
  return (
    <div className="engage-strip">
      {t && (
        <button className={"chip-live" + (t.end && left <= 0 ? " done" : "")} onClick={onOpen} title="Timer">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <circle cx="12" cy="13" r="8" />
            <path d="M12 9v4l2 2M9 2h6" />
          </svg>
          <b>{t.end && left <= 0 ? "Time's up" : mmss(left)}</b>
          {!t.end && <span>paused</span>}
        </button>
      )}
      {v && (
        <div className="chip-live vote">
          {v.active ? (
            <>
              <b>Voting</b>
              <span>
                Click items to vote · {Math.max(0, v.per - mine)} of {v.per} left
              </span>
            </>
          ) : (
            <>
              <b>Vote results</b>
              <span>{Object.values(v.votes).reduce((a, b) => a + b.length, 0)} votes</span>
            </>
          )}
          {!readonly && (
            <button className="link" onClick={onOpen}>
              {v.active ? "End…" : "See results"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Settings for the timer and voting. */
export type FollowCtl = { leader: string | null; isMe: boolean; following: boolean; others: number; lead(): void; stopLead(): void; setFollowing(on: boolean): void };
const STAMPS = ["👍", "⭐", "✅", "❌", "❤️", "+1", "❓", "🎯", "🔥", "💡", "🚩", "🏆"];

export function EngagePanel({ eng, meta, onClose, follow }: { eng: BoardEngine; meta: BoardMeta; onClose: () => void; follow?: FollowCtl }) {
  const [mins, setMins] = useState(5);
  const [per, setPer] = useState(3);
  const t = meta.timer,
    v = meta.vote;
  const counts = eng.voteCounts();
  const ranked = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => ({ it: eng.store.get(id), n }))
    .filter((x) => x.it);
  const voters = v ? Object.values(v.votes).filter((x) => x.length).length : 0;
  return (
    <Modal title="Engage" onClose={onClose}>
      <h3>Timer</h3>
      <p className="muted small">Everyone on the board sees the countdown, with a sound when it ends.</p>
      <div className="row">
        {[1, 3, 5, 10, 15].map((m) => (
          <button key={m} className={"chip" + (mins === m ? " on" : "")} onClick={() => setMins(m)}>
            {m} min
          </button>
        ))}
        <input className="field" type="number" min={1} max={180} value={mins} onChange={(e) => setMins(Math.max(1, Math.min(180, +e.target.value || 1)))} aria-label="Minutes" style={{ width: 80 }} />
      </div>
      <div className="row">
        <button className="btn pri" onClick={() => eng.setMeta({ timer: { dur: mins * 60000, end: Date.now() + mins * 60000 } })}>
          Start {mins} min
        </button>
        {t?.end && (
          <button className="btn" onClick={() => eng.setMeta({ timer: { dur: t.dur, left: Math.max(0, t.end! - Date.now()) } })}>
            Pause
          </button>
        )}
        {t && !t.end && (
          <button className="btn" onClick={() => eng.setMeta({ timer: { dur: t.dur, end: Date.now() + (t.left ?? t.dur) } })}>
            Resume
          </button>
        )}
        {t?.end && (
          <button className="btn" onClick={() => eng.setMeta({ timer: { ...t, end: t.end! + 60000 } })}>
            +1 min
          </button>
        )}
        {t && (
          <button className="btn" onClick={() => eng.setMeta({ timer: undefined })}>
            Stop
          </button>
        )}
      </div>

      <h3>Voting</h3>
      {!v && (
        <>
          <p className="muted small">Each person clicks the stickies, shapes or cards they like. Votes are shown when the session ends.</p>
          <div className="row">
            <label className="small">
              Votes per person{" "}
              <input className="field" type="number" min={1} max={20} value={per} onChange={(e) => setPer(Math.max(1, Math.min(20, +e.target.value || 1)))} style={{ width: 80 }} />
            </label>
            <button className="btn pri" onClick={() => (eng.setMeta({ vote: { active: true, per, votes: {} } }), onClose())}>
              Start voting
            </button>
          </div>
        </>
      )}
      {v && (
        <>
          <p className="small">
            {v.active ? "Voting is open." : "Voting has ended."} {voters} {voters === 1 ? "person has" : "people have"} voted.
          </p>
          {!!ranked.length && (
            <ol className="results">
              {ranked.slice(0, 15).map(({ it, n }) => (
                <li key={it!.id}>
                  <button className="link" onClick={() => (eng.focusItem(it!.id), onClose())}>
                    {label(it!)}
                  </button>
                  <b>{n}</b>
                </li>
              ))}
            </ol>
          )}
          <div className="row">
            {v.active ? (
              <button className="btn pri" onClick={() => eng.setMeta({ vote: { ...v, active: false, results: true } })}>
                End voting and show results
              </button>
            ) : (
              <button className="btn" onClick={() => eng.setMeta({ vote: { ...v, active: true, results: false } })}>
                Reopen voting
              </button>
            )}
            <button className="btn" onClick={() => eng.setMeta({ vote: undefined })}>
              Clear votes
            </button>
          </div>
        </>
      )}

      <h3>Private mode</h3>
      <p className="muted small">While it's on, everything people add is hidden from the others (they see a grey &ldquo;Private&rdquo; card) until you reveal it. Good for silent brainstorming and honest retros.</p>
      <div className="row">
        {meta.priv?.on ? (
          <button className="btn pri" onClick={() => eng.setPrivate(false)}>
            Reveal everything and end private mode
          </button>
        ) : (
          <button className="btn" onClick={() => (eng.setPrivate(true), onClose())}>
            Start private mode
          </button>
        )}
      </div>

      {follow && (
        <>
          <h3>Bring everyone to you</h3>
          <p className="muted small">Everyone on the board follows your view as you move and zoom, until you stop or they choose to stop following.</p>
          <div className="row">
            {follow.isMe ? (
              <button className="btn pri" onClick={follow.stopLead}>
                Stop leading
              </button>
            ) : (
              <button className="btn" disabled={!follow.others} onClick={() => (follow.lead(), onClose())}>
                {follow.others ? "Everyone follow me" : "Nobody else is here right now"}
              </button>
            )}
          </div>
        </>
      )}

      <h3>Stamps</h3>
      <p className="muted small">Click a stamp to put it on the selected item (or the middle of the screen).</p>
      <div className="stamps">
        {STAMPS.map((st) => (
          <button key={st} className="emo" aria-label={`Stamp ${st}`} onClick={() => eng.stamp(st)}>
            {st}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/* ================= history ================= */

export type HistoryBridge = {
  list(): Promise<{ id: string; at: number; count: number; name?: string }[]>;
  get(id: string): Promise<unknown[]>;
  save(name: string): Promise<void>;
};

export function HistoryPanel({ bridge, onRestore, onClose }: { bridge: HistoryBridge; onRestore: (items: unknown[], when: string) => void; onClose: () => void }) {
  const [list, setList] = useState<Awaited<ReturnType<HistoryBridge["list"]>> | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const load = () => bridge.list().then(setList, (e) => setErr(e.message));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Modal title="Version history" onClose={onClose}>
      <p className="muted small">A version is saved automatically every 10 minutes while the board changes. Restoring replaces the board with that version; Ctrl+Z undoes it.</p>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await bridge.save(name.trim() || "Saved version");
            setName("");
            load();
          } catch (x) {
            setErr((x as Error).message);
          }
        }}
      >
        <input className="field grow" placeholder="Name this version (e.g. Before workshop)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Version name" />
        <button className="btn pri">Save version now</button>
      </form>
      {err && <p className="err">{err}</p>}
      {!list ? (
        <p className="muted">Loading…</p>
      ) : !list.length ? (
        <p className="muted">No versions yet. They appear as the board changes.</p>
      ) : (
        <ul className="versions">
          {list.map((v) => (
            <li key={v.id}>
              <span className="grow">
                <b>{v.name || ago(v.at)}</b>
                <small className="muted">
                  {v.name ? `${ago(v.at)} · ` : ""}
                  {v.count} items
                </small>
              </span>
              <button
                className="btn"
                onClick={async () => {
                  try {
                    onRestore(await bridge.get(v.id), v.name || ago(v.at));
                    onClose();
                  } catch (x) {
                    setErr((x as Error).message);
                  }
                }}
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/* ================= details ================= */

export function DetailsModal({ eng, name, info, onClose }: { eng: BoardEngine; name: string; info?: { owner?: string; created?: string; updated?: string; location?: string }; onClose: () => void }) {
  const items = eng.store.list();
  const by = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) m.set(i.type, (m.get(i.type) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const status = eng.store.getMeta().status;
  const bytes = JSON.stringify(items).length;
  return (
    <Modal title="Board details" onClose={onClose}>
      <dl className="keys">
        <dt>Name</dt>
        <dd>{name}</dd>
        <dt>Status</dt>
        <dd>{status ? STATUS[status].label : "No status"}</dd>
        {info?.owner && (
          <>
            <dt>Owner</dt>
            <dd>{info.owner}</dd>
          </>
        )}
        {info?.created && (
          <>
            <dt>Created</dt>
            <dd>{new Date(info.created).toLocaleString(getLang())}</dd>
          </>
        )}
        {info?.updated && (
          <>
            <dt>Last saved</dt>
            <dd>{new Date(info.updated).toLocaleString(getLang())}</dd>
          </>
        )}
        {info?.location && (
          <>
            <dt>Stored</dt>
            <dd>{info.location}</dd>
          </>
        )}
        <dt>Items</dt>
        <dd>
          {items.length} ({by.map(([t, n]) => `${n} ${t}`).join(", ") || "empty"})
        </dd>
        <dt>Size</dt>
        <dd>{bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`}</dd>
      </dl>
      <div className="row">
        <span className="sp" />
        <button className="btn pri" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

/* ================= catch up ================= */

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
};
const seenKey = (k: string) => `tackboard.seen.${k}`;
/** Items in the same cleaned-up form they have after loading, so a reload doesn't count as a change. */
const norm = (i: Item) => {
  try {
    return sanitize([i])[0] ?? i;
  } catch {
    return i;
  }
};
/** JSON with sorted keys and no undefined values, so the same item always hashes the same. */
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v as object)
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
          .join(",")}}`
      : JSON.stringify(v);
/** Remembers what the board looked like, for "Catch up" next time. */
export function rememberSeen(boardKey: string, items: Item[]) {
  try {
    localStorage.setItem(seenKey(boardKey), JSON.stringify({ at: Date.now(), h: Object.fromEntries(items.map((i) => [i.id, hash(stable(norm(i)))])) }));
  } catch {}
}
export function changesSince(boardKey: string, items: Item[]) {
  let seen: { at: number; h: Record<string, number> } | null = null;
  try {
    seen = JSON.parse(localStorage.getItem(seenKey(boardKey)) || "null");
  } catch {}
  if (!seen) return null;
  const added: Item[] = [],
    changed: Item[] = [];
  for (const i of items) {
    if (!(i.id in seen.h)) added.push(i);
    else if (seen.h[i.id] !== hash(stable(norm(i)))) changed.push(i);
  }
  const ids = new Set(items.map((i) => i.id));
  const removed = Object.keys(seen.h).filter((id) => !ids.has(id)).length;
  return { at: seen.at, added: added.filter((i) => i.type !== "line"), changed: changed.filter((i) => i.type !== "line"), removed };
}

export function CatchUpPanel({ eng, data, onClose }: { eng: BoardEngine; data: NonNullable<ReturnType<typeof changesSince>>; onClose: () => void }) {
  const rows = [...data.added.map((i) => ({ i, k: "New" })), ...data.changed.map((i) => ({ i, k: "Changed" }))];
  return (
    <Modal title="Catch up" onClose={onClose}>
      <p className="muted small">
        Since your last visit ({ago(data.at)}): {data.added.length} new, {data.changed.length} changed, {data.removed} removed.
      </p>
      {rows.length ? (
        <ul className="versions">
          {rows.slice(0, 60).map(({ i, k }) => (
            <li key={i.id}>
              <span className={"tag " + (k === "New" ? "new" : "chg")}>{k}</span>
              <span className="grow">{label(i)}</span>
              <button className="btn" onClick={() => eng.focusItem(i.id)}>
                Show
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing new.</p>
      )}
      <div className="row">
        <span className="sp" />
        <button className="btn pri" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/* ================= accessibility checker ================= */

export function A11yPanel({ eng, onClose }: { eng: BoardEngine; onClose: () => void }) {
  const issues = useMemo(() => checkBoard(eng.store.list(), (id) => eng.store.get(id)), [eng]);
  return (
    <Modal title="Accessibility checker" onClose={onClose}>
      {issues.length ? (
        <>
          <p className="muted small">{issues.length} things to look at. These help people with low vision, colour blindness or screen readers.</p>
          <ul className="versions">
            {issues.slice(0, 80).map((x, k) => (
              <li key={k}>
                <span className="grow small">{x.text}</span>
                <button className="btn" onClick={() => eng.focusItem(x.id)}>
                  Show
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>No problems found: text contrast, text size and labels look good.</p>
      )}
      <div className="row">
        <span className="sp" />
        <button className="btn pri" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/* ================= links (prototypes) ================= */

export function LinkPopover({ eng, current, onClose }: { eng: BoardEngine; current?: string; onClose: () => void }) {
  const frames = eng.frames();
  const [url, setUrl] = useState(current && !current.startsWith("#") ? current : "");
  const set = (link?: string) => {
    eng.updateSelected((i) => (i.type === "line" ? null : { link }));
    onClose();
  };
  return (
    <div className="link-pop panel" onPointerDown={(e) => e.stopPropagation()}>
      <p className="fly-h">Link to</p>
      {frames.length ? (
        <div className="list">
          {frames.map((f) => (
            <button key={f.id} aria-pressed={current === `#${f.id}`} onClick={() => set(`#${f.id}`)}>
              <span>{f.text || "Frame"}</span>
              <small>frame</small>
            </button>
          ))}
        </div>
      ) : (
        <p className="muted small">Add frames to link screens together (Formats → Prototype).</p>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (/^https?:\/\//.test(url)) set(url);
        }}
      >
        <input className="field grow" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Web address" />
        <button className="btn">Set</button>
      </form>
      {current && (
        <button className="btn" style={{ width: "100%", marginTop: 8 }} onClick={() => set(undefined)}>
          Remove link
        </button>
      )}
      <p className="muted small" style={{ marginTop: 8 }}>
        Ctrl+click follows a link; when presenting, a click does.
      </p>
    </div>
  );
}
