import type { Item } from "./types";

/** Sample content for the demo board. */
export function sampleBoard(): Item[] {
  let z = 0;
  const s = (id: string, x: number, y: number, text: string, color: string): Item => ({ id, type: "sticky", z: ++z, x, y, w: 160, h: 160, text, color, fs: 16 });
  const h = (x: number, text: string): Item => ({ id: "h" + x, type: "text", z: ++z, x, y: 0, w: 340, h: 40, text, color: "ink", fs: 24 });
  const wave = Array.from({ length: 15 }, (_, i) => [i * 10, 4 + Math.sin(i * 0.9) * 4] as [number, number]);
  return [
    { id: "f1", type: "frame", z: -1, x: -40, y: -40, w: 1180, h: 640, text: "Sprint 14 retro", color: "#ffffff" },
    { id: "note", type: "text", z: ++z, x: -40, y: -120, w: 640, h: 30, text: "Demo board: changes stay in this browser. Sign in to save and share boards.", color: "#8a8a8f", fs: 15 },
    h(0, "Went well"),
    h(380, "To improve"),
    h(760, "Ideas"),
    { id: "wave", type: "path", z: ++z, x: 760, y: 42, w: 140, h: 8, w0: 140, h0: 8, pts: wave, color: "#e5484d" },
    s("a1", 0, 70, "New onboarding cut drop-off by 18%", "#a8e6a1"),
    s("a2", 180, 70, "Pairing on the API migration", "#a8e6a1"),
    s("a3", 0, 250, "Release notes shipped on time", "#a8e6a1"),
    s("b1", 380, 70, "Flaky e2e tests block merges", "#ff9ec4"),
    s("b2", 560, 70, "Too many meetings on Tuesdays", "#ff9ec4"),
    s("b3", 380, 250, "Design handoff arrived late", "#ffb366"),
    s("c1", 760, 70, "Weekly 20-minute demo", "#ffe066"),
    s("c2", 940, 70, "Quarantine lane for flaky tests", "#9fd3ff"),
    s("c3", 760, 250, "No-meeting Thursdays", "#c9b6ff"),
    { id: "e1", type: "ellipse", z: ++z, x: 1260, y: 120, w: 220, h: 140, text: "Commit for sprint 15", color: "#ffe066", fs: 18 },
    { id: "r1", type: "rect", z: ++z, x: 1270, y: 380, w: 200, h: 100, text: "Owner: platform team\nReview on Jan 9", color: "#9fd3ff", fs: 16 },
    { id: "l1", type: "line", z: ++z, x: 0, y: 0, w: 1, h: 1, from: { id: "c3" }, to: { id: "e1" }, color: "ink" },
    { id: "l2", type: "line", z: ++z, x: 0, y: 0, w: 1, h: 1, from: { id: "c2" }, to: { id: "e1" }, color: "ink" },
    { id: "l3", type: "line", z: ++z, x: 0, y: 0, w: 1, h: 1, from: { id: "e1" }, to: { id: "r1" }, color: "ink" },
  ];
}
