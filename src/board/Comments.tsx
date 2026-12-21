"use client";
import { getLang } from "@/i18n/i18n";

import { useEffect, useMemo, useRef, useState } from "react";
import type { BoardEngine } from "./engine";
import type { Item } from "./types";

export type Person = { name: string; email?: string };
export type MentionHandler = (who: Person[], text: string, commentId: string) => void;
export type CommentHandler = (text: string) => void;

const when = (t?: number) => {
  if (!t) return "";
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(getLang(), { month: "short", day: "numeric" });
};

/** Finds "@name" / "@email" mentions of known people in a message. */
export function findMentions(text: string, people: Person[]) {
  const low = text.toLowerCase();
  return people.filter((p) => low.includes(`@${p.name.toLowerCase()}`) || (p.email && low.includes(`@${p.email.toLowerCase()}`)));
}

/** All comment threads on the board: reply, mention people, resolve, jump to each. */
export function CommentsPanel({ eng, me, people, onMention, onComment, onClose, focusId, rev, readonly }: { eng: BoardEngine; me: string; people: Person[]; onMention?: MentionHandler; onComment?: CommentHandler; onClose: () => void; focusId: string | null; rev: number; readonly?: boolean }) {
  const [filter, setFilter] = useState<"open" | "resolved" | "all">("open");
  const [open, setOpen] = useState<string | null>(focusId);
  useEffect(() => {
    if (focusId) setOpen(focusId);
  }, [focusId]);
  const threads = useMemo(
    () =>
      eng.base
        .list()
        .filter((i) => i.type === "comment")
        .sort((a, b) => (b.replies?.at(-1)?.at ?? b.at ?? 0) - (a.replies?.at(-1)?.at ?? a.at ?? 0)),
    [eng, rev], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const shown = threads.filter((c) => (filter === "all" ? true : filter === "resolved" ? c.resolved : !c.resolved));
  return (
    <aside className="side-panel panel comments" aria-label="Comments">
      <div className="sp-head">
        <h2>Comments</h2>
        <button className="ib sm" onClick={onClose} aria-label="Close comments">
          ✕
        </button>
      </div>
      <div className="chips" role="tablist">
        {(["open", "resolved", "all"] as const).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className="chip" onClick={() => setFilter(f)}>
            {f === "open" ? `Open ${threads.filter((c) => !c.resolved).length}` : f === "resolved" ? `Resolved ${threads.filter((c) => c.resolved).length}` : "All"}
          </button>
        ))}
      </div>
      <label className="chk">
        <input type="checkbox" checked={eng.showResolved} onChange={(e) => eng.setShowResolved(e.target.checked)} />
        Show resolved comments on the board
      </label>
      {!shown.length && <p className="muted small">{filter === "open" ? "No open comments. Press C, then click the board to add one." : "Nothing here."}</p>}
      <ul className="threads">
        {shown.map((c) => (
          <Thread key={c.id} c={c} eng={eng} me={me} people={people} onMention={onMention} onComment={onComment} expanded={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)} readonly={readonly} />
        ))}
      </ul>
    </aside>
  );
}

function Thread({ c, eng, me, people, onMention, onComment, expanded, onToggle, readonly }: { c: Item; eng: BoardEngine; me: string; people: Person[]; onMention?: MentionHandler; onComment?: CommentHandler; expanded: boolean; onToggle: () => void; readonly?: boolean }) {
  const [text, setText] = useState("");
  const update = (patch: Partial<Item>) => eng.store.set([{ ...eng.base.get(c.id)!, ...patch }]);
  const n = c.replies?.length ?? 0;
  return (
    <li className={"thread" + (c.resolved ? " resolved" : "") + (expanded ? " open" : "")}>
      <button
        className="thread-head"
        onClick={() => {
          onToggle();
          eng.focusItem(c.id);
        }}
        aria-expanded={expanded}
      >
        <b translate="no">{c.author || "Someone"}</b> <small className="muted">{when(c.at)}</small>
        <span className="thread-text">{c.text ? <span translate="no">{c.text}</span> : <i className="muted">Empty comment</i>}</span>
        <small className="muted">
          {n ? `${n} repl${n === 1 ? "y" : "ies"}` : "No replies"}
          {c.resolved ? " · Resolved" : ""}
        </small>
      </button>
      {expanded && (
        <div className="thread-body">
          {c.replies?.map((r, i) => (
            <div key={i} className="reply">
              <b translate="no">{r.by}</b> <small className="muted">{when(r.at)}</small>
              <p translate="no">{highlight(r.text, people)}</p>
            </div>
          ))}
          {!readonly && (
            <>
              <MentionBox
                value={text}
                onChange={setText}
                people={people}
                onSubmit={() => {
                  const t = text.trim();
                  if (!t) return;
                  const cur = eng.base.get(c.id)!;
                  update({ replies: [...(cur.replies ?? []), { by: me, at: Date.now(), text: t }], resolved: undefined });
                  const who = findMentions(t, people);
                  if (who.length) onMention?.(who, t, c.id);
                  else onComment?.(t);
                  setText("");
                }}
              />
              <div className="row">
                <button className="btn sm" onClick={() => update({ resolved: c.resolved ? undefined : true })}>
                  {c.resolved ? "Reopen" : "✓ Resolve"}
                </button>
                <span className="sp" />
                <button className="tb" onClick={() => eng.store.remove([c.id])}>
                  Delete thread
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function highlight(text: string, people: Person[]) {
  const names = people.flatMap((p) => [p.name, p.email].filter(Boolean)) as string[];
  if (!names.length) return text;
  const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "gi");
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="mention">{part}</mark> : part));
}

/** A reply box that suggests people after "@". Enter sends, Shift+Enter adds a line. */
export function MentionBox({ value, onChange, people, onSubmit, placeholder = "Reply… type @ to mention someone" }: { value: string; onChange: (v: string) => void; people: Person[]; onSubmit: () => void; placeholder?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [pick, setPick] = useState(0);
  const at = value.slice(0, ref.current?.selectionStart ?? value.length).match(/@([\w.\- ]{0,30})$/);
  const q = at?.[1]?.toLowerCase() ?? null;
  const sugg = q === null ? [] : people.filter((p) => p.name.toLowerCase().startsWith(q) || p.email?.toLowerCase().startsWith(q) || p.name.toLowerCase().includes(q)).slice(0, 6);
  const choose = (p: Person) => {
    const pos = ref.current?.selectionStart ?? value.length;
    const before = value.slice(0, pos).replace(/@([\w.\- ]{0,30})$/, `@${p.name} `);
    onChange(before + value.slice(pos));
    setTimeout(() => ref.current?.focus());
  };
  return (
    <div className="mention-box">
      <textarea
        ref={ref}
        className="field"
        rows={2}
        value={value}
        placeholder={placeholder}
        aria-label="Reply"
        onChange={(e) => {
          onChange(e.target.value);
          setPick(0);
        }}
        onKeyDown={(e) => {
          if (sugg.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setPick((pick + (e.key === "ArrowDown" ? 1 : sugg.length - 1)) % sugg.length);
          } else if (sugg.length && (e.key === "Enter" || e.key === "Tab")) {
            e.preventDefault();
            choose(sugg[pick]);
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSubmit();
          }
          e.stopPropagation();
        }}
      />
      {sugg.length > 0 && (
        <div className="mention-pop panel" role="listbox">
          {sugg.map((p, i) => (
            <button key={p.email ?? p.name} role="option" aria-selected={i === pick} className="m-item" onMouseDown={(e) => (e.preventDefault(), choose(p))}>
              <span translate="no">{p.name}</span>
              {p.email && <small className="muted" translate="no">{p.email}</small>}
            </button>
          ))}
        </div>
      )}
      <button className="btn pri sm" disabled={!value.trim()} onClick={onSubmit}>
        Send
      </button>
    </div>
  );
}
