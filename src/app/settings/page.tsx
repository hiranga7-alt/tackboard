import { LanguagePicker } from "@/i18n/LanguagePicker";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, isAdmin } from "@/auth";
import { Tokens } from "./Tokens";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await currentUser();
  if (!user) redirect("/?callbackUrl=/settings");
  return (
    <main className="settings">
      <p>
        <Link href="/boards">← Boards</Link>
        {isAdmin(user.email) && (
          <>
            {" · "}
            <Link href="/admin">Admin</Link>
          </>
        )}
      </p>
      <h1>Settings</h1>
      <p className="muted">
        Signed in as <span translate="no">{user.name} ({user.email})</span>
      </p>
      <h2>Language</h2>
      <LanguagePicker />
      <h2>Desktop app sync</h2>
      <p className="muted">
        The Tackboard desktop app can upload its boards here and download boards from here. In the desktop app, open <b>Sync with web</b>, paste this site&rsquo;s address and a token from below.
      </p>
      <Tokens />
    </main>
  );
}
