"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import type { Item } from "./types";
import type { BoardsNav } from "./BoardCanvas";

/** A card for a web page or a video, linked to its address (Ctrl+click or present mode opens it). */
export function embedItems(rawUrl: string, title?: string): Item[] {
  let url = rawUrl.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("That doesn't look like a web address.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only web addresses (https://…) can be embedded.");
  const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/);
  const host = u.hostname.replace(/^www\./, "");
  if (yt)
    return [
      { id: "e-img", type: "image", z: 10, x: 0, y: 0, w: 480, h: 360, color: "#000000", src: `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`, link: url, text: title || "YouTube video" },
      { id: "e-cap", type: "text", z: 11, x: 0, y: 372, w: 480, h: 50, color: "ink", fs: 16, text: `▶ ${title || "YouTube video"} · Ctrl+click to watch` },
    ];
  return [
    { id: "e-card", type: "shape", shape: "round", z: 10, x: 0, y: 0, w: 440, h: 130, color: "#ffffff", bc: "#ced4da", ta: "l", fs: 16, link: url, text: `${title || host}\n${host}${u.pathname.length > 1 ? u.pathname.slice(0, 40) : ""}` },
    { id: "e-ic", type: "icon", z: 11, x: 372, y: 41, w: 48, h: 48, color: "#868e96", icon: "globe" },
  ];
}

export function EmbedModal({ onClose, onAdd, Modal }: { onClose: () => void; onAdd: (items: Item[]) => void; Modal: (p: { title: string; onClose: () => void; children: ReactNode }) => ReactNode }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title="Embed a link or video" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          try {
            onAdd(embedItems(url, title.trim() || undefined));
          } catch (x) {
            setErr((x as Error).message);
          }
        }}
      >
        <p className="muted">Paste a web page, document or YouTube link. It becomes a card on the board; Ctrl+click it (or click while presenting) to open it.</p>
        <label className="lbl">
          Address
          <input className="field" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </label>
        <label className="lbl">
          Title (optional)
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {err && <p className="err">{err}</p>}
        <div className="row">
          <span className="sp" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" disabled={!url.trim()}>
            Embed
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** The left panel inside a board: home, starred boards, spaces and recent boards. */
export function BoardsSidebar({ nav, current, onClose }: { nav: BoardsNav; current?: string; onClose: () => void }) {
  const [list, setList] = useState<Awaited<ReturnType<BoardsNav["list"]>> | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    nav.list().then(setList, () => setList([]));
  }, [nav]);
  const s = q.trim().toLowerCase();
  const shown = (list ?? []).filter((b) => !s || b.name.toLowerCase().includes(s));
  const starred = shown.filter((b) => b.starred);
  const spaces = [...new Set(shown.map((b) => b.space).filter((x): x is string => !!x))].sort();
  const link = (b: { id: string; name: string }) => (
    <a key={b.id} className="side-item" href={nav.href(b.id)} aria-current={b.id === current ? "page" : undefined}>
      {b.name}
    </a>
  );
  return (
    <aside className="bside panel" aria-label="Boards">
      <div className="row">
        <a className="side-item grow" href={nav.home}>
          <Icon name="home" size={16} /> Home
        </a>
        <button className="ib sm" onClick={onClose} aria-label="Hide sidebar" title="Hide sidebar">
          <Icon name="sidebar" size={16} />
        </button>
      </div>
      <input className="field" type="search" placeholder="Search boards" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search boards" />
      {!list && <p className="muted small">Loading…</p>}
      {starred.length > 0 && (
        <>
          <p className="side-h">Starred</p>
          {starred.map(link)}
        </>
      )}
      {spaces.map((sp) => (
        <details key={sp} open={shown.some((b) => b.space === sp && b.id === current)}>
          <summary className="side-h">
            <Icon name="folder" size={14} /> {sp}
          </summary>
          {shown.filter((b) => b.space === sp).map(link)}
        </details>
      ))}
      <p className="side-h">Recent</p>
      {shown.slice(0, 15).map(link)}
    </aside>
  );
}
