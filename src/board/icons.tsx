const PATHS: Record<string, string> = {
  select: "M5 3l14 8-6 1.5L10 19z",
  hand: "M8 13V5.5a1.5 1.5 0 013 0V12m0-6.5a1.5 1.5 0 013 0V12m0-5a1.5 1.5 0 013 0v7a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L3.5 13a1.5 1.5 0 012.5-1.6L8 14",
  sticky: "M4 4h16v10l-6 6H4zM14 20v-6h6",
  text: "M5 6V4h14v2M12 4v16M9 20h6",
  rect: "M5.5 6h13A1.5 1.5 0 0120 7.5v9a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 16.5v-9A1.5 1.5 0 015.5 6z",
  ellipse: "M3.5 12a8.5 6.5 0 1017 0 8.5 6.5 0 10-17 0",
  line: "M5 19L19 5M12 5h7v7",
  pen: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  frame: "M7 3v18M17 3v18M3 7h18M3 17h18",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3",
  redo: "M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3",
  help: "M12 3a9 9 0 100 18 9 9 0 100-18M9.5 9.5a2.5 2.5 0 015 .5c0 1.7-2.5 2-2.5 3.5M12 17h.01",
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  back: "M15 5l-7 7 7 7",
};

export function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
