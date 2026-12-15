const PATHS: Record<string, string> = {
  select: "M5 3l14 8-6 1.5L10 19z",
  hand: "M8 13V5.5a1.5 1.5 0 013 0V12m0-6.5a1.5 1.5 0 013 0V12m0-5a1.5 1.5 0 013 0v7a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L3.5 13a1.5 1.5 0 012.5-1.6L8 14",
  templates: "M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM4 9h16M10 9v11",
  line: "M6.5 17.5a2.5 2.5 0 11-.01 0M9 15l6-6M14 4h6v6",
  text: "M5 6V4h14v2M12 4v16M9 20h6",
  shape: "M4 4h7v7H4zM17.5 4a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM7.5 13.5l4 6.5h-8zM14 20l6-6M16 14h4v4",
  sticky: "M4 4h16v10l-6 6H4zM14 20v-6h6",
  pen: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  highlighter: "M9 11l6-6 4 4-6 6zM9 11l-4 4v3h3l5-3M4 21h8",
  eraser: "M15 4l5 5-9 9H6l-3-3zM9 20h11M8 11l5 5",
  comment: "M12 3.5c4.7 0 8.5 3.2 8.5 7.2s-3.8 7.1-8.5 7.1c-1 0-2-.1-2.9-.4L4.5 20l1.2-4A6.8 6.8 0 013.5 10.7c0-4 3.8-7.2 8.5-7.2zM8.5 10.8h.01M12 10.8h.01M15.5 10.8h.01",
  frame: "M7 3v18M17 3v18M3 7h18M3 17h18",
  mind: "M12 9.5a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM5 3.5a2 2 0 110 4 2 2 0 010-4zM19 3.5a2 2 0 110 4 2 2 0 010-4zM5 16.5a2 2 0 110 4 2 2 0 010-4zM19 16.5a2 2 0 110 4 2 2 0 010-4zM6.5 7l3.5 3.5M17.5 7L14 10.5M6.5 17l3.5-3.5M17.5 17L14 13.5",
  upload: "M12 15V4M7.5 8.5L12 4l4.5 4.5M4 14v5a1 1 0 001 1h14a1 1 0 001-1v-5",
  more: "M12 5v14M5 12h14",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3",
  redo: "M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3",
  help: "M12 3a9 9 0 100 18 9 9 0 100-18M9.5 9.5a2.5 2.5 0 015 .5c0 1.7-2.5 2-2.5 3.5M12 17h.01",
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  back: "M15 5l-7 7 7 7",
  "route-straight": "M4 19L20 5",
  "route-elbow": "M4 19h8V5h8",
  "route-curve": "M4 19c9 0 7-14 16-14",
  "arrows-none": "M3 12h18",
  "arrows-end": "M3 12h17M15 7l5 5-5 5",
  "arrows-both": "M4 12h16M9 7l-5 5 5 5M15 7l5 5-5 5",
  dash: "M3 12h4M10 12h4M17 12h4",
  /* shapes */
  "s-rect": "M4 6h16v12H4z",
  "s-round": "M7 6h10a3 3 0 013 3v6a3 3 0 01-3 3H7a3 3 0 01-3-3V9a3 3 0 013-3z",
  "s-ellipse": "M3 12a9 7 0 1018 0 9 7 0 10-18 0",
  "s-triangle": "M12 4l9 16H3z",
  "s-diamond": "M12 3l9 9-9 9-9-9z",
  "s-pentagon": "M12 3l9 6.5-3.4 11H6.4L3 9.5z",
  "s-hexagon": "M7 4h10l5 8-5 8H7l-5-8z",
  "s-star": "M12 3l2.6 6 6.4.5-4.9 4.2 1.5 6.3L12 16.6 6.4 20l1.5-6.3L3 9.5 9.4 9z",
  "s-parallelogram": "M7 5h14l-4 14H3z",
  "s-trapezoid": "M7 5h10l4 14H3z",
  "s-cylinder": "M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3zM5 6c0 1.7 3.1 3 7 3s7-1.3 7-3",
  "s-bubble": "M4 4h16v12H10l-4 4v-4H4z",
  "s-arrow": "M3 9h10V5l8 7-8 7v-4H3z",
  "s-cross": "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
