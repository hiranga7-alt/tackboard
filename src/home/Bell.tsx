"use client";
import { getLang } from "@/i18n/i18n";

import { useEffect, useRef, useState } from "react";

type N = { id: string; kind: string; actor: string; text: string; at: number; read: boolean; boardId: string | null; board: string | null };
const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(getLang(), { month: "short", day: "numeric" });
};

/** Notifications: mentions, invites and comments on your boards. Checks every minute. */
export function Bell() {
  const [list, setList] = useState<N[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const load = () =>
    fetch("/api/notifications")
      .then((r) => (r.ok ? r.json() : []))
      .then(setList, () => {});
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener("pointerdown", close);
    return () => removeEventListener("pointerdown", close);
  }, [open]);
  const unread = list.filter((n) => !n.read).length;
  return (
    <div className="bell" ref={ref}>
      <button
        className="ib"
        aria-label={`Notifications${unread ? `, ${unread} new` : ""}`}
        aria-expanded={open}
        title="Notifications"
        onClick={() => {
          setOpen(!open);
          if (!open && unread) fetch("/api/notifications", { method: "POST" }).then(() => setTimeout(load, 4000));
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8M10.3 21a1.94 1.94 0 003.4 0" />
        </svg>
        {unread > 0 && <i className="dot">{unread > 9 ? "9+" : unread}</i>}
      </button>
      {open && (
        <div className="menu panel bell-pop" role="dialog" aria-label="Notifications">
          <p className="menu-h">Notifications</p>
          {!list.length && <p className="muted small" style={{ padding: "0 10px" }}>Nothing yet. You&rsquo;ll see mentions, invites and comments here.</p>}
          {list.map((n) => (
            <a key={n.id} className={"m-item two" + (n.read ? "" : " unread")} href={n.boardId ? `/b/${n.boardId}` : "#"}>
              <span>{n.text}</span>
              <small>
                {ago(n.at)}
                {n.board ? ` · ${n.board}` : ""}
              </small>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
