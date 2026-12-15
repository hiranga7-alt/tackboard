import NextAuth, { type DefaultSession } from "next-auth";
import type { Provider } from "next-auth/providers";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import Resend from "next-auth/providers/resend";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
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
  if (process.env.AUTH_GOOGLE_ID) list.push(Google({ allowDangerousEmailAccountLinking: true }));
  if (process.env.AUTH_RESEND_KEY) list.push(Resend({ from: process.env.EMAIL_FROM || "Tackboard <onboarding@resend.dev>" }));
  return list;
}

/** Buttons for the sign-in page. */
export function providerList() {
  const out: { id: string; name: string }[] = [];
  if (process.env.AUTH_GITHUB_ID) out.push({ id: "github", name: "GitHub" });
  if (process.env.AUTH_GOOGLE_ID) out.push({ id: "google", name: "Google" });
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
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      return session;
    },
  },
}));

/** The signed-in user, or null. */
export async function currentUser() {
  const s = await auth();
  if (!s?.user?.id) return null;
  return { id: s.user.id, email: s.user.email?.toLowerCase() ?? null, name: s.user.name ?? s.user.email ?? "Someone", image: s.user.image ?? null };
}
export type CurrentUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
