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
