"use client";

import { useEffect, useState, useTransition } from "react";
import { getSharing, inviteMember, removeMember, resetLink, setLinkProtection, setLinkRole, setMemberRole, setWebhook, type Sharing } from "@/app/actions";
import type { LinkRole, MemberRole } from "@/lib/schema";

export function ShareDialog({ boardId, onClose }: { boardId: string; onClose: () => void }) {
  const [s, setS] = useState<Sharing | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("editor");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [pw, setPw] = useState("");
  const [hook, setHook] = useState<string | null>(null);

  useEffect(() => {
    getSharing(boardId).then(setS, (e) => setMsg(e.message));
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [boardId, onClose]);

  const run = (fn: () => Promise<Sharing>, ok?: string) =>
    start(async () => {
      try {
        setS(await fn());
        setMsg(ok ?? null);
      } catch (e) {
        setMsg((e as Error).message);
      }
    });

  const link = s ? `${location.origin}/b/${boardId}?t=${s.linkToken}` : "";

  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box panel" role="dialog" aria-label="Share board">
        <h2>Share board</h2>

        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              try {
                const r = await inviteMember(boardId, email, role, location.origin);
                setS(r.sharing);
                setEmail("");
                setMsg(r.emailed ? `Invite emailed to ${email.trim()}.` : `Added ${email.trim()}. They get access when they sign in with that email.`);
              } catch (err) {
                setMsg((err as Error).message);
              }
            });
          }}
        >
          <input className="field grow" type="email" required placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email to invite" />
          <select className="field" value={role} onChange={(e) => setRole(e.target.value as MemberRole)} aria-label="Role">
            <option value="editor">Can edit</option>
            <option value="commenter">Can comment</option>
            <option value="viewer">Can view</option>
          </select>
          <button className="btn pri" disabled={pending || !email}>
            Invite
          </button>
        </form>

        {msg && <p className="note">{msg}</p>}

        <h3>People with access</h3>
        {!s ? (
          <p className="muted">Loading…</p>
        ) : s.members.length === 0 ? (
          <p className="muted">Only you so far.</p>
        ) : (
          <ul className="members">
            {s.members.map((m) => (
              <li key={m.email}>
                <span className="grow">
                  <span translate="no">{m.email}</span>
                  {m.via === "link" && <small className="muted"> · joined by link</small>}
                </span>
                <select className="field" value={m.role} onChange={(e) => run(() => setMemberRole(boardId, m.email, e.target.value as MemberRole))} aria-label={`Role for ${m.email}`}>
                  <option value="editor">Can edit</option>
                  <option value="commenter">Can comment</option>
                  <option value="viewer">Can view</option>
                </select>
                <button className="btn" onClick={() => run(() => removeMember(boardId, m.email))} aria-label={`Remove ${m.email}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <h3>Share link</h3>
        {s && (
          <>
            <div className="row">
              <select className="field grow" value={s.linkRole} onChange={(e) => run(() => setLinkRole(boardId, e.target.value as LinkRole))} aria-label="Link access">
                <option value="none">Off: only people invited above</option>
                <option value="view">Anyone signed in with the link can view</option>
                <option value="comment">Anyone signed in with the link can comment</option>
                <option value="edit">Anyone signed in with the link can edit</option>
              </select>
            </div>
            {s.linkRole !== "none" && (
              <div className="row">
                <input className="field grow mono" readOnly value={link} aria-label="Share link" onFocus={(e) => e.target.select()} />
                <button
                  className="btn"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      setMsg("Link copied.");
                    } catch {
                      setMsg("Select the link and copy it.");
                    }
                  }}
                >
                  Copy
                </button>
                <button className="btn" onClick={() => run(() => resetLink(boardId), "New link made. The old one no longer works.")}>
                  Reset
                </button>
              </div>
            )}
            {s.linkRole !== "none" && (
              <details className="share-more" open={s.hasPassword || !!s.expires}>
                <summary>Password and expiry</summary>
                <div className="row">
                  <input className="field grow" type="password" placeholder={s.hasPassword ? "Password is set (type to change)" : "Require a password (optional)"} value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Link password" />
                  <button className="btn" disabled={!pw} onClick={() => {
                      run(() => setLinkProtection(boardId, { password: pw }), "Password set. Share it separately from the link.");
                      setPw("");
                    }}>
                    Set
                  </button>
                  {s.hasPassword && (
                    <button className="btn" onClick={() => run(() => setLinkProtection(boardId, { password: null }), "Password removed.")}>
                      Remove
                    </button>
                  )}
                </div>
                <div className="row">
                  <label className="small grow">
                    Link stops working on{" "}
                    <input
                      className="field"
                      type="date"
                      value={s.expires ? s.expires.slice(0, 10) : ""}
                      min={new Date().toISOString().slice(0, 10)}
                      onChange={(e) => run(() => setLinkProtection(boardId, { expires: e.target.value ? `${e.target.value}T23:59:59` : null }), e.target.value ? "Expiry date set." : "Link no longer expires.")}
                      aria-label="Link expiry date"
                    />
                  </label>
                  {s.expires && (
                    <button className="btn" onClick={() => run(() => setLinkProtection(boardId, { expires: null }), "Link no longer expires.")}>
                      Never expire
                    </button>
                  )}
                </div>
                <p className="muted small">People who already joined keep access; these only apply to new people opening the link.</p>
              </details>
            )}
            <p className="muted small">Turning the link off also removes people who joined through it.</p>

            <h3>Slack or Microsoft Teams</h3>
            <p className="muted small">Post comments, mentions and edits to a channel. Paste an incoming-webhook address from Slack, or from a Teams workflow (&ldquo;Post to a channel when a webhook request is received&rdquo;).</p>
            <div className="row">
              <input className="field grow mono" placeholder="https://hooks.slack.com/services/…" value={hook ?? s.webhook ?? ""} onChange={(e) => setHook(e.target.value)} aria-label="Webhook address" />
              <button className="btn" disabled={hook === null} onClick={() => run(() => setWebhook(boardId, hook, location.origin), hook ? "Connected. A test message was posted." : "Disconnected.")}>
                {hook === "" ? "Disconnect" : "Save"}
              </button>
            </div>
          </>
        )}

        <div className="row">
          <span className="sp" />
          <button className="btn pri" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
