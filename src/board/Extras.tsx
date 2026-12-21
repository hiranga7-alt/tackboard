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
    <a key={b.id} className="side-item" href={nav.href(b.id)} aria-current={b.id === current ? "page" : undefined} translate="no">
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

/** The embeddable address for links that offer a live viewer (Figma, Google files, video), else null. */
export function livePreviewUrl(link: string | undefined): { url: string; kind: string } | null {
  if (!link || !/^https:\/\//.test(link)) return null;
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return null;
  }
  const h = u.hostname.replace(/^www\./, "");
  let m: RegExpMatchArray | null;
  if ((m = link.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/))) return { url: `https://www.youtube-nocookie.com/embed/${m[1]}`, kind: "YouTube" };
  if (h === "vimeo.com" && (m = u.pathname.match(/^\/(\d+)/))) return { url: `https://player.vimeo.com/video/${m[1]}`, kind: "Vimeo" };
  if (h === "loom.com" && (m = u.pathname.match(/^\/(?:share|embed)\/([\w]+)/))) return { url: `https://www.loom.com/embed/${m[1]}`, kind: "Loom" };
  if (/(^|\.)figma\.com$/.test(h) && /^\/(file|design|proto|board|slides|deck)\//.test(u.pathname)) return { url: `https://www.figma.com/embed?embed_host=tackboard&url=${encodeURIComponent(link)}`, kind: "Figma" };
  if (h === "docs.google.com" && (m = u.pathname.match(/^\/(document|spreadsheets|presentation|forms)\/d\/([\w-]+)/)))
    return { url: `https://docs.google.com/${m[1]}/d/${m[2]}/${m[1] === "presentation" ? "embed" : m[1] === "forms" ? "viewform?embedded=true" : "preview"}`, kind: "Google " + ({ document: "Docs", spreadsheets: "Sheets", presentation: "Slides", forms: "Forms" } as Record<string, string>)[m[1]] };
  if (h === "drive.google.com" && (m = u.pathname.match(/^\/file\/d\/([\w-]+)/))) return { url: `https://drive.google.com/file/d/${m[1]}/preview`, kind: "Google Drive" };
  if (h === "miro.com" && (m = u.pathname.match(/^\/app\/board\/([\w=-]+)/))) return { url: `https://miro.com/app/live-embed/${m[1]}/`, kind: "Miro" };
  if (/(^|\.)sharepoint\.com$|onedrive\.live\.com$/.test(h)) return { url: link.includes("embed") ? link : link + (link.includes("?") ? "&" : "?") + "action=embedview", kind: "Microsoft 365" };
  return null;
}

/** A live viewer for an embedded link, over the board. */
export function LivePreview({ link, onClose }: { link: string; onClose: () => void }) {
  const p = livePreviewUrl(link);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  if (!p) return null;
  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box panel live-preview" role="dialog" aria-label={`${p.kind} preview`}>
        <div className="row">
          <b>{p.kind}</b>
          <span className="sp" />
          <a className="btn" href={link} target="_blank" rel="noopener noreferrer">
            Open in new tab
          </a>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <iframe src={p.url} title={`${p.kind} preview`} allow="fullscreen; clipboard-write; encrypted-media; picture-in-picture" sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation allow-popups-to-escape-sandbox" referrerPolicy="strict-origin-when-cross-origin" />
        <p className="muted small">If it stays blank, the file isn&rsquo;t shared for viewing or you need to sign in to {p.kind}: use &ldquo;Open in new tab&rdquo;.</p>
      </div>
    </div>
  );
}
