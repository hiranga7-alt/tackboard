"use client";
import { getLang } from "@/i18n/i18n";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { parseDiagramText } from "./diagramText";
import type { BoardEngine, UIState } from "./engine";
import { parseCsv } from "./importOther";
import { Icon } from "./icons";
import type { Item } from "./types";

type ModalC = (p: { title: string; onClose: () => void; children: ReactNode }) => ReactNode;

/* ---------------- reactions ---------------- */
export const EMOJI = ["👍", "❤️", "🎉", "😂", "🤔", "👀", "✅", "❗", "🔥", "💡"];
export function ReactPopover({ eng, onClose }: { eng: BoardEngine; onClose: () => void }) {
  useOutside(onClose);
  return (
    <div className="pop panel react-pop" role="menu" aria-label="React">
      {EMOJI.map((e) => (
        <button
          key={e}
          className="emo"
          role="menuitem"
          aria-label={`React ${e}`}
          onClick={() => {
            eng.react(e);
            onClose();
          }}
        >
          {e}
        </button>
      ))}
    </div>
  );
}

/* ---------------- more actions ---------------- */
export function MoreMenu({ eng, ui, onData, onClose, onLayers }: { eng: BoardEngine; ui: UIState; onData: () => void; onClose: () => void; onLayers: () => void }) {
  useOutside(onClose);
  const layers = eng.layers();
  const run = (f: () => void) => () => {
    f();
    onClose();
  };
  return (
    <div className="pop panel more-pop" role="menu">
      <button className="m-item" role="menuitem" onClick={run(() => eng.setLock(!ui.locked))}>
        <span>{ui.locked ? "Unlock" : "Lock"}</span>
        <small className="muted">Ctrl+Shift+L</small>
      </button>
      {ui.oneId && (
        <button className="m-item" role="menuitem" onClick={run(onData)}>
          <span>Data fields…</span>
        </button>
      )}
      {ui.selCount > 1 && (
        <>
          <button className="m-item" role="menuitem" onClick={run(() => eng.autoLayout("TB"))}>
            <span>Tidy up: top to bottom</span>
          </button>
          <button className="m-item" role="menuitem" onClick={run(() => eng.autoLayout("LR"))}>
            <span>Tidy up: left to right</span>
          </button>
        </>
      )}
      <div className="m-sep" />
      <p className="m-head">Move to layer</p>
      <button className="m-item" role="menuitem" onClick={run(() => eng.toLayer(undefined))}>
        <span>Base layer</span>
      </button>
      {layers.map((l) => (
        <button key={l.id} className="m-item" role="menuitem" onClick={run(() => eng.toLayer(l.id))}>
          <span translate="no">{l.name}</span>
          {l.hidden && <small className="muted">hidden</small>}
        </button>
      ))}
      <button className="m-item" role="menuitem" onClick={run(onLayers)}>
        <span>Manage layers…</span>
      </button>
      <div className="m-sep" />
      <button className="m-item" role="menuitem" onClick={run(() => eng.toFront())}>
        <span>Bring to front</span>
      </button>
      <button className="m-item" role="menuitem" onClick={run(() => eng.toBack())}>
        <span>Send to back</span>
      </button>
      <button className="m-item" role="menuitem" onClick={run(() => eng.duplicate())}>
        <span>Duplicate</span>
        <small className="muted">Ctrl+D</small>
      </button>
    </div>
  );
}

/* ---------------- layers ---------------- */
export function LayersPanel({ eng, onClose, rev }: { eng: BoardEngine; onClose: () => void; rev: number }) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const layers = eng.layers();
  const counts = useMemo(() => eng.layerCounts(), [eng, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = eng.activeLayer;
  const row = (id: string | undefined, label: string, hidden?: boolean, locked?: boolean, idx?: number) => (
    <li key={id ?? "base"} className={"layer" + (active === id ? " on" : "")}>
      <button className="layer-name" onClick={() => (eng.activeLayer = id)} title="Make this the layer new items go on" aria-pressed={active === id}>
        {renaming === id && id ? (
          <input
            className="field"
            autoFocus
            defaultValue={label}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => {
              eng.updateLayer(id, { name: e.target.value.trim() || label });
              setRenaming(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        ) : (
          <>
            <b>{label}</b> <small className="muted">{counts.get(id ?? "") ?? 0}</small>
          </>
        )}
      </button>
      {id && (
        <>
          <button className="ib sm" aria-pressed={!hidden} title={hidden ? "Show layer" : "Hide layer"} aria-label={`${hidden ? "Show" : "Hide"} ${label}`} onClick={() => eng.updateLayer(id, { hidden: !hidden })}>
            {hidden ? "◌" : "👁"}
          </button>
          <button className="ib sm" aria-pressed={!!locked} title={locked ? "Unlock layer" : "Lock layer"} aria-label={`${locked ? "Unlock" : "Lock"} ${label}`} onClick={() => eng.updateLayer(id, { locked: !locked })}>
            {locked ? "🔒" : "🔓"}
          </button>
          <button className="ib sm" title="Move up" aria-label={`Move ${label} up`} disabled={idx === layers.length - 1} onClick={() => eng.moveLayer(id, 1)}>
            ↑
          </button>
          <button className="ib sm" title="Rename" aria-label={`Rename ${label}`} onClick={() => setRenaming(id)}>
            ✎
          </button>
          <button className="ib sm" title="Delete layer (its items move to the base layer)" aria-label={`Delete ${label}`} onClick={() => eng.deleteLayer(id)}>
            ✕
          </button>
        </>
      )}
    </li>
  );
  return (
    <aside className="side-panel panel" aria-label="Layers">
      <div className="sp-head">
        <h2>Layers</h2>
        <button className="ib sm" onClick={onClose} aria-label="Close layers">
          ✕
        </button>
      </div>
      <p className="muted small">New items go on the highlighted layer. Hide a layer to declutter; lock it so nothing on it moves. Select items and use ⋯ → Move to layer.</p>
      <ul className="layers">
        {[...layers].reverse().map((l) => row(l.id, l.name, l.hidden, l.locked, layers.indexOf(l)))}
        {row(undefined, "Base layer")}
      </ul>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          eng.addLayer(name || `Layer ${layers.length + 1}`);
          setName("");
        }}
      >
        <input className="field grow" placeholder={`Layer ${layers.length + 1}`} value={name} onChange={(e) => setName(e.target.value)} aria-label="New layer name" />
        <button className="btn">Add layer</button>
      </form>
    </aside>
  );
}

/* ---------------- data fields ---------------- */
const SUGGEST = ["IP address", "VLAN", "Model", "Serial", "Location", "Owner", "Status", "MAC address", "Notes"];
export function DataPanel({ eng, item, onClose, readonly }: { eng: BoardEngine; item: Item; onClose: () => void; readonly?: boolean }) {
  const [rows, setRows] = useState<[string, string][]>(() => Object.entries(item.data ?? {}));
  const [show, setShow] = useState(!!item.dshow);
  useEffect(() => {
    setRows(Object.entries(item.data ?? {}));
    setShow(!!item.dshow);
  }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (r = rows, s = show) => eng.setData(item.id, Object.fromEntries(r.filter(([k]) => k.trim())), s);
  const label = (item.text ?? "").split("\n")[0].slice(0, 40) || item.icon || item.type;
  return (
    <aside className="side-panel panel" aria-label="Data fields">
      <div className="sp-head">
        <h2>Data · {label}</h2>
        <button className="ib sm" onClick={onClose} aria-label="Close data fields">
          ✕
        </button>
      </div>
      <table className="kv">
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={i}>
              <td>
                <input
                  className="field"
                  value={k}
                  list="data-keys"
                  disabled={readonly}
                  aria-label="Field name"
                  onChange={(e) => setRows(rows.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))}
                  onBlur={() => save()}
                />
              </td>
              <td>
                <input className="field" value={v} disabled={readonly} aria-label={`Value of ${k}`} onChange={(e) => setRows(rows.map((r, j) => (j === i ? [r[0], e.target.value] : r)))} onBlur={() => save()} />
              </td>
              <td>
                {!readonly && (
                  <button
                    className="ib sm"
                    aria-label={`Remove ${k}`}
                    onClick={() => {
                      const r = rows.filter((_, j) => j !== i);
                      setRows(r);
                      save(r);
                    }}
                  >
                    ✕
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <datalist id="data-keys">
        {SUGGEST.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {!readonly && (
        <>
          <button className="btn" onClick={() => setRows([...rows, [SUGGEST.find((s) => !rows.some(([k]) => k === s)) ?? "", ""]])}>
            + Add field
          </button>
          <label className="chk">
            <input
              type="checkbox"
              checked={show}
              onChange={(e) => {
                setShow(e.target.checked);
                save(rows, e.target.checked);
              }}
            />
            Show on the board
          </label>
        </>
      )}
      <p className="muted small">Fields are included in Import / Export → Data (CSV), so you can keep an inventory in a spreadsheet.</p>
    </aside>
  );
}

/* ---------------- inventory CSV ---------------- */
const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Every item with a label or data fields, as a spreadsheet-ready CSV. */
export function inventoryCsv(items: Item[], layers: { id: string; name: string }[]) {
  const rows = items.filter((i) => i.type !== "line" && i.type !== "path" && (i.data || (i.text ?? "").trim() || i.icon));
  const keys = [...new Set(rows.flatMap((i) => Object.keys(i.data ?? {})))];
  const lname = (id?: string) => (id ? (layers.find((l) => l.id === id)?.name ?? "") : "Base");
  const head = ["Id", "Label", "Type", "Layer", ...keys];
  const body = rows.map((i) => [i.id, (i.text ?? "").replace(/\n/g, " ").trim(), i.type === "icon" ? `icon:${i.icon ?? ""}` : i.type === "shape" ? (i.shape ?? "shape") : i.type, lname(i.layer), ...keys.map((k) => i.data?.[k] ?? "")]);
  return [head, ...body].map((r) => r.map(csvCell).join(",")).join("\n");
}
/** Reads a CSV (Id or Label column plus field columns) back into items' data. Returns how many changed. */
export function applyInventory(eng: BoardEngine, text: string) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("The CSV has no rows.");
  const head = rows[0].map((h) => h.trim());
  const iId = head.findIndex((h) => /^id$/i.test(h)),
    iLabel = head.findIndex((h) => /^(label|name|text)$/i.test(h));
  if (iId < 0 && iLabel < 0) throw new Error("Add an Id or Label column so rows can be matched to items.");
  const skip = new Set([iId, iLabel, ...head.map((h, i) => (/^(type|layer)$/i.test(h) ? i : -1))]);
  const all = eng.base.list();
  const changed: Item[] = [];
  for (const r of rows.slice(1)) {
    const it = (iId >= 0 && all.find((i) => i.id === r[iId])) || (iLabel >= 0 && r[iLabel]?.trim() && all.find((i) => (i.text ?? "").replace(/\n/g, " ").trim() === r[iLabel].trim()));
    if (!it) continue;
    const data = { ...(it.data ?? {}) };
    head.forEach((h, i) => {
      if (skip.has(i) || !h) return;
      const v = (r[i] ?? "").trim();
      if (v) data[h] = v;
      else delete data[h];
    });
    changed.push({ ...it, data: Object.keys(data).length ? data : undefined });
  }
  eng.store.set(changed);
  return changed.length;
}

/* ---------------- diagram from Mermaid / PlantUML ---------------- */
const EXAMPLES: Record<string, string> = {
  "Mermaid flowchart": `flowchart LR
  internet((Internet)) --> fw{{Firewall}}
  fw --> core[(Core switch)]
  subgraph office [Office LAN]
    core --> a1[Access switch 1] & a2[Access switch 2]
    a1 --> pc[Desktops]
    a2 -.-> ap([Wi-Fi])
  end`,
  "Mermaid sequence": `sequenceDiagram
  actor U as User
  participant App
  participant API
  U->>App: Sign in
  App->>API: POST /login
  API-->>App: token
  App-->>U: Welcome!`,
  "Mermaid mind map": `mindmap
  root((Launch))
    Marketing
      Blog post
      Social
    Product
      Docs
      Pricing`,
  "PlantUML components": `@startuml
package "Cloud" {
  [Web app] --> [API] : HTTPS
  database "Orders DB" as DB
}
[API] --> DB
:Customer: --> [Web app]
@enduml`,
};
export function TextDiagramModal({ onInsert, onClose, Modal }: { onInsert: (items: Item[], kind: string) => void; onClose: () => void; Modal: ModalC }) {
  const [text, setText] = useState(EXAMPLES["Mermaid flowchart"]);
  const [err, setErr] = useState<string | null>(null);
  const preview = useMemo(() => {
    try {
      const r = parseDiagramText(text);
      return `${r.kind}: ${r.items.filter((i) => i.type !== "line").length} shapes, ${r.items.filter((i) => i.type === "line").length} lines${r.warnings.length ? ` · ${r.warnings.length} line(s) skipped` : ""}`;
    } catch (e) {
      return (e as Error).message;
    }
  }, [text]);
  return (
    <Modal title="Diagram from Mermaid or PlantUML" onClose={onClose}>
      <p className="muted">Paste diagram code. Mermaid flowcharts, sequence diagrams and mind maps, and PlantUML sequence and component diagrams become editable shapes and connectors.</p>
      <div className="chips">
        {Object.keys(EXAMPLES).map((k) => (
          <button key={k} className="chip" onClick={() => setText(EXAMPLES[k])}>
            {k}
          </button>
        ))}
      </div>
      <textarea className="field code" rows={12} value={text} onChange={(e) => setText(e.target.value)} aria-label="Diagram code" spellCheck={false} />
      <p className="small muted">{preview}</p>
      {err && <p className="err">{err}</p>}
      <div className="row">
        <span className="sp" />
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn pri"
          onClick={() => {
            try {
              const r = parseDiagramText(text);
              onInsert(r.items, r.kind);
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
        >
          Insert diagram
        </button>
      </div>
    </Modal>
  );
}

function useOutside(onClose: () => void) {
  const first = useRef(true);
  useEffect(() => {
    const t = setTimeout(() => (first.current = false));
    const close = (e: PointerEvent) => {
      if (first.current) return;
      if (!(e.target as HTMLElement).closest(".pop")) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("pointerdown", close);
    addEventListener("keydown", esc);
    return () => {
      clearTimeout(t);
      removeEventListener("pointerdown", close);
      removeEventListener("keydown", esc);
    };
  }, [onClose]);
}

export { Icon };

/* ---------------- activity ---------------- */
type Act = { id: string; actor: string; kind: string; text: string; at: number };
const ICON: Record<string, string> = { edit: "✏️", comment: "💬", mention: "@", share: "👥", version: "🕘" };
export function ActivityPanel({ load, onClose }: { load: () => Promise<Act[]>; onClose: () => void }) {
  const [rows, setRows] = useState<Act[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    load().then(setRows, (e) => setErr((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <aside className="side-panel panel" aria-label="Activity">
      <div className="sp-head">
        <h2>Activity</h2>
        <button className="ib sm" onClick={onClose} aria-label="Close activity">
          ✕
        </button>
      </div>
      {err && <p className="err">{err}</p>}
      {!rows && !err && <p className="muted small">Loading…</p>}
      {rows && !rows.length && <p className="muted small">Nothing yet. Edits, comments, mentions and sharing show up here.</p>}
      <ul className="activity">
        {rows?.map((r) => (
          <li key={r.id}>
            <span className="act-ic" aria-hidden>
              {ICON[r.kind] ?? "•"}
            </span>
            <span>
              <b translate="no">{r.actor}</b> {r.text}
              <br />
              <small className="muted">{new Date(r.at).toLocaleString(getLang(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
