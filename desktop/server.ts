/**
 * Tackboard Desktop: a small local server that serves the board app and stores
 * boards as JSON files on this computer. Compiled into a single executable with Bun.
 * It only listens on 127.0.0.1, so nothing is reachable from the network.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fss from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { importMiroBoard, MiroError } from "../src/lib/miro";
import { AiError, DEFAULT_MODELS, runAgent, type Provider } from "../src/lib/ai";
import { ASSETS } from "./assets.gen";
import { backup, exportAll, listBackups, pullBoard, pushBoard, remoteBoards, restore, type Paths } from "./backup";

const VERSION = "1.0.0";
const BASE_PORT = Number(process.env.TACKBOARD_PORT) || 7420;
const NO_OPEN = process.argv.includes("--no-open");

function defaultDataDir() {
  const home = os.homedir();
  if (process.platform === "win32") return path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "Tackboard");
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", "Tackboard");
  return path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "tackboard");
}
const DATA = process.env.TACKBOARD_DATA || defaultDataDir();
const BOARDS = path.join(DATA, "boards");
const IMAGES = path.join(DATA, "images");
const TRASH = path.join(DATA, "trash");
const VERSIONS = path.join(DATA, "versions");
const TEMPLATES = path.join(DATA, "templates");
const BACKUPS = path.join(DATA, "backups");
for (const d of [BOARDS, IMAGES, TRASH, VERSIONS, TEMPLATES, BACKUPS]) fss.mkdirSync(d, { recursive: true });
const PATHS: Paths = { DATA, BOARDS, IMAGES, TEMPLATES, BACKUPS };

function log(...a: unknown[]) {
  const line = `[${new Date().toISOString()}] ${a.map(String).join(" ")}`;
  console.log(line);
  try {
    fss.appendFileSync(path.join(DATA, "tackboard.log"), line + "\n");
  } catch {}
}

/* ---------------- storage ---------------- */

type Board = { id: string; name: string; createdAt: string; updatedAt: string; items: unknown[]; meta?: Record<string, unknown>; starred?: boolean; space?: string };
const ID = /^[A-Za-z0-9_-]{4,40}$/;
const newId = (n = 12) => randomBytes(n).toString("base64url").slice(0, n);
const boardFile = (id: string) => path.join(BOARDS, `${id}.json`);

async function readBoard(id: string): Promise<Board | null> {
  if (!ID.test(id)) return null;
  try {
    return JSON.parse(await fs.readFile(boardFile(id), "utf8"));
  } catch {
    return null;
  }
}
/** Write to a temp file then rename, so a crash never leaves a half-written board. */
async function writeBoard(b: Board) {
  const tmp = boardFile(b.id) + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(b));
  await fs.rename(tmp, boardFile(b.id));
}
async function listBoards() {
  const out = [];
  for (const f of await fs.readdir(BOARDS)) {
    if (!f.endsWith(".json")) continue;
    const b = await readBoard(f.slice(0, -5));
    if (!b) continue;
    const items = Array.isArray(b.items) ? (b.items as { type?: string; color?: string }[]) : [];
    out.push({ id: b.id, name: b.name, updatedAt: b.updatedAt, count: items.length, colors: items.filter((i) => i.type === "sticky").slice(0, 12).map((i) => i.color), starred: !!b.starred, space: b.space ?? "", status: (b.meta as { status?: string } | undefined)?.status ?? "" });
  }
  return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

const IMG_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg", "video/webm": "webm", "video/mp4": "mp4" };
const EXT_TYPE: Record<string, string> = Object.fromEntries(Object.entries(IMG_EXT).map(([t, e]) => [e, t]));
async function saveImage(buf: ArrayBuffer | Buffer, type: string) {
  const ext = IMG_EXT[type];
  if (!ext) return null;
  const name = `${newId(16)}.${ext}`;
  await fs.writeFile(path.join(IMAGES, name), Buffer.from(buf as ArrayBuffer));
  return `/images/${name}`;
}

/* ---------------- AI settings (stored only on this computer) ---------------- */

type Config = { claudeKey?: string; openaiKey?: string; claudeModel?: string; openaiModel?: string; syncUrl?: string; syncToken?: string };
const CONFIG = path.join(DATA, "config.json");
async function readConfig(): Promise<Config> {
  try {
    return JSON.parse(await fs.readFile(CONFIG, "utf8"));
  } catch {
    return {};
  }
}
async function writeConfig(c: Config) {
  await fs.writeFile(CONFIG, JSON.stringify(c, null, 2), { mode: 0o600 });
}
const keyFor = (c: Config, p: Provider) => (p === "claude" ? c.claudeKey : c.openaiKey);

/* ---------------- version history ---------------- */

const VERSION_EVERY = 10 * 60_000;
const vdir = (id: string) => path.join(VERSIONS, id);
async function listVersions(id: string) {
  const dir = vdir(id);
  const files = (await fs.readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".json")).sort().reverse();
  const out = [];
  for (const f of files) {
    try {
      const v = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
      out.push({ id: f.slice(0, -5), at: v.at, count: v.count, name: v.name || undefined });
    } catch {}
  }
  return out;
}
async function saveVersion(b: Board, name?: string) {
  const dir = vdir(b.id);
  await fs.mkdir(dir, { recursive: true });
  const at = Date.now();
  await fs.writeFile(path.join(dir, `${at}.json`), JSON.stringify({ at, name: name ?? "", count: b.items.length, items: b.items }));
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  // keep the 100 newest automatic versions; named ones are kept
  let extra = files.length - 100;
  for (const f of files) {
    if (extra <= 0) break;
    try {
      const v = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
      if (!v.name) {
        await fs.rm(path.join(dir, f));
        extra--;
      }
    } catch {}
  }
}
async function maybeAutoVersion(b: Board) {
  const files = (await fs.readdir(vdir(b.id)).catch(() => [] as string[])).filter((f) => f.endsWith(".json")).sort();
  const last = files.length ? +files[files.length - 1].slice(0, -5) : 0;
  if (Date.now() - last > VERSION_EVERY && b.items.length) await saveVersion(b);
}

/* ---------------- http helpers ---------------- */

function send(res: http.ServerResponse, status: number, body: string | Buffer | object, type?: string) {
  const isObj = typeof body === "object" && !Buffer.isBuffer(body);
  res.writeHead(status, {
    "Content-Type": type || (isObj ? "application/json" : "text/plain; charset=utf-8"),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req: http.IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
const readJson = async (req: http.IncomingMessage, max = 50_000_000) => JSON.parse((await readBody(req, max)).toString("utf8") || "{}");

function openInOS(target: string) {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", target]] : process.platform === "darwin" ? ["open", [target]] : ["xdg-open", [target]];
  try {
    spawn(cmd, args as string[], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch (e) {
    log("Couldn't open", target, e);
  }
}

/* ---------------- server ---------------- */

let port = BASE_PORT;

async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  // Only answer requests addressed to this computer (blocks DNS-rebinding from websites).
  const host = (req.headers.host || "").toLowerCase();
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, "Forbidden");
  const origin = req.headers.origin;
  if (req.method !== "GET" && origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) return send(res, 403, "Forbidden");

  const url = new URL(req.url || "/", `http://${host}`);
  const p = url.pathname;
  const m = p.match(/^\/api\/boards\/([^/]+)$/);
  const mv = p.match(/^\/api\/boards\/([^/]+)\/versions(?:\/(\d+))?$/);

  try {
    if (p === "/api/ping") return send(res, 200, { app: "tackboard", version: VERSION, data: DATA });

    if (p === "/api/boards" && req.method === "GET") return send(res, 200, await listBoards());
    if (p === "/api/boards" && req.method === "POST") {
      const body = await readJson(req);
      const now = new Date().toISOString();
      const b: Board = { id: newId(), name: String(body.name || "Untitled board").slice(0, 120), createdAt: now, updatedAt: now, items: Array.isArray(body.items) ? body.items : [] };
      if (body.meta && typeof body.meta === "object") b.meta = body.meta;
      if (typeof body.space === "string" && body.space.trim()) b.space = body.space.trim().slice(0, 60);
      await writeBoard(b);
      return send(res, 201, { id: b.id });
    }
    if (mv) {
      const b = await readBoard(mv[1]);
      if (!b) return send(res, 404, "Board not found");
      if (req.method === "GET" && !mv[2]) return send(res, 200, await listVersions(b.id));
      if (req.method === "GET" && mv[2]) {
        try {
          const v = JSON.parse(await fs.readFile(path.join(vdir(b.id), `${mv[2]}.json`), "utf8"));
          return send(res, 200, { items: v.items });
        } catch {
          return send(res, 404, "Version not found");
        }
      }
      if (req.method === "POST") {
        const body = await readJson(req, 10_000);
        await saveVersion(b, String(body.name || "Saved version").slice(0, 120));
        return send(res, 201, { ok: true });
      }
    }
    if (m) {
      const b = await readBoard(m[1]);
      if (!b) return send(res, 404, "Board not found");
      if (req.method === "GET") return send(res, 200, b);
      if (req.method === "PUT") {
        const body = await readJson(req);
        if (typeof body.name === "string") b.name = body.name.trim().slice(0, 120) || "Untitled board";
        if (Array.isArray(body.items)) b.items = body.items;
        if (body.meta && typeof body.meta === "object" && !Array.isArray(body.meta)) b.meta = body.meta;
        if (typeof body.starred === "boolean") b.starred = body.starred;
        if (typeof body.space === "string") b.space = body.space.trim().slice(0, 60) || undefined;
        if (Array.isArray(body.items)) await maybeAutoVersion(b).catch(() => {});
        if (body.items || body.name || body.meta) b.updatedAt = new Date().toISOString();
        await writeBoard(b);
        return send(res, 200, { ok: true, updatedAt: b.updatedAt });
      }
      if (req.method === "DELETE") {
        await fs.rename(boardFile(b.id), path.join(TRASH, `${b.id}-${Date.now()}.json`));
        return send(res, 200, { ok: true });
      }
    }

    // the person's own templates ("My templates")
    if (p === "/api/templates" && req.method === "GET") {
      const out = [];
      for (const f of await fs.readdir(TEMPLATES)) {
        if (!f.endsWith(".json")) continue;
        try {
          out.push(JSON.parse(await fs.readFile(path.join(TEMPLATES, f), "utf8")));
        } catch {}
      }
      return send(res, 200, out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
    }
    if (p === "/api/templates" && req.method === "POST") {
      const body = await readJson(req);
      if (!Array.isArray(body.items) || !body.items.length) return send(res, 400, "There's nothing to save.");
      const t = { id: newId(), name: String(body.name || "My template").slice(0, 80), items: body.items, createdAt: new Date().toISOString() };
      await fs.writeFile(path.join(TEMPLATES, `${t.id}.json`), JSON.stringify(t));
      return send(res, 201, { id: t.id });
    }
    const mt = p.match(/^\/api\/templates\/([A-Za-z0-9_-]+)$/);
    if (mt && req.method === "DELETE") {
      await fs.rm(path.join(TEMPLATES, `${mt[1]}.json`), { force: true });
      return send(res, 200, { ok: true });
    }

    /* ---- backups, export everything, restore ---- */
    if (p === "/api/backups" && req.method === "GET") return send(res, 200, { dir: BACKUPS, list: await listBackups(PATHS) });
    if (p === "/api/backups" && req.method === "POST") {
      const name = await backup(PATHS, true);
      log("Backup made:", name);
      return send(res, 200, { name });
    }
    if (p === "/api/open-backups" && req.method === "POST") {
      openInOS(BACKUPS);
      return send(res, 200, { ok: true });
    }
    if (p === "/api/export-all" && req.method === "GET") return exportAll(PATHS, res);
    if (p === "/api/restore" && req.method === "POST") {
      const buf = await readBody(req, 2_000_000_000);
      const r = await restore(PATHS, new Uint8Array(buf), () => newId());
      log("Restored", JSON.stringify(r));
      return send(res, 200, r);
    }

    /* ---- sync with a Tackboard website ---- */
    if (p === "/api/sync/settings" && req.method === "GET") {
      const c = await readConfig();
      return send(res, 200, { url: c.syncUrl ?? "", hasToken: !!c.syncToken });
    }
    if (p === "/api/sync/settings" && req.method === "POST") {
      const body = await readJson(req);
      const c = await readConfig();
      if (typeof body.url === "string") {
        const u = body.url.trim().replace(/\/+$/, "");
        if (u && !/^https:\/\/[^\s/]+/.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) return send(res, 400, "Use the website's https:// address.");
        c.syncUrl = u || undefined;
      }
      if (typeof body.token === "string") c.syncToken = body.token.trim() || undefined;
      await writeConfig(c);
      return send(res, 200, { url: c.syncUrl ?? "", hasToken: !!c.syncToken });
    }
    if (p === "/api/sync/remote" && req.method === "GET") {
      const c = await readConfig();
      return send(res, 200, await remoteBoards({ url: c.syncUrl, token: c.syncToken }));
    }
    if (p === "/api/sync/push" && req.method === "POST") {
      const body = await readJson(req);
      const c = await readConfig();
      const cfg = { url: c.syncUrl, token: c.syncToken };
      const ids: string[] = Array.isArray(body.ids) && body.ids.length ? body.ids : (await listBoards()).map((b) => b.id);
      const done = [];
      for (const id of ids) {
        const b = await readBoard(String(id));
        if (!b) continue;
        const r = await pushBoard(PATHS, cfg, b as never);
        (b as Board & { remote?: object }).remote = { id: r.id, url: r.url, at: new Date().toISOString() };
        await writeBoard(b);
        done.push({ id: b.id, name: b.name, url: r.url, skipped: r.skipped });
      }
      log("Uploaded", done.length, "board(s) to", c.syncUrl);
      return send(res, 200, done);
    }
    if (p === "/api/sync/pull" && req.method === "POST") {
      const body = await readJson(req);
      const c = await readConfig();
      const r = await pullBoard({ url: c.syncUrl, token: c.syncToken }, String(body.id ?? ""));
      // a board downloaded before is updated; otherwise a new one is made
      let local: Board | null = null;
      for (const s2 of await listBoards()) {
        const b = await readBoard(s2.id);
        if ((b as Board & { remote?: { id: string } })?.remote?.id === r.id) local = b;
      }
      const now = new Date().toISOString();
      const b: Board = local ? { ...local, name: r.name, items: r.items, updatedAt: now } : { id: newId(), name: r.name, items: r.items, createdAt: now, updatedAt: now, space: "From web" };
      (b as Board & { remote?: object }).remote = { id: r.id, url: `${(c.syncUrl ?? "").replace(/\/+$/, "")}/b/${r.id}`, at: now };
      if (local) await saveVersion(local, "Before download from web");
      await writeBoard(b);
      return send(res, 200, { id: b.id, updated: !!local });
    }

    if (p === "/api/upload" && req.method === "POST") {
      const type = (req.headers["content-type"] || "").split(";")[0];
      if (!IMG_EXT[type]) return send(res, 415, "Only images (PNG, JPG, WebP, GIF, SVG) or videos (WebM, MP4)");
      const src = await saveImage(await readBody(req, type.startsWith("video/") ? 2_000_000_000 : 25_000_000), type);
      return send(res, 200, { url: src });
    }
    if (p.startsWith("/images/") && req.method === "GET") {
      const name = path.basename(p);
      const type = EXT_TYPE[name.split(".").pop() || ""];
      if (!type) return send(res, 404, "Not found");
      try {
        const file = path.join(IMAGES, name);
        const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
        if (range && type.startsWith("video/")) {
          // let the video player seek
          const size = (await fs.stat(file)).size;
          const start = range[1] ? +range[1] : 0,
            end = Math.min(size - 1, range[2] ? +range[2] : start + 4_000_000);
          res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
          return void fss.createReadStream(file, { start, end }).pipe(res);
        }
        const buf = await fs.readFile(file);
        res.writeHead(200, {
          "Accept-Ranges": "bytes", "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" });
        return res.end(buf);
      } catch {
        return send(res, 404, "Not found");
      }
    }

    if (p === "/api/import/miro" && req.method === "POST") {
      const { board, token, raw } = await readJson(req, 100_000);
      if (!board || !token) return send(res, 400, "Board link and access token are required");
      try {
        return send(res, 200, await importMiroBoard(board, token, (buf, type) => saveImage(buf, type), { raw: !!raw }));
      } catch (e) {
        if (e instanceof MiroError) return send(res, e.status, e.message);
        return send(res, 502, "Couldn't reach Miro. Check your internet connection.");
      }
    }

    if (p === "/api/ai" && req.method === "GET") {
      const c = await readConfig();
      const providers = (["claude", "openai"] as Provider[]).filter((x) => keyFor(c, x));
      return send(res, 200, { providers, canConfigure: true, configured: { claude: !!c.claudeKey, openai: !!c.openaiKey }, models: { claude: c.claudeModel || "", openai: c.openaiModel || "" } });
    }
    if (p === "/api/ai/settings" && req.method === "PUT") {
      const body = (await readJson(req, 20_000)) as Config;
      const c = await readConfig();
      const apply = (k: "claudeKey" | "openaiKey") => {
        const v = typeof body[k] === "string" ? body[k]!.trim() : "";
        if (v.toLowerCase() === "remove") delete c[k];
        else if (v) c[k] = v;
      };
      apply("claudeKey");
      apply("openaiKey");
      for (const m of ["claudeModel", "openaiModel"] as const) if (typeof body[m] === "string") body[m]!.trim() ? (c[m] = body[m]!.trim()) : delete c[m];
      await writeConfig(c);
      log("AI settings updated");
      return send(res, 200, { ok: true });
    }
    if (p === "/api/ai" && req.method === "POST") {
      const body = await readJson(req, 2_000_000);
      const c = await readConfig();
      const provider: Provider | undefined = keyFor(c, body.provider) ? body.provider : (["claude", "openai"] as Provider[]).find((x) => keyFor(c, x));
      if (!provider) return send(res, 400, "Add an API key in the assistant's settings first.");
      try {
        const plan = await runAgent(
          { provider, key: keyFor(c, provider)!, model: (provider === "claude" ? c.claudeModel : c.openaiModel) || DEFAULT_MODELS[provider] },
          { prompt: String(body.prompt || ""), history: body.history, board: body.board },
        );
        return send(res, 200, plan as object);
      } catch (e) {
        if (e instanceof AiError) return send(res, e.status, e.message);
        return send(res, 502, "The AI request failed. Check your internet connection.");
      }
    }

    if (p === "/api/open-data" && req.method === "POST") {
      openInOS(DATA);
      return send(res, 200, { ok: true });
    }
    if (p === "/api/quit" && req.method === "POST") {
      send(res, 200, { ok: true });
      log("Quit requested from the app");
      setTimeout(() => process.exit(0), 300);
      return;
    }

    // static app
    const asset = ASSETS[p === "/" ? "/index.html" : p];
    if (asset && req.method === "GET") {
      res.writeHead(200, { "Content-Type": asset.type, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
      return res.end(asset.base64 ? Buffer.from(asset.body, "base64") : asset.body);
    }
    return send(res, 404, "Not found");
  } catch (e) {
    log("Error", req.method, p, e);
    // sync and backup errors are written for people; pass them on
    const msg = (e as Error).message || "";
    if (p.startsWith("/api/sync/") || p === "/api/restore" || p === "/api/backups") return send(res, msg === "too large" ? 413 : 502, msg === "too large" ? "That file is too large." : /fetch failed|ECONNREFUSED|ENOTFOUND|timeout/i.test(msg) ? "Couldn't reach the website. Check the address and your internet connection." : msg);
    return send(res, msg === "too large" ? 413 : 500, "Something went wrong");
  }
}

async function alreadyRunning(p: number) {
  try {
    const r = await fetch(`http://127.0.0.1:${p}/api/ping`, { signal: AbortSignal.timeout(800) });
    return r.ok && (await r.json()).app === "tackboard";
  } catch {
    return false;
  }
}

function listen(server: http.Server, p: number) {
  return new Promise<boolean>((resolve) => {
    server.once("error", () => resolve(false));
    server.listen(p, "127.0.0.1", () => resolve(true));
  });
}

async function main() {
  // A second launch just opens the browser on the running copy.
  if (await alreadyRunning(BASE_PORT)) {
    log("Tackboard is already running; opening it.");
    if (!NO_OPEN) openInOS(`http://127.0.0.1:${BASE_PORT}/`);
    setTimeout(() => process.exit(0), 500);
    return;
  }
  const server = http.createServer((req, res) => void handle(req, res));
  for (port = BASE_PORT; port < BASE_PORT + 30; port++) if (await listen(server, port)) break;
  // a backup a day (kept for 14 days), checked shortly after start and every few hours
  const daily = () => backup(PATHS).then((n) => n && log("Daily backup:", n), (e) => log("Backup failed:", e));
  setTimeout(daily, 20_000);
  setInterval(daily, 4 * 3600_000).unref?.();
  const url = `http://127.0.0.1:${port}/`;
  log(`Tackboard ${VERSION} running at ${url}`);
  log(`Boards are saved in ${DATA}`);
  console.log("\nKeep this window open while you use Tackboard. Close it (or use Quit in the app) to stop.\n");
  if (!NO_OPEN) openInOS(url);
}

main();
