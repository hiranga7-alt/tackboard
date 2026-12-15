/** Lists missing environment variables so a fresh deploy explains itself instead of crashing. */
export function setupProblems() {
  const p: string[] = [];
  if (!process.env.DATABASE_URL) p.push("DATABASE_URL (Neon Postgres connection string)");
  if (!process.env.AUTH_SECRET) p.push("AUTH_SECRET (run `npx auth secret`)");
  if (!process.env.AUTH_GITHUB_ID && !process.env.AUTH_GOOGLE_ID && !process.env.AUTH_RESEND_KEY)
    p.push("at least one sign-in method: AUTH_GITHUB_ID/SECRET, AUTH_GOOGLE_ID/SECRET or AUTH_RESEND_KEY");
  if (!process.env.LIVEBLOCKS_SECRET_KEY) p.push("LIVEBLOCKS_SECRET_KEY (live co-editing)");
  return p;
}

/** Only allow same-site relative paths as post-sign-in destinations. */
export function safePath(p: string | undefined | null, fallback = "/boards") {
  return p && p.startsWith("/") && !p.startsWith("//") ? p : fallback;
}
