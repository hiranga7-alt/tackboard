const CURSOR_COLORS = ["#e5484d", "#2f5bff", "#12a594", "#f76b15", "#8e4ec6", "#d6409f", "#0090ff", "#46a758"];

/** A stable cursor colour per user. */
export function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return CURSOR_COLORS[Math.abs(h) % CURSOR_COLORS.length];
}
