"use client";

import { useEffect, useRef, useState } from "react";
import type { BoardEngine, UIState } from "./engine";
import { planToItems } from "./aiLayout";
import { loadIcons } from "./ShapesPanel";

export type Provider = "claude" | "openai";
export type AiStatus = { providers: Provider[]; canConfigure: boolean; configured?: Partial<Record<Provider, boolean>>; models?: Partial<Record<Provider, string>> };
export type AiKeys = { claudeKey?: string; openaiKey?: string; claudeModel?: string; openaiModel?: string };
/** How the board talks to an AI provider; the web app and the desktop app each supply one. */
export type AiBridge = {
  status(): Promise<AiStatus>;
  run(req: { provider: Provider; prompt: string; history: { role: "user" | "assistant"; text: string }[]; board: unknown }): Promise<unknown>;
  /** Desktop only: save API keys on this computer. */
  saveKeys?(keys: AiKeys): Promise<void>;
  /** Shown when nothing is configured and keys can't be set from the app. */
  setupHint?: string;
};

const NAMES: Record<Provider, string> = { claude: "Claude", openai: "ChatGPT" };
const PROVIDER_KEY = "tackboard.aiProvider";

type Msg = { role: "user" | "assistant"; text: string; result?: string; error?: boolean; undoable?: boolean };

const IDEAS = [
  "Flowchart of a user signing up and verifying their email",
  "Mind map about launching a mobile app",
  "Kanban board for a website redesign with 10 tasks",
  "Network diagram: internet, firewall, 2 switches, file server, Wi-Fi and 6 PCs",
  "Brainstorm 12 ideas to improve team meetings",
  "Group the selected stickies into themes",
];

export function AiPanel({ eng, ui, bridge, onClose, initialPrompt }: { eng: BoardEngine | null; ui: UIState | null; bridge: AiBridge; onClose: () => void; initialPrompt?: string | null }) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [provider, setProvider] = useState<Provider>("claude");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const refresh = () =>
    bridge.status().then(
      (s) => {
        setStatus(s);
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(PROVIDER_KEY);
        } catch {}
        const pick = s.providers.includes(saved as Provider) ? (saved as Provider) : s.providers[0];
        if (pick) setProvider(pick);
        if (!s.providers.length && s.canConfigure) setSettings(true);
      },
      () => setStatus({ providers: [], canConfigure: false }),
    );
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    listRef.current?.scrollTo({ top: 1e9, behavior: "smooth" });
  }, [msgs, busy]);

  const send = async (prompt: string) => {
    if (!eng || !prompt.trim() || busy) return;
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.role === "assistant" ? `${m.text}${m.result ? ` (${m.result})` : ""}` : m.text }));
    setMsgs((m) => [...m.map((x) => ({ ...x, undoable: false })), { role: "user", text: prompt }]);
    setText("");
    setBusy(true);
    try {
      const board = eng.describeForAI();
      const plan = await bridge.run({ provider, prompt, history, board });
      const existing = new Set(eng.store.list().map((i) => i.id));
      const icons = await loadIcons().catch(() => null);
      const out = planToItems(plan, existing, (name) => (icons && name in icons.names ? icons.paths[icons.names[name]] : undefined));
      const r = eng.applyPlan(out.add, out.update, out.remove);
      const parts = [r.added && `added ${r.added}`, r.updated && `changed ${r.updated}`, r.removed && `removed ${r.removed}`].filter(Boolean);
      setMsgs((m) => [...m, { role: "assistant", text: out.reply, result: parts.length ? parts.join(", ") + " items" : "no changes", undoable: parts.length > 0 }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", text: (e as Error).message || "Something went wrong.", error: true }]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  // a prompt handed over from the home page or the prompt bar runs as soon as the assistant is ready
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (!initialPrompt || sent.current === initialPrompt || !status || !eng) return;
    sent.current = initialPrompt;
    if (status.providers.length) send(initialPrompt);
    else setText(initialPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, status, eng]);

  const scope = ui?.selCount ? `${ui.selCount} selected item${ui.selCount > 1 ? "s" : ""}` : "the whole board";
  const ready = !!status?.providers.length;

  return (
    <aside className="ai panel" aria-label="AI assistant">
      <header className="ai-head">
        <Sparkle />
        <b>AI assistant</b>
        <span className="sp" />
        {status && status.providers.length > 1 && (
          <select
            className="mini"
            value={provider}
            aria-label="AI provider"
            onChange={(e) => {
              setProvider(e.target.value as Provider);
              try {
                localStorage.setItem(PROVIDER_KEY, e.target.value);
              } catch {}
            }}
          >
            {status.providers.map((p) => (
              <option key={p} value={p}>
                {NAMES[p]}
              </option>
            ))}
          </select>
        )}
        {status?.providers.length === 1 && <span className="badge">{NAMES[status.providers[0]]}</span>}
        {status?.canConfigure && (
          <button className="ib sm" title="AI settings" aria-label="AI settings" onClick={() => setSettings(!settings)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
            </svg>
          </button>
        )}
        <button className="ib sm" onClick={onClose} aria-label="Close assistant" title="Close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      {settings && bridge.saveKeys && status && (
        <KeySettings
          status={status}
          save={async (k) => {
            await bridge.saveKeys!(k);
            await refresh();
            setSettings(false);
          }}
        />
      )}

      <div className="ai-list" ref={listRef}>
        {status && !ready && !settings && (
          <div className="ai-empty">
            <p>
              <b>The assistant isn't set up yet.</b>
            </p>
            <p className="muted">{bridge.setupHint || "Add an Anthropic (Claude) or OpenAI (ChatGPT) API key in settings."}</p>
          </div>
        )}
        {ready && !msgs.length && (
          <div className="ai-empty">
            <p>Describe what you want and it'll be built on the board. It can also work with what's already there: select items first to focus on them.</p>
            <div className="ai-ideas">
              {IDEAS.map((i) => (
                <button key={i} onClick={() => send(i)} disabled={busy}>
                  {i}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}${m.error ? " err" : ""}`}>
            <p translate="no">{m.text}</p>
            {m.result && (
              <p className="res">
                <span>{m.result[0].toUpperCase() + m.result.slice(1)}</span>
                {m.undoable && (
                  <button
                    className="link"
                    onClick={() => {
                      eng?.undo();
                      setMsgs((all) => all.map((x, k) => (k === i ? { ...x, undoable: false, result: x.result + " · undone" } : x)));
                    }}
                  >
                    Undo
                  </button>
                )}
              </p>
            )}
          </div>
        ))}
        {busy && (
          <div className="msg assistant thinking" role="status">
            <span className="dots">
              <i />
              <i />
              <i />
            </span>{" "}
            {NAMES[provider]} is building…
          </div>
        )}
      </div>

      <form
        className="ai-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <textarea
          ref={inputRef}
          value={text}
          rows={3}
          disabled={!ready}
          placeholder={ready ? "e.g. Turn these notes into a flowchart" : "Set up a provider first"}
          aria-label="Ask the AI assistant"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(text);
            }
          }}
        />
        <div className="ai-foot">
          <small className="muted">Works with {scope}</small>
          <button className="btn pri" disabled={!ready || busy || !text.trim()}>
            Create
          </button>
        </div>
      </form>
    </aside>
  );
}

function KeySettings({ status, save }: { status: AiStatus; save: (k: AiKeys) => Promise<void> }) {
  const [k, setK] = useState<AiKeys>({ claudeModel: status.models?.claude || "", openaiModel: status.models?.openai || "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="ai-settings"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          await save(k);
        } catch (x) {
          setErr((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="muted small">Keys are saved only on this computer and sent only to the provider you pick. Leave a box empty to keep the saved key.</p>
      <label className="lbl">
        Anthropic API key (Claude) {status.configured?.claude && <span className="badge">saved</span>}
        <input className="field mono" type="password" autoComplete="off" placeholder="sk-ant-…" value={k.claudeKey || ""} onChange={(e) => setK({ ...k, claudeKey: e.target.value })} />
      </label>
      <label className="lbl">
        OpenAI API key (ChatGPT) {status.configured?.openai && <span className="badge">saved</span>}
        <input className="field mono" type="password" autoComplete="off" placeholder="sk-…" value={k.openaiKey || ""} onChange={(e) => setK({ ...k, openaiKey: e.target.value })} />
      </label>
      <details>
        <summary className="small">Models (optional)</summary>
        <label className="lbl">
          Claude model
          <input className="field mono" placeholder="claude-sonnet-5-5" value={k.claudeModel || ""} onChange={(e) => setK({ ...k, claudeModel: e.target.value })} />
        </label>
        <label className="lbl">
          OpenAI model
          <input className="field mono" placeholder="gpt-5" value={k.openaiModel || ""} onChange={(e) => setK({ ...k, openaiModel: e.target.value })} />
        </label>
      </details>
      <p className="small muted">
        Get keys at console.anthropic.com and platform.openai.com. To remove a key, type <code>remove</code>.
      </p>
      <div className="row">
        <span className="sp" />
        <button className="btn pri" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {err && <p className="err">{err}</p>}
    </form>
  );
}

export function Sparkle({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9zM19 14l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9z" />
    </svg>
  );
}

const STARTERS: [string, string][] = [
  ["Map a process", "Flowchart of our customer onboarding process, from sign-up to first success"],
  ["Brainstorm", "Brainstorm 12 ideas for "],
  ["Plan a project", "Project plan with a kanban board, milestones and owners for "],
  ["Mind map", "Mind map about "],
  ["Network diagram", "Network diagram with internet, firewall, core switch, 2 access switches, servers and Wi-Fi"],
];

/** The "Where shall we start?" prompt bar at the bottom of the board. */
export function AiBar({ onAsk, onHide }: { onAsk: (prompt: string) => void; onHide: () => void }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="aibar panel" role="search" aria-label="Ask AI">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) {
            onAsk(text.trim());
            setText("");
          }
        }}
      >
        <Sparkle />
        <input ref={ref} className="aibar-in" placeholder="Where shall we start? Describe what to build…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Describe what the AI should build" />
        <button className="btn pri sm" disabled={!text.trim()}>
          Create
        </button>
        <button type="button" className="ib sm" onClick={onHide} aria-label="Hide prompt bar" title="Hide (turn back on in ⋮ → View)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </form>
      <div className="aibar-chips">
        {STARTERS.map(([label, p]) => (
          <button
            key={label}
            className="chip"
            onClick={() => {
              setText(p);
              ref.current?.focus();
              setTimeout(() => ref.current?.setSelectionRange(p.length, p.length));
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
