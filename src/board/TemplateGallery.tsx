"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { drawItem, union } from "./draw";
import { CATEGORIES, TEMPLATES, type Category, type Template } from "./templates";
import { LIGHT_THEME, type Item } from "./types";

/** Searchable gallery of templates with live previews. */
export function TemplateGallery({ onPick, onClose }: { onPick: (t: Template) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<Category | "All">("All");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return TEMPLATES.filter((t) => (cat === "All" || t.category === cat) && (!s || `${t.name} ${t.desc} ${t.category}`.toLowerCase().includes(s)));
  }, [q, cat]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box panel gallery" role="dialog" aria-label="Templates">
        <div className="gal-head">
          <h2>Templates</h2>
          <input className="field grow" type="search" placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search templates" />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="chips" role="tablist">
          {(["All", ...CATEGORIES] as const).map((c) => (
            <button key={c} role="tab" aria-selected={cat === c} className="chip" onClick={() => setCat(c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="gal-grid">
          {list.map((t) => (
            <button key={t.id} className="gal-card" onClick={() => onPick(t)}>
              <Preview t={t} />
              <b>{t.name}</b>
              <small>{t.desc}</small>
            </button>
          ))}
          {!list.length && <p className="muted">No templates match “{q}”.</p>}
        </div>
      </div>
    </div>
  );
}

function Preview({ t }: { t: Template }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const items = t.build();
    const get = (id: string) => items.find((i) => i.id === id) as Item | undefined;
    const u = union(items, get);
    if (!u) return;
    const dpr = window.devicePixelRatio || 1,
      W = c.clientWidth,
      H = c.clientHeight;
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d")!;
    const s = Math.min((W - 16) / u.w, (H - 16) / u.h);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (W / 2 - (u.x + u.w / 2) * s), dpr * (H / 2 - (u.y + u.h / 2) * s));
    const theme = { ...LIGHT_THEME, font: getComputedStyle(document.body).fontFamily };
    for (const it of [...items].sort((a, b) => a.z - b.z)) drawItem(ctx, it, get, theme, s * 1.8);
  }, [t]);
  return <canvas ref={ref} className="gal-prev" aria-hidden />;
}
