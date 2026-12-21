"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BoardEngine, UIState } from "./engine";
import { Icon } from "./icons";
import { FRAME_PRESETS, HIGHLIGHT_COLORS, PALETTE, PEN_COLORS, type ShapeKind, type Tool } from "./types";
import { FORMATS } from "./formats";
import { fillIcons } from "./catalog";

type Fly = "formats" | "line" | "shape" | "sticky" | "pen" | "frame" | "more" | null;

const SHAPE_NAMES: Record<string, string> = {
  octagon: "Octagon",
  cloud: "Cloud",
  document: "Document",
  chevron: "Chevron",
  rect: "Rectangle",
  round: "Rounded rectangle",
  ellipse: "Ellipse",
  triangle: "Triangle",
  diamond: "Diamond",
  pentagon: "Pentagon",
  hexagon: "Hexagon",
  star: "Star",
  parallelogram: "Parallelogram",
  trapezoid: "Trapezoid",
  cylinder: "Cylinder",
  bubble: "Speech bubble",
  arrow: "Block arrow",
  cross: "Cross",
};
const swatch = (c: string) => (c === "ink" ? "var(--ink)" : c);

/** The vertical tool rail on the left, with fly-out option panels, plus the undo/redo panel under it. */
type ToolbarProps = {
  eng: BoardEngine | null;
  ui: UIState | null;
  onUpload: () => void;
  onTemplates: () => void;
  onShapesPanel: () => void;
  onAi?: () => void;
  onPresent: () => void;
  onInserted?: (name: string) => void;
  onTalktrack?: () => void;
  onAction?: (a: "engage" | "talktrack" | "embed" | "code") => void;
};

export function Toolbar({ eng, ui, onUpload, onTemplates, onShapesPanel, onAi, onPresent, onInserted, onTalktrack, onAction }: ToolbarProps) {
  const [sub, setSub] = useState<string | null>(null);
  const [fly, setFly] = useState<Fly>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [, force] = useState(0);
  const flyRef = useRef<HTMLDivElement>(null);
  const tool = ui?.tool;
  const o = eng?.opts;

  useEffect(() => {
    if (!fly) return;
    const close = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!flyRef.current?.contains(t) && !t.closest?.("[data-fly]")) {
        setFly(null);
        setSub(null);
      }
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFly(null);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [fly]);

  const pick = (t: Tool, f: Fly | null = null) => (e: React.MouseEvent<HTMLButtonElement>) => {
    eng?.setTool(t);
    if (f) {
      setAnchor(e.currentTarget.getBoundingClientRect());
      setFly(fly === f ? null : f);
    } else setFly(null);
  };
  const opt = (fn: () => void, t?: Tool, close = true) => () => {
    fn();
    if (t) eng?.setTool(t);
    force((n) => n + 1);
    if (close) setFly(null);
  };
  const toggleFly = (f: Fly) => (e: React.MouseEvent<HTMLButtonElement>) => {
    setAnchor(e.currentTarget.getBoundingClientRect());
    setFly(fly === f ? null : f);
  };

  const Btn = ({ t, label, k, icon, f, active, onClick }: { t?: Tool; label: string; k?: string; icon: string; f?: Fly; active?: boolean; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void }) => (
    <button
      className={"tool" + (f ? " has-fly" : "")}
      data-fly={f || undefined}
      aria-pressed={active ?? (t ? tool === t : false)}
      aria-expanded={f ? fly === f : undefined}
      title={k ? `${label} (${k})` : label}
      aria-label={label}
      onClick={onClick ?? (t ? pick(t, f) : undefined)}
    >
      <Icon name={icon} />
    </button>
  );

  return (
    <>
      <div className="rail">
        <nav className="tools panel" aria-label="Tools">
          <Btn t="select" label="Select" k="V" icon="select" />
          <Btn label="Formats and flows" icon="formats" f="formats" active={fly === "formats"} onClick={(e) => (setSub(null), toggleFly("formats")(e))} />
          <Btn label="Templates" icon="templates" onClick={() => (setFly(null), onTemplates())} />
          <Btn t="line" label="Connection line" k="C" icon="line" f="line" />
          <Btn t="text" label="Text" k="T" icon="text" />
          <Btn t="shape" label="Shapes" k="S" icon="shape" f="shape" />
          <Btn t="sticky" label="Sticky note" k="N" icon="sticky" f="sticky" />
          <Btn t={tool === "highlighter" || tool === "eraser" ? tool : "pen"} label="Pen, highlighter, eraser" k="P" icon={tool === "highlighter" ? "highlighter" : tool === "eraser" ? "eraser" : "pen"} f="pen" active={tool === "pen" || tool === "highlighter" || tool === "eraser"} />
          <Btn t="comment" label="Comment" k="K" icon="comment" />
          <Btn t="frame" label="Frame" k="F" icon="frame" f="frame" />
          <Btn t="mind" label="Mind map" k="M" icon="mind" />
          <Btn label="Upload image" icon="upload" onClick={() => (setFly(null), onUpload())} />
          <Btn label="More tools" icon="more" f="more" active={fly === "more" || tool === "hand" || tool === "laser"} onClick={toggleFly("more")} />
        </nav>
        <div className="tools panel">
          <button className="tool" onClick={() => eng?.undo()} disabled={!ui?.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
            <Icon name="undo" />
          </button>
          <button className="tool" onClick={() => eng?.redo()} disabled={!ui?.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            <Icon name="redo" />
          </button>
        </div>
      </div>

      {fly === "formats" && sub && anchor && (
        <div className="fly panel sub" style={{ left: anchor.right + 268, top: Math.max(12, Math.min(anchor.top - 8, window.innerHeight - 380)) }} data-fly="sub">
          {(() => {
            const g = FORMATS.find((x) => x.id === sub)!;
            return (
              <>
                <p className="fly-h">{g.name}</p>
                <div className="list">
                  {g.items!.map((f) => (
                    <button
                      key={f.id}
                      onClick={() => {
                        fillIcons(f.build()).then((items) => eng?.insertCentered(items));
                        onInserted?.(f.name);
                        setFly(null);
                      }}
                    >
                      <span>{f.name}</span>
                    </button>
                  ))}
                  {g.action === "present" && (
                    <button onClick={() => (setFly(null), onPresent())}>
                      <span>Present frames as slides</span>
                      <small>P</small>
                    </button>
                  )}
                </div>
              </>
            );
          })()}
        </div>
      )}
      {fly && anchor && o && (
        <div ref={flyRef} className="fly panel" style={{ left: anchor.right + 10, top: Math.max(12, Math.min(anchor.top - 8, window.innerHeight - 380)) }} role="dialog" aria-label="Tool options">
          {fly === "shape" && (
            <Section title="Shapes and lines">
              <div className="grid4">
                {(
                  [
                    ["Line", "line-plain", "straight", "none"],
                    ["Arrow", "route-straight", "straight", "end"],
                    ["Elbow connector", "route-elbow", "elbow", "end"],
                    ["Curved connector", "route-curve", "curve", "end"],
                  ] as const
                ).map(([label, ic, route, arrows]) => (
                  <button key={label} className="opt" title={label} aria-label={label} onClick={opt(() => eng!.setOpts({ line: { route, arrows } }), "line")}>
                    <Icon name={ic} size={22} />
                  </button>
                ))}
                {(["rect", "round", "ellipse", "diamond", "star", "triangle", "bubble", "arrow", "hexagon", "cylinder", "cloud", "document"] as ShapeKind[]).map((s) => (
                  <button key={s} className="opt" aria-pressed={tool === "shape" && o.shape === s} title={SHAPE_NAMES[s]} aria-label={SHAPE_NAMES[s]} onClick={opt(() => eng!.setOpts({ shape: s }), "shape")}>
                    <Icon name={`s-${s}`} size={22} />
                  </button>
                ))}
              </div>
              <button className="btn more-btn" onClick={() => (setFly(null), onShapesPanel())}>
                More shapes and icons
              </button>
              <p className="hint">Click a shape, then click or drag on the board.</p>
            </Section>
          )}
          {fly === "formats" && (
            <Section title="Formats and flows">
              <div className="list">
                {FORMATS.map((g) => (
                  <button
                    key={g.id}
                    aria-expanded={g.items ? sub === g.id : undefined}
                    onClick={() => {
                      if (g.items) return setSub(sub === g.id ? null : g.id);
                      setFly(null);
                      if (g.action === "ai") return onAi?.();
                      if (g.action === "mind") return eng?.setTool("mind");
                      if (g.action === "engage" || g.action === "talktrack" || g.action === "embed" || g.action === "code") return onAction?.(g.action);
                      if (g.build) {
                        fillIcons(g.build()).then((items) => eng?.insertCentered(items));
                        onInserted?.(g.name);
                      }
                    }}
                  >
                    <Icon name={g.icon} /> <span>{g.name}</span>
                    {g.items && <Icon name="chevron" size={14} />}
                  </button>
                ))}
              </div>
            </Section>
          )}
          {fly === "sticky" && (
            <Section title="Sticky note colour">
              <div className="grid6">
                {PALETTE.slice(0, 24).map((c) => (
                  <button key={c} className="sw big" aria-pressed={o.sticky === c} aria-label={`Sticky ${c}`} style={{ background: c }} onClick={opt(() => eng!.setOpts({ sticky: c }), "sticky")} />
                ))}
              </div>
              <label className="cp-custom" style={{ marginTop: 10 }}>
                <input type="color" value={/^#[0-9a-f]{6}$/i.test(o.sticky) ? o.sticky : "#ffe066"} onChange={(e) => (eng!.setOpts({ sticky: e.target.value }), eng!.setTool("sticky"), force((n) => n + 1))} aria-label="Custom sticky colour" />
                <span>Custom colour…</span>
              </label>
              <p className="hint">Tip: double-click empty canvas for a quick sticky.</p>
            </Section>
          )}
          {fly === "pen" && (
            <Section title="Draw">
              <div className="seg">
                {(["pen", "highlighter", "eraser"] as const).map((t) => (
                  <button key={t} className="opt wide" aria-pressed={tool === t} onClick={opt(() => {}, t, false)}>
                    <Icon name={t} />
                    <span>{t === "pen" ? "Pen" : t === "highlighter" ? "Highlighter" : "Eraser"}</span>
                  </button>
                ))}
              </div>
              {tool !== "eraser" && (
                <>
                  <p className="sub">Colour</p>
                  <div className="row tight">
                    {(tool === "highlighter" ? HIGHLIGHT_COLORS : PEN_COLORS).map((c) => {
                      const cur = tool === "highlighter" ? o.highlighter.color : o.pen.color;
                      return (
                        <button
                          key={c}
                          className="sw"
                          aria-pressed={cur === c}
                          aria-label={`Colour ${c}`}
                          style={{ background: swatch(c) }}
                          onClick={opt(() => (tool === "highlighter" ? eng!.setOpts({ highlighter: { ...o.highlighter, color: c } }) : eng!.setOpts({ pen: { ...o.pen, color: c } })), undefined, false)}
                        />
                      );
                    })}
                    <label className="cp-custom icon" title="Custom colour">
                      <input
                        type="color"
                        aria-label="Custom pen colour"
                        value={(() => {
                          const c = tool === "highlighter" ? o.highlighter.color : o.pen.color;
                          return /^#[0-9a-f]{6}$/i.test(c) ? c : "#2f5bff";
                        })()}
                        onChange={(e) => {
                          const c = e.target.value;
                          if (tool === "highlighter") eng!.setOpts({ highlighter: { ...o.highlighter, color: c } });
                          else eng!.setOpts({ pen: { ...o.pen, color: c } });
                          force((n) => n + 1);
                        }}
                      />
                    </label>
                  </div>
                  <p className="sub">Thickness</p>
                  <div className="row tight">
                    {(tool === "highlighter" ? [12, 18, 28] : [2, 3, 6, 10]).map((w) => {
                      const cur = tool === "highlighter" ? o.highlighter.width : o.pen.width;
                      return (
                        <button
                          key={w}
                          className="opt"
                          aria-pressed={cur === w}
                          aria-label={`Thickness ${w}`}
                          onClick={opt(() => (tool === "highlighter" ? eng!.setOpts({ highlighter: { ...o.highlighter, width: w } }) : eng!.setOpts({ pen: { ...o.pen, width: w } })), undefined, false)}
                        >
                          <span className="dot" style={{ width: Math.min(22, w + 2), height: Math.min(22, w + 2) }} />
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              {tool === "eraser" && <p className="hint">Drag across pen and highlighter strokes to erase them.</p>}
            </Section>
          )}
          {fly === "line" && (
            <Section title="Connection line">
              <p className="sub">Style</p>
              <div className="row tight">
                {(["straight", "elbow", "curve"] as const).map((r) => (
                  <button key={r} className="opt" aria-pressed={o.line.route === r} title={r} aria-label={`${r} line`} onClick={opt(() => eng!.setOpts({ line: { ...o.line, route: r } }), "line", false)}>
                    <Icon name={`route-${r}`} />
                  </button>
                ))}
              </div>
              <p className="sub">Arrowheads</p>
              <div className="row tight">
                {(["none", "end", "both"] as const).map((a) => (
                  <button key={a} className="opt" aria-pressed={o.line.arrows === a} title={a} aria-label={`Arrowheads: ${a}`} onClick={opt(() => eng!.setOpts({ line: { ...o.line, arrows: a } }), "line", false)}>
                    <Icon name={`arrows-${a}`} />
                  </button>
                ))}
              </div>
              <p className="hint">Drag from one item to another; the line stays attached when they move.</p>
            </Section>
          )}
          {fly === "frame" && (
            <Section title="Frame">
              <div className="list">
                {FRAME_PRESETS.map(([label, size]) => (
                  <button key={label} aria-pressed={JSON.stringify(o.frame) === JSON.stringify(size)} onClick={opt(() => eng!.setOpts({ frame: size }), "frame")}>
                    <span>{label}</span>
                    {size && <small>{`${size[0]}×${size[1]}`}</small>}
                  </button>
                ))}
              </div>
            </Section>
          )}
          {fly === "more" && (
            <Section title="More tools">
              <div className="list">
                <button onClick={opt(() => {}, "hand")}>
                  <Icon name="hand" /> <span>Hand (pan)</span>
                  <small>H</small>
                </button>
                <button onClick={opt(() => {}, "highlighter")}>
                  <Icon name="highlighter" /> <span>Highlighter</span>
                  <small>I</small>
                </button>
                <button onClick={opt(() => {}, "eraser")}>
                  <Icon name="eraser" /> <span>Eraser</span>
                  <small>E</small>
                </button>
                <button onClick={opt(() => {}, "laser")}>
                  <Icon name="laser" /> <span>Laser pointer</span>
                  <small>G</small>
                </button>
                <button onClick={() => (setFly(null), onShapesPanel())}>
                  <Icon name="shape" /> <span>Shapes and icons library</span>
                </button>
                <button onClick={() => (setFly(null), onPresent())}>
                  <Icon name="presentation" /> <span>Present frames</span>
                </button>
                {onTalktrack && (
                  <button onClick={() => (setFly(null), onTalktrack())}>
                    <Icon name="talktrack" /> <span>Record a Talktrack</span>
                  </button>
                )}
                <button onClick={opt(() => eng!.setOpts({ shape: "diamond" }), "shape")}>
                  <Icon name="s-diamond" /> <span>Decision (flowchart)</span>
                </button>
                <button onClick={opt(() => eng!.setOpts({ shape: "cylinder" }), "shape")}>
                  <Icon name="s-cylinder" /> <span>Database (flowchart)</span>
                </button>
              </div>
            </Section>
          )}
        </div>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <p className="fly-h">{title}</p>
      {children}
    </>
  );
}
