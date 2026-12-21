// Interface translation.
//
// The app is written in English. Instead of threading a translate call
// through every component, this module watches the page and swaps English
// interface text (text nodes plus title / aria-label / placeholder / alt)
// for the chosen language. Dictionaries map the English text to the
// translation; keys with {0}, {1}… are patterns for text with numbers or
// names in it.
//
// User content (board names, comments, people's names…) is marked
// translate="no" so it is never touched, and inputs and editors are skipped.
// Text drawn on the canvas uses t() directly.

export type Lang = "en" | "es" | "de" | "ja" | "zh-CN" | "zh-TW" | "id" | "ms" | "si";

export const LANGS: { code: Lang; name: string; en: string }[] = [
  { code: "en", name: "English", en: "English" },
  { code: "es", name: "Español", en: "Spanish" },
  { code: "de", name: "Deutsch", en: "German" },
  { code: "ja", name: "日本語", en: "Japanese" },
  { code: "zh-CN", name: "简体中文", en: "Chinese (Simplified)" },
  { code: "zh-TW", name: "繁體中文", en: "Chinese (Traditional)" },
  { code: "id", name: "Bahasa Indonesia", en: "Indonesian" },
  { code: "ms", name: "Bahasa Melayu", en: "Malay" },
  { code: "si", name: "සිංහල", en: "Sinhala" },
];

export const STORAGE_KEY = "tackboard.lang";

type Dict = Record<string, string>;

const loaders: Record<Exclude<Lang, "en">, () => Promise<{ default: Dict }>> = {
  es: () => import("./locales/es.json"),
  de: () => import("./locales/de.json"),
  ja: () => import("./locales/ja.json"),
  "zh-CN": () => import("./locales/zh-CN.json"),
  "zh-TW": () => import("./locales/zh-TW.json"),
  id: () => import("./locales/id.json"),
  ms: () => import("./locales/ms.json"),
  si: () => import("./locales/si.json"),
};

let lang: Lang = "en";
let dict: Dict | null = null;
let patterns: { re: RegExp; out: string; order: number[] }[] = [];
let missCache = new Map<string, string | null>();
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
const listeners = new Set<(l: Lang) => void>();

export function getLang(): Lang {
  return lang;
}

export function onLangChange(fn: (l: Lang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function isLang(v: unknown): v is Lang {
  return typeof v === "string" && LANGS.some((l) => l.code === v);
}

/** Saved choice, else the browser's language, else English. */
export function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {}
  const prefs = typeof navigator !== "undefined" ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const raw of prefs) {
    const p = (raw || "").toLowerCase();
    if (p.startsWith("en")) return "en";
    if (p.startsWith("zh")) return /tw|hk|mo|hant/.test(p) ? "zh-TW" : "zh-CN";
    if (p.startsWith("es")) return "es";
    if (p.startsWith("de")) return "de";
    if (p.startsWith("ja")) return "ja";
    if (p.startsWith("id") || p.startsWith("in")) return "id";
    if (p.startsWith("ms")) return "ms";
    if (p.startsWith("si")) return "si";
  }
  return "en";
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildPatterns(d: Dict) {
  const out: typeof patterns = [];
  for (const [k, v] of Object.entries(d)) {
    if (!/\{\d\}/.test(k)) continue;
    const order: number[] = [];
    const src = k
      .split(/(\{\d\})/)
      .map((part) => {
        const m = /^\{(\d)\}$/.exec(part);
        if (m) {
          order.push(Number(m[1]));
          return "(.*?)";
        }
        return escapeRe(part);
      })
      .join("");
    out.push({ re: new RegExp(`^${src}$`, "s"), out: v, order });
  }
  // Most specific (most literal text) first.
  out.sort((a, b) => b.re.source.replace(/\(\.\*\?\)/g, "").length - a.re.source.replace(/\(\.\*\?\)/g, "").length);
  return out;
}

function translateArg(a: string): string {
  if (!dict) return a;
  if (a === "s") return ""; // English plural suffix
  return dict[a] ?? a;
}

/** Translates one piece of English interface text, or returns null if unknown. */
function lookup(s: string): string | null {
  if (!dict) return null;
  const hit = dict[s];
  if (hit !== undefined) return hit;
  if (!/[A-Za-z]/.test(s)) return null;
  const cached = missCache.get(s);
  if (cached !== undefined) return cached;
  let res: string | null = null;
  for (const p of patterns) {
    const m = p.re.exec(s);
    if (!m) continue;
    const args: string[] = [];
    p.order.forEach((n, i) => (args[n] = m[i + 1]));
    res = p.out.replace(/\{(\d)\}/g, (_, n) => translateArg(args[Number(n)] ?? ""));
    break;
  }
  if (res == null) {
    // "Label (K)" / "Label (Ctrl+G)": translate the label, keep the shortcut.
    const k = /^(.+?) \(((?:Ctrl|Shift|Alt|Cmd|[A-Z0-9⇧⌘+\-−= ])+)\)$/.exec(s);
    const label = k && dict[k[1]];
    if (k && label) res = CJK.test(label) ? `${label}（${k[2]}）` : `${label} (${k[2]})`;
  }
  if (missCache.size > 5000) missCache = new Map();
  missCache.set(s, res);
  return res;
}

/** Translate text, keeping its surrounding whitespace. */
function translateKeepSpace(s: string): string | null {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  if (!m || !m[2]) return null;
  const tr = lookup(m[2]);
  return tr == null ? null : m[1] + tr + m[3];
}

/**
 * Translate an English string for code that draws text itself (the canvas),
 * with {0}, {1}… filled from args.
 */
export function t(s: string, ...args: (string | number)[]): string {
  let out = (dict && dict[s]) ?? s;
  if (args.length) out = out.replace(/\{(\d)\}/g, (_, n) => String(args[Number(n)] ?? ""));
  return out;
}

// ---------------------------------------------------------------------------
// DOM layer

const ATTRS = ["title", "aria-label", "placeholder", "alt"] as const;
const SKIP = 'script,style,code,pre,textarea,[translate="no"],[contenteditable=""],[contenteditable="true"],[data-no-i18n]';

/** English originals of text nodes we changed, and what we wrote. */
const origText = new WeakMap<Text, string>();
const wroteText = new WeakMap<Text, string>();
const origAttr = new WeakMap<Element, Map<string, string>>();
const wroteAttr = new WeakMap<Element, Map<string, string>>();
const touched = new Set<WeakRef<Node>>();

let observer: MutationObserver | null = null;
let busy = false;

function skipped(el: Element | null): boolean {
  return !el || !!el.closest(SKIP);
}

function doText(node: Text) {
  const cur = node.data;
  let en = cur;
  if (wroteText.get(node) === cur) en = origText.get(node) ?? cur;
  if (!cur.trim()) return;
  if (skipped(node.parentElement)) return;
  const tr = lang === "en" ? null : translateKeepSpace(en);
  if (tr == null) {
    if (en !== cur) node.data = en;
    origText.delete(node);
    wroteText.delete(node);
    return;
  }
  origText.set(node, en);
  wroteText.set(node, tr);
  if (cur !== tr) node.data = tr;
  touched.add(new WeakRef(node));
}

function doAttrs(el: Element) {
  if (skipped(el)) return;
  for (const a of ATTRS) {
    const cur = el.getAttribute(a);
    if (cur == null || !cur.trim()) continue;
    let en = cur;
    const wrote = wroteAttr.get(el);
    if (wrote?.get(a) === cur) en = origAttr.get(el)?.get(a) ?? cur;
    const tr = lang === "en" ? null : translateKeepSpace(en);
    if (tr == null) {
      if (en !== cur) el.setAttribute(a, en);
      origAttr.get(el)?.delete(a);
      wrote?.delete(a);
      continue;
    }
    if (!origAttr.has(el)) origAttr.set(el, new Map());
    if (!wroteAttr.has(el)) wroteAttr.set(el, new Map());
    origAttr.get(el)!.set(a, en);
    wroteAttr.get(el)!.set(a, tr);
    if (cur !== tr) el.setAttribute(a, tr);
    touched.add(new WeakRef(el));
  }
}

function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) {
    doText(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) {
    const el = root as Element;
    if (el.matches(SKIP)) return;
    doAttrs(el);
  }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === Node.ELEMENT_NODE && (n as Element).matches(SKIP)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n = w.nextNode();
  while (n) {
    if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
    else doAttrs(n as Element);
    n = w.nextNode();
  }
}

function run(fn: () => void) {
  busy = true;
  try {
    fn();
  } finally {
    // Drop the records our own writes produced.
    observer?.takeRecords();
    busy = false;
  }
}

function onMutations(records: MutationRecord[]) {
  if (busy) return;
  run(() => {
    for (const r of records) {
      if (r.type === "characterData") doText(r.target as Text);
      else if (r.type === "attributes") doAttrs(r.target as Element);
      else r.addedNodes.forEach((n) => walk(n));
    }
  });
}

function startObserver() {
  if (observer || typeof MutationObserver === "undefined") return;
  observer = new MutationObserver(onMutations);
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
}

/** Put every string we changed back to English. */
function restoreAll() {
  for (const ref of touched) {
    const n = ref.deref();
    if (!n) continue;
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n as Text;
      const en = origText.get(t);
      if (en != null && wroteText.get(t) === t.data) t.data = en;
      origText.delete(t);
      wroteText.delete(t);
    } else {
      const el = n as Element;
      const o = origAttr.get(el);
      const w = wroteAttr.get(el);
      o?.forEach((en, a) => {
        if (w?.get(a) === el.getAttribute(a)) el.setAttribute(a, en);
      });
      origAttr.delete(el);
      wroteAttr.delete(el);
    }
  }
  touched.clear();
}

function setDocLang(l: Lang) {
  document.documentElement.lang = l;
  try {
    document.cookie = `${STORAGE_KEY}=${l}; path=/; max-age=31536000; samesite=lax`;
  } catch {}
}

/** Switch language: loads its dictionary, saves the choice, retranslates the page. */
export async function setLang(l: Lang, save = true): Promise<void> {
  if (!isLang(l)) l = "en";
  const d = l === "en" ? null : (await loaders[l]()).default;
  run(() => restoreAll());
  lang = l;
  dict = d;
  patterns = d ? buildPatterns(d) : [];
  missCache = new Map();
  if (save) {
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {}
  }
  if (typeof document !== "undefined") {
    setDocLang(l);
    startObserver();
    if (l !== "en") run(() => walk(document.body));
    document.documentElement.classList.remove("i18n-wait");
  }
  listeners.forEach((fn) => fn(l));
}

let started = false;
/** Call once on the client after the page has rendered. */
export function initI18n(): Promise<void> {
  if (started) return Promise.resolve();
  started = true;
  return setLang(detectLang(), false).catch(() => {
    document.documentElement.classList.remove("i18n-wait");
  });
}

/**
 * Inline script for <head>: hides the page until the saved language is
 * applied, so people don't see a flash of English. Safety timeout 1.5 s.
 */
export const EARLY_SCRIPT = `(function(){try{var l=localStorage.getItem(${JSON.stringify(STORAGE_KEY)});if(!l){var n=(navigator.languages&&navigator.languages[0]||navigator.language||'').toLowerCase();if(/^(es|de|ja|zh|id|in|ms|si)/.test(n))l=n;}if(l&&!/^en/.test(l)){var d=document.documentElement;d.classList.add('i18n-wait');setTimeout(function(){d.classList.remove('i18n-wait')},1500);}}catch(e){}})();`;
