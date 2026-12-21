"use client";
import { getLang } from "@/i18n/i18n";

import { useEffect, useMemo, useRef, useState } from "react";
import { drawItem, union } from "./draw";
import {
  BLUEPRINTS,
  CATEGORIES,
  FORMAT_TABS,
  FORMAT_TEMPLATES,
  fillIcons,
  findTemplate,
  inCategory,
  rank,
  setShowOnNew,
  showOnNew,
  TEMPLATES,
  type Blueprint,
  type Category,
  type FormatTab,
  type SavedTemplate,
  type TemplateStore,
} from "./catalog";
import { loadIcons } from "./ShapesPanel";
import { LIGHT_THEME, type Item } from "./types";

type View = { kind: "all" } | { kind: "mine" } | { kind: "cat"; cat: Category } | { kind: "blueprints" } | { kind: "formats"; tab: FormatTab | "All" };
/** Anything the gallery can show as a card. */
type Card = { key: string; name: string; desc?: string; tags?: string; build: () => Item[]; blueprint?: Blueprint; saved?: SavedTemplate };
type IconLib = Awaited<ReturnType<typeof loadIcons>>;

export type GalleryProps = {
  /** Insert (or start a board with) these items. */
  onPick: (items: Item[], name: string) => void;
  onClose: () => void;
  /** Create a space of boards from a blueprint; without it blueprints add their first board's content. */
  onBlueprint?: (bp: Blueprint) => void;
  /** The user's own saved templates. */
  store?: TemplateStore;
  /** The board's content (or selection), offered for saving as a template. */
  current?: () => { items: Item[]; selection: boolean };
  start?: "blueprints" | "formats" | "mine";
  query?: string;
};

/** Miro-style template picker: use cases, blueprints, format templates and your own templates, with previews. */
export function TemplateGallery({ onPick, onClose, onBlueprint, store, current, start, query }: GalleryProps) {
  const [q, setQ] = useState(query ?? "");
  const [view, setView] = useState<View>(start === "blueprints" ? { kind: "blueprints" } : start === "formats" ? { kind: "formats", tab: "All" } : start === "mine" ? { kind: "mine" } : { kind: "all" });
  const [sort, setSort] = useState<"rec" | "az">("rec");
  const [show, setShow] = useState(true);
  const [lib, setLib] = useState<IconLib | null>(null);
  const [preview, setPreview] = useState<Card | null>(null);
  const [mine, setMine] = useState<SavedTemplate[] | null>(null);
  const [saveName, setSaveName] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setShow(showOnNew());
    loadIcons().then(setLib, () => {});
    store?.list().then(setMine, () => setMine([]));
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setPreview((p) => {
        if (!p) onClose();
        return null;
      });
    };
    addEventListener("keydown", k, true);
    return () => removeEventListener("keydown", k, true);
  }, [onClose, store]);

  const cards: Card[] = useMemo(() => {
    const s = q.trim().toLowerCase();
    const match = (c: Card) => !s || `${c.name} ${c.desc ?? ""} ${c.tags ?? ""}`.toLowerCase().includes(s);
    let list: Card[];
    if (view.kind === "blueprints") {
      list = BLUEPRINTS.map((bp) => ({ key: bp.id, name: bp.name, desc: `${bp.desc} · ${bp.boards.length} boards`, tags: "blueprint", blueprint: bp, build: () => findTemplate(bp.boards[0].templates[0])?.build() ?? [] }));
    } else if (view.kind === "formats") {
      list = FORMAT_TEMPLATES.filter((f) => view.tab === "All" || f.tab === view.tab).map((f) => ({ key: f.id, name: f.name, desc: f.tab, tags: f.tab, build: f.build }));
    } else if (view.kind === "mine") {
      list = (mine ?? []).map((t) => ({ key: t.id, name: t.name, desc: t.createdAt ? `Saved ${new Date(t.createdAt).toLocaleDateString(getLang())}` : "Your template", saved: t, build: () => structuredClone(t.items) }));
    } else {
      const ts = TEMPLATES.filter((t) => view.kind === "all" || inCategory(t, view.cat));
      if (sort === "rec") ts.sort((a, b) => rank(a) - rank(b));
      list = ts.map((t) => ({ key: t.id, name: t.name, desc: t.desc, tags: `${t.category} ${(t.also ?? []).join(" ")} ${(t.roles ?? []).join(" ")}`, build: t.build }));
    }
    if (sort === "az") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    return list.filter(match);
  }, [q, view, sort, mine]);

  const use = async (c: Card) => {
    if (c.blueprint && onBlueprint) return onBlueprint(c.blueprint);
    onPick(await fillIcons(c.build()), c.name);
  };
  const title = view.kind === "all" ? "All templates" : view.kind === "mine" ? "My templates" : view.kind === "cat" ? view.cat : view.kind === "blueprints" ? "Blueprints" : "Format templates";

  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box panel gallery tg" role="dialog" aria-label="Templates">
        <nav className="tg-nav" aria-label="Template categories">
          <button className="side-item" aria-current={view.kind === "all"} onClick={() => setView({ kind: "all" })}>
            All templates
          </button>
          {store && (
            <button className="side-item" aria-current={view.kind === "mine"} onClick={() => setView({ kind: "mine" })}>
              My templates <small>{mine?.length ?? ""}</small>
            </button>
          )}
          <p className="side-h">Use cases</p>
          {CATEGORIES.map((c) => (
            <button key={c} className="side-item" aria-current={view.kind === "cat" && view.cat === c} onClick={() => setView({ kind: "cat", cat: c })}>
              {c}
            </button>
          ))}
          <p className="side-h">Types</p>
          <button className="side-item" aria-current={view.kind === "blueprints"} onClick={() => setView({ kind: "blueprints" })}>
            Blueprints
          </button>
          <button className="side-item" aria-current={view.kind === "formats"} onClick={() => setView({ kind: "formats", tab: "All" })}>
            Format templates
          </button>
        </nav>
        <div className="tg-main">
          <div className="gal-head">
            <input className="field grow" type="search" placeholder="Search templates by name or use case" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search templates" />
            <label className="chk" title="Open this gallery when you create a new board">
              <input
                type="checkbox"
                checked={show}
                onChange={(e) => {
                  setShow(e.target.checked);
                  setShowOnNew(e.target.checked);
                }}
              />
              Show when creating a board
            </label>
            <button className="btn" onClick={onClose} aria-label="Close templates">
              Close
            </button>
          </div>
          <div className="tg-title">
            <h2>{q ? `Results for “${q}”` : title}</h2>
            <span className="sp" />
            {view.kind !== "blueprints" && (
              <label className="small muted">
                Sort by{" "}
                <select className="mini" value={sort} onChange={(e) => setSort(e.target.value as "rec" | "az")} aria-label="Sort templates">
                  <option value="rec">Recommended</option>
                  <option value="az">Name (A–Z)</option>
                </select>
              </label>
            )}
          </div>
          {view.kind === "blueprints" && <p className="muted small tg-sub">Skip the setup: each blueprint creates a space with several boards ready to go.</p>}
          {view.kind === "formats" && (
            <div className="chips" role="tablist">
              {(["All", ...FORMAT_TABS] as const).map((t) => (
                <button key={t} role="tab" aria-selected={view.tab === t} className="chip" onClick={() => setView({ kind: "formats", tab: t })}>
                  {t}
                </button>
              ))}
            </div>
          )}
          {view.kind === "mine" && current && (
            <div className="tg-save">
              {saveName === null ? (
                <button className="btn" onClick={() => setSaveName(current().selection ? "Selection template" : "My template")}>
                  + Save {current().selection ? "selection" : "this board"} as a template
                </button>
              ) : (
                <form
                  className="row"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const { items } = current();
                    if (!items.length) return setMsg("There's nothing on the board to save yet.");
                    try {
                      await store!.save(saveName.trim() || "My template", items);
                      setSaveName(null);
                      setMsg("Saved. It's in My templates on every board.");
                      setMine(await store!.list());
                    } catch (err) {
                      setMsg((err as Error).message);
                    }
                  }}
                >
                  <input className="field" autoFocus value={saveName} onChange={(e) => setSaveName(e.target.value)} aria-label="Template name" />
                  <button className="btn pri">Save</button>
                  <button type="button" className="btn" onClick={() => setSaveName(null)}>
                    Cancel
                  </button>
                </form>
              )}
              {msg && <span className="muted small">{msg}</span>}
            </div>
          )}
          <div className="gal-grid">
            {cards.map((c) => (
              <div key={c.key} className="gal-card tg-card">
                <button className="tg-open" onClick={() => setPreview(c)} aria-label={`Preview ${c.name}`}>
                  <Preview build={c.build} lib={lib} />
                  {c.blueprint && <i className="badge bp">Blueprint</i>}
                </button>
                <div className="tg-hover">
                  <button className="btn pri" onClick={() => use(c)}>
                    {c.blueprint && onBlueprint ? "Use blueprint" : "Use template"}
                  </button>
                  <button className="btn" onClick={() => setPreview(c)}>
                    Preview
                  </button>
                </div>
                <b>{c.name}</b>
                <small>{c.desc}</small>
                {c.saved && store && (
                  <button
                    className="tb tg-del"
                    title="Delete this template"
                    onClick={async () => {
                      await store.remove(c.saved!.id);
                      setMine(await store.list());
                    }}
                  >
                    Delete
                  </button>
                )}
              </div>
            ))}
            {!cards.length && <p className="muted">{view.kind === "mine" && !q ? "You haven't saved any templates yet. Open a board you like and save it from here." : `No templates match “${q}”.`}</p>}
          </div>
        </div>
        {preview && (
          <div className="tg-preview" role="dialog" aria-label={`${preview.name} preview`}>
            <div className="tg-pv-head">
              <button className="btn" onClick={() => setPreview(null)}>
                ‹ Back
              </button>
              <h2>{preview.name}</h2>
              <span className="sp" />
              <button className="btn pri" onClick={() => use(preview)}>
                {preview.blueprint && onBlueprint ? "Use blueprint" : "Use template"}
              </button>
            </div>
            <p className="muted">{preview.desc}</p>
            {preview.blueprint ? (
              <div className="gal-grid">
                {preview.blueprint.boards.map((b) => (
                  <div key={b.name} className="gal-card">
                    <Preview build={() => b.templates.flatMap((tid) => findTemplate(tid)?.build() ?? []).slice(0, 400)} lib={lib} />
                    <b>{b.name}</b>
                    <small>{b.templates.map((tid) => findTemplate(tid)?.name).join(", ")}</small>
                  </div>
                ))}
              </div>
            ) : (
              <Preview build={preview.build} lib={lib} big />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Draws a template's items scaled to fit; waits until it scrolls into view. */
export function Preview({ build, lib, big }: { build: () => Item[]; lib: IconLib | null; big?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const c = ref.current!;
    if (typeof IntersectionObserver === "undefined") return setSeen(true);
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (setSeen(true), io.disconnect()), { rootMargin: "200px" });
    io.observe(c);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    const c = ref.current!;
    let items = build();
    if (lib) items = items.map((i) => (i.type === "icon" && !i.d && i.icon && lib.names[i.icon] !== undefined ? { ...i, d: lib.paths[lib.names[i.icon]] } : i));
    const get = (id: string) => items.find((i) => i.id === id) as Item | undefined;
    const u = union(items, get);
    if (!u) return;
    const dpr = window.devicePixelRatio || 1,
      W = c.clientWidth,
      H = c.clientHeight;
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    const pad = big ? 24 : 12;
    const s = Math.min((W - pad * 2) / u.w, (H - pad * 2) / u.h);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (W / 2 - (u.x + u.w / 2) * s), dpr * (H / 2 - (u.y + u.h / 2) * s));
    const theme = { ...LIGHT_THEME, font: getComputedStyle(document.body).fontFamily };
    for (const it of [...items].sort((a, b) => a.z - b.z)) drawItem(ctx, it, get, theme, s * (big ? 1 : 1.8));
  }, [build, lib, seen, big]);
  return <canvas ref={ref} className={big ? "gal-prev big" : "gal-prev"} aria-hidden />;
}
