"use client";

import { useState, useTransition } from "react";
import { setUserDisabled } from "./actions";

type U = { id: string; name: string; email: string; createdAt: string | null; disabled: boolean; boards: number; lastActive: string | null; admin: boolean; self: boolean };
export function UserRow({ u }: { u: U }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <tr className={u.disabled ? "off" : ""}>
      <td>
        <span translate="no">{u.name || "—"}</span> {u.admin && <i className="badge">admin</i>} {u.disabled && <i className="badge warn">off</i>}
      </td>
      <td translate="no">{u.email}</td>
      <td className="muted">{u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"}</td>
      <td>{u.boards}</td>
      <td className="muted">{u.lastActive ? new Date(u.lastActive).toLocaleDateString() : "—"}</td>
      <td className="acts">
        {!u.self && (
          <button className="tb" disabled={pending} onClick={() => start(() => setUserDisabled(u.id, !u.disabled).catch((e) => setErr(e.message)))}>
            {u.disabled ? "Turn on" : "Turn off"}
          </button>
        )}
        {err && <small className="err">{err}</small>}
      </td>
    </tr>
  );
}
