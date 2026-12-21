import NextAuth, { type DefaultSession } from "next-auth";
import type { Provider } from "next-auth/providers";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import Resend from "next-auth/providers/resend";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts, sessions, users, verificationTokens } from "@/lib/schema";

declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
  }
}

function providers(): Provider[] {
  const list: Provider[] = [];
  // Linking by email lets an invite sent to an address work whichever provider the person signs in with.
  if (process.env.AUTH_GITHUB_ID) list.push(GitHub({ allowDangerousEmailAccountLinking: true }));
  if (process.env.AUTH_GOOGLE_ID) list.push(Google({ allowDangerousEmailAccountLinking: true, ...(process.env.AUTH_GOOGLE_HD ? { authorization: { params: { hd: process.env.AUTH_GOOGLE_HD } } } : {}) }));
  // Microsoft 365 / Entra ID single sign-on for a company's accounts
  if (process.env.AUTH_MICROSOFT_ENTRA_ID_ID) list.push(MicrosoftEntraID({ allowDangerousEmailAccountLinking: true, issuer: process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER }));
  if (process.env.AUTH_RESEND_KEY) list.push(Resend({ from: process.env.EMAIL_FROM || "Tackboard <onboarding@resend.dev>" }));
  return list;
}

/** Buttons for the sign-in page. */
export function providerList() {
  const out: { id: string; name: string }[] = [];
  if (process.env.AUTH_GITHUB_ID) out.push({ id: "github", name: "GitHub" });
  if (process.env.AUTH_GOOGLE_ID) out.push({ id: "google", name: process.env.AUTH_GOOGLE_HD ? "Google Workspace" : "Google" });
  if (process.env.AUTH_MICROSOFT_ENTRA_ID_ID) out.push({ id: "microsoft-entra-id", name: "Microsoft" });
  if (process.env.AUTH_RESEND_KEY) out.push({ id: "resend", name: "Email" });
  return out;
}

export const { handlers, auth, signIn, signOut } = NextAuth(() => ({
  adapter: DrizzleAdapter(db(), {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }),
  providers: providers(),
  session: { strategy: "jwt" },
  pages: { signIn: "/", verifyRequest: "/?check-email=1" },
  trustHost: true,
  callbacks: {
    /** Company-only sign-in (ALLOWED_EMAIL_DOMAINS) and accounts an admin has disabled. */
    async signIn({ user }) {
      if (!emailAllowed(user.email)) return "/?error=domain";
      if (user.email) {
        const [u] = await db().select({ disabled: users.disabled }).from(users).where(eq(users.email, user.email.toLowerCase())).limit(1);
        if (u?.disabled) return "/?error=disabled";
      }
      return true;
    },
    async jwt({ token }) {
      // re-check now and then whether an admin has disabled this account
      const now = Date.now();
      if (token.sub && (!token.chk || now - (token.chk as number) > 5 * 60_000)) {
        const [u] = await db().select({ disabled: users.disabled }).from(users).where(eq(users.id, token.sub)).limit(1).catch(() => [] as { disabled: boolean | null }[]);
        token.off = !!u?.disabled;
        token.chk = now;
      }
      return token;
    },
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      if (token.off) (session.user as { off?: boolean }).off = true;
      return session;
    },
  },
}));

/** The signed-in user, or null. */
export async function currentUser() {
  const s = await auth();
  if (!s?.user?.id || (s.user as { off?: boolean }).off || !emailAllowed(s.user.email)) return null;
  return { id: s.user.id, email: s.user.email?.toLowerCase() ?? null, name: s.user.name ?? s.user.email ?? "Someone", image: s.user.image ?? null };
}
export type CurrentUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

/** ALLOWED_EMAIL_DOMAINS (comma-separated, e.g. "acme.com, acme.co.uk") limits who can sign in. */
export function emailAllowed(email: string | null | undefined) {
  const list = (process.env.ALLOWED_EMAIL_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  if (!list.length) return true;
  const domain = email?.toLowerCase().split("@")[1];
  return !!domain && list.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** ADMIN_EMAILS (comma-separated) can open /admin. */
export function isAdmin(email: string | null | undefined) {
  const list = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return !!email && list.includes(email.toLowerCase());
}
