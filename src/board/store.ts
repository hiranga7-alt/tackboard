import type { JsonObject, LiveMap, LiveObject, Room } from "@liveblocks/client";
import type { BoardMeta, Item } from "./types";

/** Where board items live. The engine only talks to this interface. */
export interface Store {
  list(): Item[]; // sorted by z, bottom → top
  get(id: string): Item | undefined;
  set(items: Item[]): void;
  remove(ids: string[]): void;
  /** Group the following changes into one undo step. */
  pause(): void;
  resume(): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  subscribe(cb: () => void): () => void;
  /** Board-wide settings (background, grid). */
  getMeta(): BoardMeta;
  setMeta(patch: Partial<BoardMeta>): void;
}

const byZ = (a: Item, b: Item) => a.z - b.z || (a.id < b.id ? -1 : 1);

/** In-memory store with its own history: used for the no-login demo board. */
export class MemoryStore implements Store {
  private map = new Map<string, Item>();
  private sorted: Item[] | null = null;
  private undos: string[] = [];
  private redos: string[] = [];
  private paused = false;
  private subs = new Set<() => void>();

  private meta: BoardMeta = {};
  constructor(items: Item[] = [], meta: BoardMeta = {}) {
    for (const it of items) this.map.set(it.id, it);
    this.meta = { ...meta };
  }
  getMeta() {
    return this.meta;
  }
  setMeta(patch: Partial<BoardMeta>) {
    this.meta = { ...this.meta, ...patch };
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (this.meta as Record<string, unknown>)[k];
    for (const s of this.subs) s();
  }
  private emit() {
    this.sorted = null;
    for (const s of this.subs) s();
  }
  private checkpoint() {
    if (this.paused) return;
    this.undos.push(JSON.stringify([...this.map.values()]));
    if (this.undos.length > 200) this.undos.shift();
    this.redos = [];
  }
  private restore(json: string) {
    this.map = new Map((JSON.parse(json) as Item[]).map((i) => [i.id, i]));
    this.emit();
  }
  list() {
    return (this.sorted ??= [...this.map.values()].sort(byZ));
  }
  get(id: string) {
    return this.map.get(id);
  }
  set(items: Item[]) {
    if (!items.length) return;
    this.checkpoint();
    for (const it of items) this.map.set(it.id, it);
    this.emit();
  }
  remove(ids: string[]) {
    if (!ids.length) return;
    this.checkpoint();
    for (const id of ids) this.map.delete(id);
    this.emit();
  }
  pause() {
    if (this.paused) return;
    this.checkpoint();
    this.paused = true;
  }
  resume() {
    this.paused = false;
  }
  undo() {
    const s = this.undos.pop();
    if (!s) return;
    this.redos.push(JSON.stringify([...this.map.values()]));
    this.restore(s);
  }
  redo() {
    const s = this.redos.pop();
    if (!s) return;
    this.undos.push(JSON.stringify([...this.map.values()]));
    this.restore(s);
  }
  canUndo() {
    return this.undos.length > 0;
  }
  canRedo() {
    return this.redos.length > 0;
  }
  subscribe(cb: () => void) {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }
}

/**
 * Liveblocks-backed store: every change syncs to everyone in the room,
 * and undo/redo uses Liveblocks' per-user history.
 */
export class LiveStore implements Store {
  private sorted: Item[] | null = null;
  constructor(
    private room: Room,
    private map: LiveMap<string, JsonObject>,
    private meta?: LiveObject<JsonObject>,
  ) {}
  getMeta(): BoardMeta {
    return (this.meta?.toJSON() ?? {}) as BoardMeta;
  }
  setMeta(patch: Partial<BoardMeta>) {
    if (!this.meta) return;
    this.room.batch(() => {
      for (const [k, v] of Object.entries(patch)) v === undefined ? this.meta!.delete(k) : this.meta!.set(k, JSON.parse(JSON.stringify(v)));
    });
  }
  list() {
    return (this.sorted ??= ([...this.map.values()] as unknown as Item[]).sort(byZ));
  }
  get(id: string) {
    return this.map.get(id) as unknown as Item | undefined;
  }
  set(items: Item[]) {
    if (!items.length) return;
    this.room.batch(() => {
      // JSON round-trip drops undefined fields, which Liveblocks storage can't hold
      for (const it of items) this.map.set(it.id, JSON.parse(JSON.stringify(it)) as JsonObject);
    });
  }
  remove(ids: string[]) {
    if (!ids.length) return;
    this.room.batch(() => {
      for (const id of ids) this.map.delete(id);
    });
  }
  pause() {
    this.room.history.pause();
  }
  resume() {
    this.room.history.resume();
  }
  undo() {
    this.room.history.undo();
  }
  redo() {
    this.room.history.redo();
  }
  canUndo() {
    return this.room.history.canUndo();
  }
  canRedo() {
    return this.room.history.canRedo();
  }
  subscribe(cb: () => void) {
    const offItems = this.room.subscribe(this.map, () => {
      this.sorted = null;
      cb();
    });
    const offMeta = this.meta ? this.room.subscribe(this.meta, cb) : () => {};
    return () => {
      offItems();
      offMeta();
    };
  }
}

/**
 * What one person sees of a board: leaves out hidden layers and other people's private items
 * (and connectors attached to them), and stamps new items with the active layer and private mode.
 */
export class ViewStore implements Store {
  private src: Item[] | null = null;
  private dirty = true;
  private cache: Item[] = [];
  private ids = new Set<string>();
  /** layers that are locked, for the engine's lock checks */
  lockedLayers = new Set<string>();
  /** resolved comments stay hidden unless this is on */
  showResolved = false;
  /** items hidden by private mode (others' work), drawn as placeholders */
  privateItems: Item[] = [];
  private off: () => void;
  /**
   * For people who may only comment: their changes (comments and reactions) are sent through the
   * server instead of written to the live board, and shown here until the live copy catches up.
   */
  writer?: { set(items: Item[]): void; remove(ids: string[]): void };
  private pending = new Map<string, { it: Item; at: number }>();
  private pendingGone = new Map<string, number>();
  constructor(
    public base: Store,
    private me: () => string,
    private active: () => string | undefined,
  ) {
    this.off = base.subscribe(() => (this.dirty = true));
  }
  /** Call when "me" or the active layer changes. */
  invalidate() {
    this.dirty = true;
  }
  dispose() {
    this.off();
  }
  list() {
    let src = this.base.list();
    if (this.pending.size || this.pendingGone.size) {
      if (src !== this.src) this.dirty = true;
      const now = Date.now();
      const byId = new Map(src.map((i) => [i.id, i]));
      for (const [id, p] of this.pending) {
        const live = byId.get(id);
        if ((live && JSON.stringify(live) === JSON.stringify(p.it)) || now - p.at > 15000) this.pending.delete(id);
      }
      for (const [id, at] of this.pendingGone) if (!byId.has(id) || now - at > 15000) this.pendingGone.delete(id);
      if (this.pending.size || this.pendingGone.size) {
        if (!this.dirty && this.cache.length) return this.cache;
        for (const [id, p] of this.pending) byId.set(id, p.it);
        for (const id of this.pendingGone.keys()) byId.delete(id);
        const merged = [...byId.values()].sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
        this.src = src;
        src = merged;
        return this.compute(src, src);
      }
    }
    if (!this.dirty && src === this.src) return this.cache;
    return this.compute(src, src);
  }
  private compute(src: Item[], orig: Item[]) {
    const meta = this.base.getMeta();
    const hiddenLayers = new Set((meta.layers ?? []).filter((l) => l.hidden).map((l) => l.id));
    this.lockedLayers = new Set((meta.layers ?? []).filter((l) => l.locked).map((l) => l.id));
    const me = this.me();
    const privOn = !!meta.priv?.on;
    const hideResolved = !this.showResolved;
    const hide = (it: Item) => (it.layer && hiddenLayers.has(it.layer)) || (privOn && it.priv && it.priv !== me) || (hideResolved && it.type === "comment" && it.resolved);
    if (!hiddenLayers.size && !src.some((i) => (i.priv && privOn && i.priv !== me) || (hideResolved && i.resolved))) {
      this.cache = src;
      this.ids = new Set(src.map((i) => i.id));
      this.privateItems = [];
    } else {
      const gone = new Set(src.filter(hide).map((i) => i.id));
      const endGone = (e: Item["from"]) => !!e && "id" in e && gone.has(e.id);
      this.cache = src.filter((i) => !gone.has(i.id) && !(i.type === "line" && (endGone(i.from) || endGone(i.to))));
      this.ids = new Set(this.cache.map((i) => i.id));
      this.privateItems = privOn ? src.filter((i) => i.priv && i.priv !== me && i.type !== "line" && !(i.layer && hiddenLayers.has(i.layer))) : [];
    }
    if (src === orig && !this.pending.size) this.src = src;
    this.dirty = false;
    return this.cache;
  }
  get(id: string) {
    this.list();
    if (!this.ids.has(id)) return undefined;
    return this.pending.get(id)?.it ?? this.base.get(id);
  }
  set(items: Item[]) {
    if (this.writer) {
      const ok = items.filter((i) => i.type === "comment" || this.base.get(i.id));
      const now = Date.now();
      for (const i of ok) this.pending.set(i.id, { it: i, at: now });
      this.dirty = true;
      this.writer.set(ok);
      return;
    }
    const meta = this.base.getMeta();
    const layer = this.active();
    const priv = meta.priv?.on ? this.me() : undefined;
    this.base.set(
      items.map((i) => {
        if (this.base.get(i.id)) return i;
        let n = i;
        if (layer && !i.layer) n = { ...n, layer };
        if (priv && !i.priv) n = { ...n, priv };
        return n;
      }),
    );
  }
  remove(ids: string[]) {
    if (this.writer) {
      const now = Date.now();
      for (const id of ids) {
        this.pendingGone.set(id, now);
        this.pending.delete(id);
      }
      this.dirty = true;
      this.writer.remove(ids);
      return;
    }
    this.base.remove(ids);
  }
  pause() {
    this.base.pause();
  }
  resume() {
    this.base.resume();
  }
  undo() {
    this.base.undo();
  }
  redo() {
    this.base.redo();
  }
  canUndo() {
    return this.base.canUndo();
  }
  canRedo() {
    return this.base.canRedo();
  }
  subscribe(cb: () => void) {
    return this.base.subscribe(cb);
  }
  getMeta() {
    return this.base.getMeta();
  }
  setMeta(patch: Partial<BoardMeta>) {
    this.base.setMeta(patch);
  }
}
