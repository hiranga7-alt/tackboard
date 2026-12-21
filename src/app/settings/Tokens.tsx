"use client";
import { getLang } from "@/i18n/i18n";

import { useEffect, useState } from "react";
import { createToken, deleteToken, listTokens } from "./actions";

type T = Awaited<ReturnType<typeof listTokens>>[number];
export function Tokens() {
  const [list, setList] = useState<T[] | null>(null);
  const [name, setName] = useState("My laptop");
  const [fresh, setFresh] = useState<string | null>(null);
  const load = () => listTokens().then(setList, () => setList([]));
  useEffect(() => {
    load();
  }, []);
  return (
    <div className="tokens">
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          setFresh(await createToken(name));
          load();
        }}
      >
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Token name" />
        <button className="btn pri">Create token</button>
      </form>
      {fresh && (
        <div className="note">
          <p>
            <b>Copy this token now.</b> It won&rsquo;t be shown again.
          </p>
          <div className="row">
            <input className="field mono grow" readOnly value={fresh} onFocus={(e) => e.target.select()} aria-label="New token" />
            <button className="btn" onClick={() => navigator.clipboard.writeText(fresh).catch(() => {})}>
              Copy
            </button>
          </div>
          <p className="muted small">Site address for the desktop app: {typeof location !== "undefined" ? location.origin : ""}</p>
        </div>
      )}
      <table className="btable">
        <thead>
          <tr>
            <th>Name</th>
            <th>Created</th>
            <th>Last used</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {list?.map((t) => (
            <tr key={t.id}>
              <td translate="no">{t.name}</td>
              <td className="muted">{new Date(t.createdAt).toLocaleDateString(getLang())}</td>
              <td className="muted">{t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString(getLang()) : "Never"}</td>
              <td className="acts">
                <button className="tb" onClick={async () => (await deleteToken(t.id), load())}>
                  Revoke
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {list && !list.length && <p className="muted small">No tokens yet.</p>}
    </div>
  );
}
