/**
 * Desktop backups, "export everything", restore, and sync with a Tackboard website.
 * Backups are zip files of boards, templates and pictures (not the settings file, which holds AI keys).
 */
import fss from "node:fs";
import fs from "node:fs/promises";
import type http from "node:http";
import path from "node:path";
import { unzipSync, Zip, ZipDeflate, ZipPassThrough } from "fflate";

export type Paths = { DATA: string; BOARDS: string; IMAGES: string; TEMPLATES: string; BACKUPS: string };
const VIDEO = /\.(webm|mp4)$/i;
const KEEP = 14;

type Entry = { name: string; file: string; packed: boolean };
async function entries(p: Paths, withVideos: boolean): Promise<Entry[]> {
  const out: Entry[] = [];
  const add = async (dir: string, prefix: string, packed: (f: string) => boolean, filter: (f: string) => boolean) => {
    for (const f of await fs.readdir(dir).catch(() => [] as string[])) if (filter(f)) out.push({ name: `${prefix}/${f}`, file: path.join(dir, f), packed: packed(f) });
  };
  await add(p.BOARDS, "boards", () => false, (f) => f.endsWith(".json"));
  await add(p.TEMPLATES, "templates", () => false, (f) => f.endsWith(".json"));
  // pictures and videos are already compressed: store them as they are
  await add(p.IMAGES, "images", () => true, (f) => !f.startsWith(".") && (withVideos || !VIDEO.test(f)));
  return out;
}

/** Writes a zip to any writable stream, one file at a time (big videos never sit in memory). */
async function writeZip(list: Entry[], write: (chunk: Uint8Array) => void, readme: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const zip = new Zip((err, chunk, final) => {
      if (err) return reject(err);
      write(chunk);
      if (final) resolve();
    });
    (async () => {
      const r = new ZipDeflate("READ ME.txt", { level: 6 });
      zip.add(r);
      r.push(new TextEncoder().encode(readme), true);
      for (const e of list) {
        const f = e.packed ? new ZipPassThrough(e.name) : new ZipDeflate(e.name, { level: 6 });
        zip.add(f);
        const stream = fss.createReadStream(e.file, { highWaterMark: 1 << 20 });
        let prev: Buffer | null = null;
        for await (const chunk of stream) {
          if (prev) f.push(new Uint8Array(prev));
          prev = chunk as Buffer;
        }
        f.push(prev ? new Uint8Array(prev) : new Uint8Array(0), true);
      }
      zip.end();
    })().catch(reject);
  });
}

const README = (what: string) => `Tackboard ${what}, made ${new Date().toLocaleString()}.\n\nTo restore: open Tackboard → Backups & sync → Restore from a file, and pick this zip.\nboards/ holds one .json file per board; images/ holds the pictures they use.\n`;

/** Makes today's backup if there isn't one yet (or always, when `force`). Keeps the newest 14. */
export async function backup(p: Paths, force = false) {
  await fs.mkdir(p.BACKUPS, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const name = `Tackboard backup ${day}${force ? ` ${new Date().toTimeString().slice(0, 8).replace(/:/g, "")}` : ""}.zip`;
  const target = path.join(p.BACKUPS, name);
  if (!force && (await fs.readdir(p.BACKUPS)).some((f) => f.startsWith(`Tackboard backup ${day}`))) return null;
  const list = await entries(p, false);
  if (!list.some((e) => e.name.startsWith("boards/"))) return null;
  const tmp = target + ".part";
  const out = fss.createWriteStream(tmp);
  await writeZip(list, (c) => out.write(Buffer.from(c)), README("backup (pictures included, recordings not)"));
  await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())));
  await fs.rename(tmp, target);
  const all = (await fs.readdir(p.BACKUPS)).filter((f) => f.endsWith(".zip")).sort();
  for (const f of all.slice(0, Math.max(0, all.length - KEEP))) await fs.rm(path.join(p.BACKUPS, f), { force: true });
  return name;
}

export async function listBackups(p: Paths) {
  const files = (await fs.readdir(p.BACKUPS).catch(() => [] as string[])).filter((f) => f.endsWith(".zip")).sort().reverse();
  return Promise.all(files.map(async (f) => ({ name: f, size: (await fs.stat(path.join(p.BACKUPS, f))).size })));
}

/** Streams everything (boards, templates, pictures and recordings) as one zip download. */
export async function exportAll(p: Paths, res: http.ServerResponse) {
  const list = await entries(p, true);
  res.writeHead(200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="Tackboard export ${new Date().toISOString().slice(0, 10)}.zip"`, "Cache-Control": "no-store" });
  await writeZip(list, (c) => res.write(Buffer.from(c)), README("export (everything)"));
  res.end();
}

/** Restores boards, templates and pictures from a backup or export. Existing boards are never overwritten. */
export async function restore(p: Paths, zip: Uint8Array, newId: () => string) {
  const files = unzipSync(zip, { filter: (f) => /^(boards|templates|images)\/[^/]+$/.test(f.name) && !f.name.includes("..") });
  let boards = 0,
    templates = 0,
    images = 0;
  for (const [name, bytes] of Object.entries(files)) {
    const base = path.basename(name);
    if (name.startsWith("images/")) {
      if (!/^[\w.-]+\.(png|jpe?g|gif|webp|svg|webm|mp4)$/i.test(base)) continue;
      const dest = path.join(p.IMAGES, base);
      if (!fss.existsSync(dest)) {
        await fs.writeFile(dest, bytes);
        images++;
      }
    } else if (name.startsWith("templates/") && base.endsWith(".json")) {
      const dest = path.join(p.TEMPLATES, base);
      if (!fss.existsSync(dest)) {
        await fs.writeFile(dest, bytes);
        templates++;
      }
    } else if (name.startsWith("boards/") && base.endsWith(".json")) {
      try {
        const b = JSON.parse(new TextDecoder().decode(bytes));
        if (!b || !Array.isArray(b.items)) continue;
        let id = String(b.id || "");
        if (!/^[A-Za-z0-9_-]{4,40}$/.test(id) || fss.existsSync(path.join(p.BOARDS, `${id}.json`))) {
          // keep both: the restored copy gets a new id
          if (fss.existsSync(path.join(p.BOARDS, `${id}.json`))) b.name = `${b.name} (restored)`;
          id = newId();
        }
        b.id = id;
        await fs.writeFile(path.join(p.BOARDS, `${id}.json`), JSON.stringify(b));
        boards++;
      } catch {}
    }
  }
  return { boards, templates, images };
}

/* ---------------- sync with a Tackboard website ---------------- */

export type SyncCfg = { url?: string; token?: string };
const clean = (u: string) => u.trim().replace(/\/+$/, "");

async function remote(cfg: SyncCfg, pathname: string, init: RequestInit = {}) {
  if (!cfg.url || !cfg.token) throw new Error("Set the website address and token first.");
  const res = await fetch(clean(cfg.url) + pathname, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(60_000) });
  if (res.status === 401) throw new Error("The website didn't accept the token. Make a new one in the website's Settings.");
  if (!res.ok) throw new Error((await res.text().catch(() => "")) || `The website answered ${res.status}.`);
  return res;
}
export async function remoteBoards(cfg: SyncCfg) {
  return (await remote(cfg, "/api/sync")).json();
}

type LocalBoard = { id: string; name: string; items: Record<string, unknown>[]; remote?: { id: string; url: string; at: string } };
/** Uploads one desktop board; pictures are uploaded once and remembered. */
export async function pushBoard(p: Paths, cfg: SyncCfg, b: LocalBoard) {
  const mapFile = path.join(p.DATA, "sync-images.json");
  let map: Record<string, string> = {};
  try {
    map = JSON.parse(await fs.readFile(mapFile, "utf8"));
  } catch {}
  let skipped = 0;
  const items = [];
  for (const it of b.items) {
    const src = typeof it.src === "string" ? it.src : "";
    const media = typeof it.media === "string" ? it.media : "";
    const n = { ...it };
    for (const [key, val] of [
      ["src", src],
      ["media", media],
    ] as const) {
      if (!val.startsWith("/images/")) continue;
      const file = path.basename(val);
      if (!map[file]) {
        const ext = file.split(".").pop()!.toLowerCase();
        const type = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" }[ext];
        if (!type) {
          skipped++;
          continue;
        }
        try {
          const res = await remote(cfg, "/api/sync/image", { method: "POST", headers: { "Content-Type": type }, body: await fs.readFile(path.join(p.IMAGES, file)) });
          map[file] = (await res.json()).url;
        } catch {
          skipped++;
          continue;
        }
      }
      n[key] = map[file];
    }
    items.push(n);
  }
  await fs.writeFile(mapFile, JSON.stringify(map));
  const res = await remote(cfg, "/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ syncId: b.id, name: b.name, items }) });
  const out = (await res.json()) as { id: string; url: string; created: boolean };
  return { ...out, skipped };
}
export async function pullBoard(cfg: SyncCfg, id: string) {
  return (await remote(cfg, `/api/sync/${encodeURIComponent(id)}`)).json() as Promise<{ id: string; name: string; items: unknown[] }>;
}
