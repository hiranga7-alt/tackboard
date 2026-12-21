import { getLang } from "@/i18n/i18n";
import { useEffect, useRef, useState } from "react";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  if (!r.ok) throw new Error((await r.text()) || `Request failed (${r.status})`);
  return r.json();
}
const post = <T,>(path: string, body: object) => api<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const mb = (n: number) => `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`;
type Remote = { id: string; name: string; updatedAt: string; syncId: string | null };

/** Backups, export/restore everything, and sync with a Tackboard website. */
export function SyncPanel({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [backups, setBackups] = useState<{ dir: string; list: { name: string; size: number }[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const [remote, setRemote] = useState<Remote[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const loadBackups = () => api<typeof backups>("/api/backups").then(setBackups, () => {});
  useEffect(() => {
    loadBackups();
    api<{ url: string; hasToken: boolean }>("/api/sync/settings").then((s) => {
      setUrl(s.url);
      setHasToken(s.hasToken);
    });
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  const run = async (label: string, f: () => Promise<string | void>) => {
    setBusy(label);
    setMsg(null);
    try {
      const m = await f();
      if (m) setMsg(m);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box panel sync-panel" role="dialog" aria-label="Backups and sync">
        <div className="row">
          <h2>Backups &amp; sync</h2>
          <span className="sp" />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        {(busy || msg) && (
          <p className="note" role="status">
            {busy ?? msg}
          </p>
        )}

        <h3>Backups</h3>
        <p className="muted small">A backup of every board, template and picture is made automatically once a day and kept for 14 days. Video recordings aren&rsquo;t included (use Export everything for those).</p>
        <div className="row">
          <button className="btn" disabled={!!busy} onClick={() => run("Making a backup…", async () => `Backup saved: ${(await post<{ name: string }>("/api/backups", {})).name}`).then(loadBackups)}>
            Back up now
          </button>
          <button className="btn" onClick={() => fetch("/api/open-backups", { method: "POST" })}>
            Show backups folder
          </button>
        </div>
        {backups && (
          <ul className="small backups">
            {backups.list.slice(0, 6).map((b) => (
              <li key={b.name}>
                <span translate="no">{b.name}</span> <span className="muted">{mb(b.size)}</span>
              </li>
            ))}
            {!backups.list.length && <li className="muted">No backups yet.</li>}
          </ul>
        )}

        <h3>Export or restore everything</h3>
        <div className="row">
          <a className="btn" href="/api/export-all" download>
            Export everything (.zip)
          </a>
          <button className="btn" disabled={!!busy} onClick={() => file.current?.click()}>
            Restore from a file…
          </button>
        </div>
        <p className="muted small">Restoring adds the boards in the file; nothing on this computer is overwritten (a board that&rsquo;s already here is added as a copy).</p>
        <input
          ref={file}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            run(`Restoring ${f.name}…`, async () => {
              const r = await api<{ boards: number; templates: number; images: number }>("/api/restore", { method: "POST", body: f, headers: { "Content-Type": "application/zip" } });
              onChanged();
              return `Restored ${r.boards} board(s), ${r.templates} template(s) and ${r.images} picture(s).`;
            });
          }}
        />

        <h3>Sync with the Tackboard website</h3>
        <p className="muted small">
          Upload boards from this computer to your account on the web (to share them and work on them together), or download web boards to work on offline. On the website, open <b>Settings → Desktop app sync</b> to make a token.
        </p>
        <form
          className="sync-form"
          onSubmit={(e) => {
            e.preventDefault();
            run("Saving…", async () => {
              const r = await post<{ url: string; hasToken: boolean }>("/api/sync/settings", { url, ...(token ? { token } : {}) });
              setHasToken(r.hasToken);
              setToken("");
              setRemote(await api<Remote[]>("/api/sync/remote"));
              return "Connected.";
            });
          }}
        >
          <label className="lbl">
            Website address
            <input className="field" placeholder="https://your-tackboard.vercel.app" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <label className="lbl">
            Token
            <input className="field mono" type="password" placeholder={hasToken ? "Saved (paste a new one to replace it)" : "tbk_…"} value={token} onChange={(e) => setToken(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn pri" disabled={!!busy || !url}>
              Connect
            </button>
            {hasToken && (
              <button type="button" className="btn" disabled={!!busy} onClick={() => run("Loading web boards…", async () => void setRemote(await api<Remote[]>("/api/sync/remote")))}>
                Show web boards
              </button>
            )}
            {hasToken && (
              <button
                type="button"
                className="btn"
                disabled={!!busy}
                onClick={() =>
                  run("Uploading boards…", async () => {
                    const r = await post<{ name: string; skipped: number }[]>("/api/sync/push", {});
                    setRemote(await api<Remote[]>("/api/sync/remote"));
                    const skipped = r.reduce((s, x) => s + x.skipped, 0);
                    return `Uploaded ${r.length} board(s).${skipped ? ` ${skipped} picture(s) couldn't be uploaded (the website needs image storage set up).` : ""}`;
                  })
                }
              >
                Upload all my boards
              </button>
            )}
          </div>
        </form>
        {remote && (
          <table className="btable">
            <thead>
              <tr>
                <th>Web board</th>
                <th>Changed</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {remote.map((b) => (
                <tr key={b.id}>
                  <td>
                    <span translate="no">{b.name}</span> {b.syncId && <small className="muted">(from this app)</small>}
                  </td>
                  <td className="muted">{new Date(b.updatedAt).toLocaleString(getLang())}</td>
                  <td className="acts">
                    <button
                      className="tb"
                      disabled={!!busy}
                      onClick={() =>
                        run(`Downloading ${b.name}…`, async () => {
                          const r = await post<{ id: string; updated: boolean }>("/api/sync/pull", { id: b.id });
                          onChanged();
                          return r.updated ? `Updated “${b.name}” on this computer (the previous version is in its history).` : `Downloaded “${b.name}”.`;
                        })
                      }
                    >
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
