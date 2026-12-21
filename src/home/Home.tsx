"use client";
import { getLang, t } from "@/i18n/i18n";
import { LanguagePicker } from "@/i18n/LanguagePicker";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BLUEPRINTS, blueprintBoards, fillIcons, findTemplate, FORMAT_TEMPLATES, markNew, openedAt, ROLES, setPendingPrompt, START, type Blueprint, type Role, type TemplateStore } from "@/board/catalog";
import { sanitize } from "@/board/draw";
import { prepareImage, type Uploader } from "@/board/images";
import { importCsv, importVisio } from "@/board/importOther";
import { importRtb } from "@/board/importRtb";
import { Icon } from "@/board/icons";
import { STATUS } from "@/board/Panels";
import { loadIcons } from "@/board/ShapesPanel";
import { Preview, TemplateGallery } from "@/board/TemplateGallery";
import type { Item } from "@/board/types";
import type { HomeBoard } from "./types";

export type HomeBackend = {
  user?: { name?: string | null; email?: string | null; image?: string | null };
  list(): Promise<HomeBoard[]>;
  create(o: { name: string; items?: Item[]; space?: string }): Promise<string>;
  href(id: string): string;
  star(id: string, on: boolean): Promise<void>;
  move(id: string, space: string): Promise<void>;
  /** Deletes (or leaves) a board; returns a message to show. */
  remove(b: HomeBoard): Promise<string | void>;
  uploader: Uploader;
  /** For imports with pictures: makes the board first so its pictures can be stored with it. */
  createThen?(name: string, space: string | undefined, build: (upload: Uploader) => Promise<Item[]>): Promise<string>;
  templates?: TemplateStore;
  /** The AI assistant is available, so "ask anything" can build a board. */
  ai?: boolean;
  /** Has boards shared by other people. */
  shared?: boolean;
  /** Right side of the header (sign out, quit…). */
  actions?: ReactNode;
  note?: string;
};

type View = { kind: "home" } | { kind: "starred" } | { kind: "shared" } | { kind: "space"; name: string };
type Gallery = null | { start?: "blueprints" | "formats"; query?: string; space?: string };
const SPACES_KEY = "tackboard.spaces";
const loadSpaces = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SPACES_KEY) || "[]");
  } catch {
    return [];
  }
};
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString(getLang(), { month: "short", day: "numeric" });
};

/** The Miro-style home: create menu, search or ask, start something new, recent boards, spaces. */
export function Home({ backend: be }: { backend: HomeBackend }) {
  const [boards, setBoards] = useState<HomeBoard[] | null>(null);
  const [view, setView] = useState<View>({ kind: "home" });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [extraSpaces, setExtraSpaces] = useState<string[]>([]);
  const [newSpace, setNewSpace] = useState<string | null>(null);
  const [gallery, setGallery] = useState<Gallery>(null);
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [role, setRole] = useState<Role | "All roles">("All roles");
  const [opened, setOpened] = useState<Record<string, number>>({});
  const file = useRef<HTMLInputElement>(null);
  const [accept, setAccept] = useState("");

  const load = () => be.list().then(setBoards, (e) => setMsg((e as Error).message));
  useEffect(() => {
    load();
    setExtraSpaces(loadSpaces());
    setOpened(openedAt());
    try {
      setLayout((localStorage.getItem("tackboard.homeLayout") as "list" | "grid") || "list");
      setRole((localStorage.getItem("tackboard.role") as Role) || "All roles");
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const spaces = useMemo(() => [...new Set([...(boards ?? []).map((b) => b.space).filter(Boolean), ...extraSpaces])].sort((a, b) => a.localeCompare(b)), [boards, extraSpaces]);
  const addSpace = (n: string) => {
    const next = [...new Set([...extraSpaces, n])];
    setExtraSpaces(next);
    try {
      localStorage.setItem(SPACES_KEY, JSON.stringify(next));
    } catch {}
  };
  const go = (id: string) => (location.href = be.href(id));
  const spaceNow = view.kind === "space" ? view.name : undefined;

  const createBlank = async () => {
    const id = await be.create({ name: t("Untitled board"), space: spaceNow });
    markNew(id);
    go(id);
  };
  const createFrom = async (name: string, items: Item[], space = spaceNow) => go(await be.create({ name, items: await fillIcons(items), space }));
  const createBlueprint = async (bp: Blueprint) => {
    setGallery(null);
    setBusy(`Creating ${bp.name}…`);
    try {
      let name = bp.name;
      for (let i = 2; spaces.includes(name); i++) name = `${bp.name} ${i}`;
      for (const b of await blueprintBoards(bp)) await be.create({ name: b.name, items: b.items, space: name });
      addSpace(name);
      await load();
      setView({ kind: "space", name });
      setMsg(`Created the “${name}” space with ${bp.boards.length} boards.`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    const base = f.name.replace(/\.[^.]+$/, "");
    const make = (build: (upload: Uploader) => Promise<Item[]>) =>
      be.createThen ? be.createThen(base, spaceNow, build) : build(be.uploader).then((items) => be.create({ name: base, items, space: spaceNow }));
    setBusy("Importing…");
    try {
      if (files.every((x) => x.type.startsWith("image/"))) {
        return go(
          await make(async (upload) => {
            const items: Item[] = [];
            let x = 0;
            for (const [i, img] of files.entries()) {
              setBusy(`Uploading image ${i + 1} of ${files.length}…`);
              const p = await prepareImage(img);
              items.push({ id: `img${i}`, type: "image", z: i + 1, x, y: 0, w: p.w, h: p.h, color: "#000000", src: await upload(p.blob) });
              x += p.w + 80;
            }
            return items;
          }),
        );
      }
      if (/\.rtb$/i.test(f.name)) return go(await make(async (upload) => (await importRtb(f, upload, (d, t) => setBusy(`Importing images ${d} of ${t}…`))).items));
      if (/\.(vsdx|vdx)$/i.test(f.name)) return go(await make(async (upload) => (await importVisio(f, upload, setBusy)).items));
      if (/\.(csv|tsv|txt)$/i.test(f.name)) {
        const r = importCsv(await f.text(), base);
        return go(await be.create({ name: r.name, items: r.items, space: spaceNow }));
      }
      const d = JSON.parse(await f.text());
      const items = sanitize(Array.isArray(d) ? d : d.items);
      go(await be.create({ name: d.name || base, items, space: spaceNow }));
    } catch (e) {
      setMsg(`Couldn't import ${f.name}: ${(e as Error).message}`);
      setBusy(null);
    }
  };
  const pick = (acc: string) => {
    setAccept(acc);
    setTimeout(() => file.current?.click());
  };

  const shown = (boards ?? []).filter((b) => (view.kind === "starred" ? b.starred : view.kind === "shared" ? b.role && b.role !== "owner" : view.kind === "space" ? b.space === view.name : true));
  const recent = view.kind === "home" ? [...shown].sort((a, b) => (opened[b.id] ?? Date.parse(b.updatedAt)) - (opened[a.id] ?? Date.parse(a.updatedAt))) : shown;
  const first = (be.user?.name ?? "").split(" ")[0];

  return (
    <>
      <header className="dash-top">
        <button className="brand" onClick={() => setView({ kind: "home" })}>
          <Mark /> Tackboard
        </button>
        <CreateMenu
          onBoard={createBlank}
          onFormat={(fid) => {
            const f = FORMAT_TEMPLATES.find((x) => x.id === fid)!;
            createFrom(f.name, f.build());
          }}
          onFormats={() => setGallery({ start: "formats" })}
          onBlankSpace={() => setNewSpace("")}
          onBlueprints={() => setGallery({ start: "blueprints" })}
          onImport={pick}
          onTemplates={() => setGallery({})}
        />
        <span className="sp" />
        <LanguagePicker compact />
        {be.user && (
          <span className="me" translate="no">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {be.user.image && <img src={be.user.image} alt="" />}
            {be.user.name}
          </span>
        )}
        {be.actions}
      </header>
      <div className="dash-wrap">
        <aside className="side" aria-label="Boards navigation">
          <button className="side-item" aria-current={view.kind === "home"} onClick={() => setView({ kind: "home" })}>
            <span>
              <Icon name="home" size={16} /> Home
            </span>
          </button>
          <button className="side-item" aria-current={view.kind === "starred"} onClick={() => setView({ kind: "starred" })}>
            <span>
              <Icon name="star" size={16} /> Starred
            </span>
            <small>{boards?.filter((b) => b.starred).length || ""}</small>
          </button>
          {be.shared && (
            <button className="side-item" aria-current={view.kind === "shared"} onClick={() => setView({ kind: "shared" })}>
              <span>Shared with me</span>
              <small>{boards?.filter((b) => b.role && b.role !== "owner").length || ""}</small>
            </button>
          )}
          <button className="side-item" onClick={() => setGallery({})}>
            <span>
              <Icon name="templates" size={16} /> Templates
            </span>
          </button>
          <p className="side-h">Spaces</p>
          {spaces.map((sp) => (
            <button key={sp} className="side-item" aria-current={view.kind === "space" && view.name === sp} onClick={() => setView({ kind: "space", name: sp })}>
              <span>
                <Icon name="folder" size={16} /> {sp}
              </span>
              <small>{boards?.filter((b) => b.space === sp).length || ""}</small>
            </button>
          ))}
          {newSpace === null ? (
            <button className="side-item muted" onClick={() => setNewSpace("")}>
              + New space
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const n = newSpace.trim().slice(0, 60);
                if (n) {
                  addSpace(n);
                  setView({ kind: "space", name: n });
                }
                setNewSpace(null);
              }}
            >
              <input className="field" autoFocus placeholder="Space name" value={newSpace} onChange={(e) => setNewSpace(e.target.value)} onBlur={() => setNewSpace(null)} aria-label="New space name" />
            </form>
          )}
          <button className="side-item muted" onClick={() => setGallery({ start: "blueprints" })}>
            + Space from a blueprint
          </button>
        </aside>
        <main className="dash home">
          {msg && (
            <p className="note" role="status">
              {msg}{" "}
              <button className="tb" onClick={() => setMsg(null)}>
                Dismiss
              </button>
            </p>
          )}
          {busy && (
            <p className="note" role="status">
              {busy}
            </p>
          )}
          {view.kind === "home" ? (
            <>
              <h1 className="hello">
                {first ? `Happy ${DAYS[new Date().getDay()]}, ${first}` : `Happy ${DAYS[new Date().getDay()]}`}
              </h1>
              {be.note && <p className="muted center">{be.note}</p>}
              <AskBox
                boards={boards ?? []}
                ai={!!be.ai}
                href={be.href}
                onAsk={async (q) => {
                  const id = await be.create({ name: q.slice(0, 60) });
                  setPendingPrompt(id, q);
                  go(id);
                }}
                onTemplates={(q) => setGallery({ query: q })}
              />
              <section className="start">
                <div className="row">
                  <h2>Start something new</h2>
                  <span className="sp" />
                  <select
                    className="mini"
                    value={role}
                    aria-label="Templates for your role"
                    onChange={(e) => {
                      setRole(e.target.value as Role);
                      try {
                        localStorage.setItem("tackboard.role", e.target.value);
                      } catch {}
                    }}
                  >
                    {(["All roles", ...ROLES] as const).map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <StartRow role={role} onBlank={createBlank} onPick={(tid) => createFrom(findTemplate(tid)!.name, findTemplate(tid)!.build())} onMore={() => setGallery({})} />
              </section>
            </>
          ) : (
            <h1>{view.kind === "starred" ? "Starred" : view.kind === "shared" ? "Shared with me" : view.name}</h1>
          )}

          <div className="row recents-head">
            <h2>{view.kind === "home" ? "Jump back in" : `${shown.length} board${shown.length === 1 ? "" : "s"}`}</h2>
            <span className="sp" />
            {view.kind === "space" && (
              <button className="btn" onClick={createBlank}>
                + New board here
              </button>
            )}
            <div className="lay-seg" role="group" aria-label="Layout">
              {(["list", "grid"] as const).map((l) => (
                <button
                  key={l}
                  aria-pressed={layout === l}
                  onClick={() => {
                    setLayout(l);
                    try {
                      localStorage.setItem("tackboard.homeLayout", l);
                    } catch {}
                  }}
                >
                  {l === "list" ? "List" : "Grid"}
                </button>
              ))}
            </div>
          </div>
          {boards && !recent.length && <p className="empty">{view.kind === "starred" ? "Star a board to keep it here." : view.kind === "shared" ? `When someone invites ${be.user?.email ?? "you"}, their boards show up here.` : view.kind === "space" ? "No boards in this space yet." : "No boards yet. Create one above."}</p>}
          {layout === "list" ? (
            <BoardTable boards={recent} spaces={spaces} opened={opened} be={be} reload={load} setMsg={setMsg} />
          ) : (
            <div className="grid">
              {recent.map((b) => (
                <BoardCard key={b.id} b={b} be={be} spaces={spaces} reload={load} setMsg={setMsg} />
              ))}
            </div>
          )}
        </main>
      </div>
      <input
        ref={file}
        type="file"
        accept={accept}
        multiple={accept.startsWith("image")}
        hidden
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          e.target.value = "";
          importFile(fs);
        }}
      />
      {gallery && (
        <TemplateGallery
          start={gallery.start}
          query={gallery.query}
          store={be.templates}
          onClose={() => setGallery(null)}
          onPick={(items, name) => {
            setGallery(null);
            createFrom(name, items);
          }}
          onBlueprint={createBlueprint}
        />
      )}
    </>
  );
}

/* ---------- create menu ---------- */
function CreateMenu(p: { onBoard: () => void; onFormat: (id: string) => void; onFormats: () => void; onBlankSpace: () => void; onBlueprints: () => void; onImport: (accept: string) => void; onTemplates: () => void }) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<"format" | "space" | "import" | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && (setOpen(false), setSub(null));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (setOpen(false), setSub(null));
    addEventListener("pointerdown", close);
    addEventListener("keydown", esc);
    return () => (removeEventListener("pointerdown", close), removeEventListener("keydown", esc));
  }, [open]);
  const run = (f: () => void) => () => {
    setOpen(false);
    setSub(null);
    f();
  };
  const formats: [string, string, string][] = [
    ["fmt-prototype", "Prototype", "presentation"],
    ["fmt-d-flow", "Diagram", "route-elbow"],
    ["fmt-simple-table", "Table", "table"],
    ["fmt-simple-timeline", "Timeline", "route-straight"],
    ["fmt-simple-kanban", "Kanban", "kanban"],
    ["fmt-doc", "Document", "text"],
    ["fmt-deck", "Slides", "presentation"],
  ];
  const imports: [string, string, string][] = [
    ["Miro backup (.rtb)", ".rtb", "Board → Export → Save as backup in Miro"],
    ["Visio (.vsdx, .vdx)", ".vsdx,.vdx", "Shapes, text, connectors and pictures"],
    ["Lucidchart", ".vsdx,.vdx,.csv", "File → Export → Visio (VSDX), or CSV of shape data"],
    ["Lucidspark", ".csv", "Export → CSV"],
    ["Mural", ".csv", "Export → CSV (sticky notes)"],
    ["OmniGraffle", ".vsdx,.vdx", "File → Export → Visio XML"],
    ["Conceptboard", "image/*", "Export the board as an image (PNG/JPG)"],
    ["Images", "image/*", "One or more pictures"],
    ["Tackboard file (.json)", ".json,application/json", "Exported from Tackboard"],
  ];
  return (
    <div className="create" ref={ref}>
      <button className="btn pri create-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="plus" size={16} /> Create
      </button>
      {open && (
        <div className="menu panel create-menu" role="menu">
          <button className="m-item" role="menuitem" onClick={run(p.onBoard)}>
            <span>Board</span>
          </button>
          {(
            [
              ["format", "Format"],
              ["space", "Space"],
              ["import", "Import"],
            ] as const
          ).map(([k, label]) => (
            <div key={k} className="m-sub" onPointerEnter={() => setSub(k)}>
              <button className="m-item" role="menuitem" aria-haspopup="menu" aria-expanded={sub === k} onClick={() => setSub(sub === k ? null : k)}>
                <span>{label}</span>
                <span aria-hidden>›</span>
              </button>
              {sub === k && (
                <div className="menu panel create-sub" role="menu">
                  {k === "format" && (
                    <>
                      {formats.map(([id, name, icon]) => (
                        <button key={id} className="m-item" role="menuitem" onClick={run(() => p.onFormat(id))}>
                          <span>
                            <Icon name={icon} size={16} /> {name}
                          </span>
                        </button>
                      ))}
                      <div className="m-sep" />
                      <button className="m-item" role="menuitem" onClick={run(p.onFormats)}>
                        <span>All format templates…</span>
                      </button>
                    </>
                  )}
                  {k === "space" && (
                    <>
                      <button className="m-item" role="menuitem" onClick={run(p.onBlueprints)}>
                        <span>From a blueprint</span>
                      </button>
                      <button className="m-item" role="menuitem" onClick={run(p.onBlankSpace)}>
                        <span>Blank space</span>
                      </button>
                    </>
                  )}
                  {k === "import" &&
                    imports.map(([name, acc, hint]) => (
                      <button key={name} className="m-item two" role="menuitem" onClick={run(() => p.onImport(acc))} title={hint}>
                        <span>Import from {name}</span>
                        <small>{hint}</small>
                      </button>
                    ))}
                </div>
              )}
            </div>
          ))}
          <div className="m-sep" />
          <button className="m-item" role="menuitem" onClick={run(p.onTemplates)}>
            <span>Explore templates</span>
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- search or ask ---------- */
function AskBox({ boards, ai, href, onAsk, onTemplates }: { boards: HomeBoard[]; ai: boolean; href: (id: string) => string; onAsk: (q: string) => void; onTemplates: (q: string) => void }) {
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const s = q.trim().toLowerCase();
  const hits = s ? boards.filter((b) => b.name.toLowerCase().includes(s)).slice(0, 6) : [];
  return (
    <form
      className="ask"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!s) return;
        if (hits.length === 1) location.href = href(hits[0].id);
        else if (ai) onAsk(q.trim());
        else onTemplates(q.trim());
      }}
    >
      <Icon name="search" size={18} />
      <input
        className="ask-in"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setTimeout(() => setFocus(false), 150)}
        placeholder={ai ? "Search boards, or describe a board for AI to create" : "Search boards and templates"}
        aria-label="Search or ask anything"
      />
      {focus && s && (
        <div className="ask-pop panel" role="listbox">
          {hits.map((b) => (
            <a key={b.id} className="m-item" href={href(b.id)} role="option" aria-selected={false}>
              <span translate="no">{b.name}</span>
              <small className="muted">{b.space || "Board"}</small>
            </a>
          ))}
          {ai && (
            <button type="button" className="m-item" onMouseDown={() => onAsk(q.trim())}>
              <span>✨ Create a board with AI: “{q.trim()}”</span>
            </button>
          )}
          <button type="button" className="m-item" onMouseDown={() => onTemplates(q.trim())}>
            <span>Search templates for “{q.trim()}”</span>
          </button>
        </div>
      )}
    </form>
  );
}

/* ---------- start something new ---------- */
function StartRow({ role, onBlank, onPick, onMore }: { role: Role | "All roles"; onBlank: () => void; onPick: (id: string) => void; onMore: () => void }) {
  const [lib, setLib] = useState<Awaited<ReturnType<typeof loadIcons>> | null>(null);
  useEffect(() => {
    loadIcons().then(setLib, () => {});
  }, []);
  return (
    <div className="start-row">
      <button className="start-card blank" onClick={onBlank}>
        <span className="plus">+</span>
        <b>Blank board</b>
      </button>
      {START[role].map((tid) => {
        const t = findTemplate(tid);
        if (!t) return null;
        return (
          <button key={`${role}-${tid}`} className="start-card" onClick={() => onPick(tid)} title={t.desc}>
            <Preview build={t.build} lib={lib} />
            <b>{t.name}</b>
          </button>
        );
      })}
      <button className="start-card more" onClick={onMore}>
        <b>More templates</b>
        <small className="muted">{BLUEPRINTS.length} blueprints · 100+ templates</small>
      </button>
    </div>
  );
}

/* ---------- board list ---------- */
type RowProps = { be: HomeBackend; spaces: string[]; reload: () => void; setMsg: (m: string | null) => void };
const pending = { id: null as string | null };
function useActions({ be, reload, setMsg }: RowProps, b: HomeBoard) {
  return {
    star: async () => (await be.star(b.id, !b.starred), reload()),
    move: async (sp: string) => (await be.move(b.id, sp), reload()),
    remove: async () => {
      const owner = !b.role || b.role === "owner";
      if (pending.id !== b.id) {
        pending.id = b.id;
        return setMsg(`Click ${owner ? "Delete" : "Leave"} again to ${owner ? "delete" : "leave"} “${b.name}”.`);
      }
      pending.id = null;
      const m = await be.remove(b);
      setMsg(m || `Removed “${b.name}”.`);
      reload();
    },
  };
}

function BoardTable({ boards, opened, ...rp }: RowProps & { boards: HomeBoard[]; opened: Record<string, number> }) {
  if (!boards.length) return null;
  return (
    <table className="btable">
      <thead>
        <tr>
          <th>Name</th>
          <th>Space</th>
          <th>Last opened</th>
          <th>Modified</th>
          <th>Owner</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {boards.map((b) => (
          <BoardRow key={b.id} b={b} opened={opened[b.id]} {...rp} />
        ))}
      </tbody>
    </table>
  );
}
function BoardRow({ b, opened, ...rp }: RowProps & { b: HomeBoard; opened?: number }) {
  const a = useActions(rp, b);
  const owner = !b.role || b.role === "owner";
  const st = b.status && STATUS[b.status as keyof typeof STATUS];
  return (
    <tr>
      <td>
        <a href={rp.be.href(b.id)} className="bname">
          <span className="bdot" style={{ background: b.colors[0] ?? "#e9ecef" }} aria-hidden />
          <b translate="no">{b.name}</b>
          {st && (
            <i className="badge status" style={{ background: st.color }}>
              {st.label}
            </i>
          )}
        </a>
      </td>
      <td>
        {owner ? (
          <select className="mini" aria-label={`Space for ${b.name}`} value={b.space} onChange={(e) => a.move(e.target.value)}>
            <option value="">—</option>
            {rp.spaces.map((sp) => (
              <option key={sp}>{sp}</option>
            ))}
          </select>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className="muted">{opened ? ago(opened) : "—"}</td>
      <td className="muted">{ago(Date.parse(b.updatedAt))}</td>
      <td className="muted">{owner ? "You" : `${b.owner || "Someone"} · ${b.role === "editor" ? "can edit" : b.role === "commenter" ? "can comment" : "can view"}`}</td>
      <td className="acts">
        <button className={"star" + (b.starred ? " on" : "")} aria-pressed={b.starred} aria-label={b.starred ? `Unstar ${b.name}` : `Star ${b.name}`} title={b.starred ? "Unstar" : "Star"} onClick={a.star}>
          ★
        </button>
        <button className="tb" onClick={a.remove}>
          {owner ? "Delete" : "Leave"}
        </button>
      </td>
    </tr>
  );
}
function BoardCard({ b, ...rp }: RowProps & { b: HomeBoard }) {
  const a = useActions(rp, b);
  const owner = !b.role || b.role === "owner";
  const st = b.status && STATUS[b.status as keyof typeof STATUS];
  return (
    <div className="bcard">
      <a className="open" href={rp.be.href(b.id)}>
        <div className="thumb">
          {b.colors.map((c, i) => (
            <span key={i} style={{ background: c, left: 16 + (i % 6) * 34, top: 18 + Math.floor(i / 6) * 40 }} />
          ))}
          {st && (
            <i className="badge status" style={{ position: "absolute", right: 8, top: 8, background: st.color }}>
              {st.label}
            </i>
          )}
        </div>
      </a>
      <div className="bmeta">
        <button className={"star" + (b.starred ? " on" : "")} aria-pressed={b.starred} aria-label={b.starred ? "Unstar" : "Star"} onClick={a.star}>
          ★
        </button>
        <a href={rp.be.href(b.id)} className="grow" style={{ textDecoration: "none" }}>
          <b translate="no">{b.name}</b>
          <small className="muted">
            {b.count} items · {ago(Date.parse(b.updatedAt))}
            {b.space ? ` · ${b.space}` : ""}
          </small>
        </a>
        {owner && (
          <select className="mini" aria-label="Move to space" value={b.space} onChange={(e) => a.move(e.target.value)} title="Move to space">
            <option value="">No space</option>
            {rp.spaces.map((sp) => (
              <option key={sp}>{sp}</option>
            ))}
          </select>
        )}
        <button className="tb" onClick={a.remove}>
          {owner ? "Delete" : "Leave"}
        </button>
      </div>
    </div>
  );
}

export function Mark() {
  return (
    <span className="mark" aria-hidden>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="#1d1d1f">
        <circle cx="12" cy="9" r="6" />
        <path d="M11 14h2v9h-2z" />
      </svg>
    </span>
  );
}
