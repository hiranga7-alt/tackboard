"use client";

import { useEffect, useMemo, useState } from "react";
import type { BoardEngine } from "./engine";
import { Icon } from "./icons";
import type { ShapeKind } from "./types";

type IconData = { paths: string[]; names: Record<string, number> };
let iconCache: IconData | null = null;
/** The icon library is ~360 KB, so it's only loaded when the panel opens. */
export async function loadIcons(): Promise<IconData> {
  if (!iconCache) {
    const m = (await import("./icon-data.json")) as unknown as { default?: IconData } & IconData;
    iconCache = m.default ?? m;
  }
  return iconCache;
}

const SHAPE_SETS: { name: string; shapes: [ShapeKind, string][] }[] = [
  {
    name: "Basic shapes",
    shapes: [
      ["rect", "Rectangle"], ["round", "Rounded rectangle"], ["ellipse", "Circle / ellipse"], ["triangle", "Triangle"], ["diamond", "Diamond"], ["pentagon", "Pentagon"],
      ["hexagon", "Hexagon"], ["octagon", "Octagon"], ["star", "Star"], ["cross", "Cross"], ["arrow", "Block arrow"], ["chevron", "Chevron"],
      ["parallelogram", "Parallelogram"], ["trapezoid", "Trapezoid"], ["cloud", "Cloud"], ["cylinder", "Cylinder"], ["document", "Document"], ["bubble", "Speech bubble"],
    ],
  },
  {
    name: "Flowchart",
    shapes: [
      ["round", "Process"], ["diamond", "Decision"], ["ellipse", "Start / end"], ["parallelogram", "Input / output"], ["document", "Document"], ["cylinder", "Database"],
      ["hexagon", "Preparation"], ["rect", "Predefined process"], ["trapezoid", "Manual operation"], ["octagon", "Stop"], ["chevron", "Step"], ["cloud", "External / cloud"],
    ],
  },
];

/** Curated icon groups (Lucide names). Names missing from the installed set are skipped. */
const ICON_SETS: [string, string[]][] = [
  ["Network", ["router", "server", "server-cog", "server-crash", "network", "wifi", "wifi-off", "globe", "cloud", "cable", "ethernet-port", "radio-tower", "satellite-dish", "antenna", "signal", "brick-wall-fire", "shield", "shield-check", "lock", "plug", "usb", "bluetooth", "hard-drive", "database", "cctv", "printer"]],
  ["Devices", ["laptop", "monitor", "smartphone", "tablet", "tv", "keyboard", "mouse", "webcam", "headphones", "speaker", "watch", "camera", "phone", "printer", "gamepad-2", "cpu", "memory-stick", "hard-drive", "circuit-board", "battery", "monitor-smartphone", "projector"]],
  ["Cloud & data", ["cloud", "cloud-upload", "cloud-download", "cloud-cog", "database", "database-backup", "database-zap", "container", "box", "boxes", "layers", "workflow", "webhook", "git-branch", "git-merge", "git-pull-request", "code", "braces", "terminal", "binary", "bug", "cog", "settings", "folder", "file", "file-text", "archive", "package", "hard-drive-download", "table", "chart-bar", "chart-line", "chart-pie"]],
  ["Security", ["shield", "shield-check", "shield-alert", "lock", "lock-open", "key", "key-round", "fingerprint", "scan-face", "eye", "eye-off", "user-check", "badge-check", "siren", "triangle-alert", "brick-wall-fire", "scan-line", "qr-code"]],
  ["People & business", ["user", "users", "user-plus", "user-check", "users-round", "building", "building-2", "house", "factory", "warehouse", "store", "briefcase", "handshake", "landmark", "banknote", "wallet", "credit-card", "receipt", "shopping-cart", "truck", "target", "trophy", "lightbulb", "rocket", "flag", "calendar", "clock", "graduation-cap", "scale"]],
  ["Communication", ["mail", "message-square", "message-circle", "phone", "phone-call", "video", "mic", "bell", "megaphone", "send", "share-2", "link", "at-sign", "rss", "inbox", "calendar-check", "presentation"]],
  ["Arrows & symbols", ["arrow-right", "arrow-left", "arrow-up", "arrow-down", "arrow-left-right", "arrow-up-down", "move", "refresh-cw", "repeat", "shuffle", "check", "x", "plus", "minus", "circle-check", "circle-x", "info", "circle-help", "star", "heart", "thumbs-up", "thumbs-down", "zap", "flame", "sparkles", "map-pin", "search", "filter", "download", "upload"]],
];

type Props = { eng: BoardEngine | null; onClose: () => void; onUpload: () => void };

export function ShapesPanel({ eng, onClose, onUpload }: Props) {
  const [q, setQ] = useState("");
  const [icons, setIcons] = useState<IconData | null>(iconCache);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    loadIcons().then(setIcons);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);

  const s = q.trim().toLowerCase().replace(/\s+/g, "-");
  const found = useMemo(() => {
    if (!icons || !s) return [];
    const seen = new Set<number>();
    const out: [string, string][] = [];
    for (const [name, i] of Object.entries(icons.names)) {
      if (!name.includes(s) || seen.has(i)) continue;
      seen.add(i);
      out.push([name, icons.paths[i]]);
      if (out.length >= 240) break;
    }
    return out.sort((a, b) => (a[0].startsWith(s) ? 0 : 1) - (b[0].startsWith(s) ? 0 : 1) || a[0].length - b[0].length);
  }, [icons, s]);
  const shapeHits = s ? SHAPE_SETS.flatMap((g) => g.shapes).filter(([k, label]) => `${k} ${label}`.toLowerCase().replace(/\s+/g, "-").includes(s)) : [];

  const drag = (payload: object) => (e: React.DragEvent) => {
    e.dataTransfer.setData("application/x-tackboard", JSON.stringify(payload));
    e.dataTransfer.effectAllowed = "copy";
  };
  const iconBtn = (name: string, d: string) => (
    <button key={name} className="lib-ic" title={name.replace(/-/g, " ")} aria-label={name.replace(/-/g, " ")} draggable onDragStart={drag({ kind: "icon", name, d })} onClick={() => eng?.addIcon(name, d)}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={d} />
      </svg>
    </button>
  );
  const shapeBtn = ([k, label]: [ShapeKind, string], key: string) => (
    <button key={key} className="lib-ic" title={label} aria-label={label} draggable onDragStart={drag({ kind: "shape", shape: k })} onClick={() => eng?.addShape(k)}>
      <Icon name={`s-${k}`} size={22} />
    </button>
  );
  const lines: [string, string, "straight" | "elbow" | "curve", "none" | "end"][] = [
    ["Line", "line-plain", "straight", "none"],
    ["Arrow", "route-straight", "straight", "end"],
    ["Elbow connector", "route-elbow", "elbow", "end"],
    ["Curved connector", "route-curve", "curve", "end"],
  ];

  return (
    <aside className="lib panel" aria-label="Shapes and icons">
      <header className="lib-head">
        <b>Shapes and icons</b>
        <span className="sp" />
        <button className="ib sm" onClick={onClose} aria-label="Close" title="Close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div className="lib-search">
        <Icon name="search" size={16} />
        <input type="search" placeholder="Search shapes and 2,000+ icons" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search shapes and icons" />
      </div>
      <div className="lib-body">
        {s ? (
          <>
            {!!shapeHits.length && (
              <section>
                <p className="lib-h">Shapes</p>
                <div className="lib-grid">{shapeHits.map((h, i) => shapeBtn(h, `${h[0]}${i}`))}</div>
              </section>
            )}
            <section>
              <p className="lib-h">Icons {icons ? `(${found.length}${found.length === 240 ? "+" : ""})` : ""}</p>
              {!icons ? <p className="muted small">Loading…</p> : found.length ? <div className="lib-grid">{found.map(([n, d]) => iconBtn(n, d))}</div> : <p className="muted small">No icons match “{q}”. Try router, cloud, user, lock…</p>}
            </section>
          </>
        ) : (
          <>
            <section>
              <p className="lib-h">Connectors</p>
              <div className="lib-grid">
                {lines.map(([label, ic, route, arrows]) => (
                  <button
                    key={label}
                    className="lib-ic"
                    title={label}
                    aria-label={label}
                    onClick={() => {
                      eng?.setOpts({ line: { route, arrows } });
                      eng?.setTool("line");
                    }}
                  >
                    <Icon name={ic} size={22} />
                  </button>
                ))}
              </div>
            </section>
            {SHAPE_SETS.map((g) => (
              <section key={g.name}>
                <p className="lib-h">{g.name}</p>
                <div className="lib-grid">{g.shapes.map((sh, i) => shapeBtn(sh, `${g.name}${i}`))}</div>
              </section>
            ))}
            {ICON_SETS.map(([name, list]) => {
              const avail = icons ? list.filter((n) => n in icons.names) : [];
              const shown = open[name] ? avail : avail.slice(0, 12);
              return (
                <section key={name}>
                  <p className="lib-h">
                    {name}
                    {avail.length > 12 && (
                      <button className="link" onClick={() => setOpen({ ...open, [name]: !open[name] })}>
                        {open[name] ? "Less" : `All ${avail.length}`}
                      </button>
                    )}
                  </p>
                  {icons ? <div className="lib-grid">{shown.map((n) => iconBtn(n, icons.paths[icons.names[n]]))}</div> : <p className="muted small">Loading…</p>}
                </section>
              );
            })}
            <section>
              <p className="lib-h">Your shapes</p>
              <button className="btn" style={{ width: "100%" }} onClick={onUpload}>
                Upload SVG or image
              </button>
            </section>
            <p className="muted small lib-credit">Icons: Lucide (ISC licence). Double-click an icon on the board to give it a label.</p>
          </>
        )}
      </div>
    </aside>
  );
}
