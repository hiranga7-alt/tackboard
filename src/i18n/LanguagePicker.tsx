"use client";
import { useEffect, useState } from "react";
import { LANGS, getLang, onLangChange, setLang, type Lang } from "./i18n";

/** Language menu. `compact` shows only the globe and the language's own name. */
export function LanguagePicker({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  const [lang, setL] = useState<Lang>("en");
  useEffect(() => {
    setL(getLang());
    return onLangChange(setL);
  }, []);
  return (
    <label className={`lang-pick${compact ? " compact" : ""} ${className}`} title="Language">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
      {!compact && <span className="lang-label">Language</span>}
      <select aria-label="Language" value={lang} onChange={(e) => void setLang(e.target.value as Lang)} translate="no">
        {LANGS.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}
