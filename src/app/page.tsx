import { LanguagePicker } from "@/i18n/LanguagePicker";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, providerList } from "@/auth";
import { safePath, setupProblems } from "@/lib/setup";
import { signInWith } from "./actions";
import { Mark } from "./Mark";

export const dynamic = "force-dynamic";

const NOTES = [
  { t: "Map the onboarding flow", c: "#ffe066", x: 12, y: 14, r: -4 },
  { t: "Ship weekly demos", c: "#9fd3ff", x: 48, y: 8, r: 3 },
  { t: "Who owns pricing?", c: "#ff9ec4", x: 30, y: 44, r: -2 },
  { t: "Interview 5 users", c: "#a8e6a1", x: 64, y: 40, r: 5 },
  { t: "Retro every other Friday", c: "#c9b6ff", x: 16, y: 70, r: 2 },
  { t: "Q3 roadmap", c: "#ffb366", x: 56, y: 72, r: -5 },
];

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const problems = setupProblems();
  const callbackUrl = safePath(sp.callbackUrl);
  if (!problems.some((p) => p.startsWith("DATABASE_URL") || p.startsWith("AUTH_SECRET"))) {
    const u = await currentUser().catch(() => null);
    if (u) redirect(callbackUrl);
  }
  const providers = providerList();
  const oauth = providers.filter((p) => p.id !== "resend");
  const email = providers.some((p) => p.id === "resend");

  return (
    <main className="landing">
      <section className="landing-l">
        <div className="brand">
          <Mark /> Tackboard
          <LanguagePicker compact className="landing-lang" />
        </div>
        <h1>Think it through together, on one endless board.</h1>
        <p className="lead">Sticky notes, shapes, arrows and sketches on an infinite canvas. Invite your team, see their cursors live, and export to PNG, JPG or PDF.</p>

        {sp["check-email"] ? (
          <p className="note">Check your inbox: we sent you a sign-in link.</p>
        ) : (
          <div className="signin">
            {oauth.map((p) => (
              <form key={p.id} action={signInWith.bind(null, p.id, callbackUrl)}>
                <button className="btn">Continue with {p.name}</button>
              </form>
            ))}
            {email && (
              <>
                {oauth.length > 0 && <div className="or">or</div>}
                <form action={signInWith.bind(null, "resend", callbackUrl)}>
                  <input className="field grow" name="email" type="email" required placeholder="you@company.com" aria-label="Email" />
                  <button className="btn pri">Email me a link</button>
                </form>
              </>
            )}
            {sp.error && (
              <p className="err">
                {sp.error === "domain"
                  ? "Only accounts from your organisation can sign in here. Use your work email."
                  : sp.error === "disabled"
                    ? "This account has been turned off by an administrator."
                    : `Sign-in didn't work (${sp.error}). Try again.`}
              </p>
            )}
          </div>
        )}
        <Link href="/demo" className="muted">
          Try a demo board without signing in →
        </Link>

        {problems.length > 0 && (
          <div className="note">
            <b>Setup needed.</b> Add these environment variables in Vercel (or .env.local), then redeploy:
            <ul>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <section className="landing-r" aria-hidden>
        <div className="notes">
          {NOTES.map((n) => (
            <div key={n.t} style={{ background: n.c, left: `${n.x}%`, top: `${n.y}%`, transform: `rotate(${n.r}deg)` }}>
              {n.t}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
