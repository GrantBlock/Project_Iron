// SPDX-License-Identifier: AGPL-3.0-only
// The app's link index (T6): one LinkIndex per library, a cache rebuilt from the files at any time. Notes are enumerated
// from `libraries()` (LibraryView.notes) and read with `store.read`; never `store.list`, never a write. Kept current from
// the T3 watcher, the app's own saves and renames, and the libraries poll. Contract: test/T6-CONTRACT.md "The app's index".
import type { LibraryView, Platform, StoreWatchEvent } from "../platform/types";
import { backlinksAcross, countsAcross, createLinkIndex, resolveAcross, type Counts, type LibraryIndex, type LinkIndex, type LinkRef, type Resolution } from "./links";
import { eachLimited, READ_CONCURRENCY } from "./limit";
import { buildTagTree, type TagNode } from "./tags";

interface Lib {
  id: string;
  index: LinkIndex;
  loaded: boolean;
  loading: boolean;
  /**
   * Per path with a read under way: the number of the latest update, so a read that started before a newer update is
   * dropped. Numbers come from one counter per library and the entry goes once the path is settled (nothing grows).
   */
  seq: Map<string, number>;
  counter: number;
}

/**
 * T7: what the full-text index (src/search/service.ts) follows: every note's bytes as this index reads them, moves, the
 * libraries list, a library read in full, a library gone.
 */
export interface IndexFeed {
  note(library: string, path: string, bytes: Uint8Array | null): void;
  move(library: string, from: string, to: string): void;
  listed(libraries: LibraryView[]): void;
  /** A library was read in full; `paths` = the notes this index now holds for it. */
  loaded(library: string, paths: string[]): void;
  gone(library: string): void;
}

/** How often, at most, a full read of a library is told to the listeners (round 2, A). */
export const BUILD_EMIT_MS = 250;

const isNote = (p: string) => /\.md$/i.test(p) && !p.split("/").some((s) => s.startsWith(".") || /\.assets$/i.test(s));

export class AppIndex {
  version = 0;
  private libs = new Map<string, Lib>();
  private order: LibraryView[] = [];
  private listeners = new Set<() => void>();
  private pending = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the app itself last changed a library's files (a libraries list fetched before that is stale for the diff). */
  private lastOwn = new Map<string, number>();
  private cached: Counts | null = null;
  /** A libraries list has arrived, and the last attempt to get one did not fail (review r1 must-fix 1). */
  private listed = false;
  private listOk = true;

  /** T7: the full-text index's feed. */
  feed: IndexFeed | null = null;

  constructor(private platform: Platform) {}

  /** T7: every library this index holds has been read once (a first build is over). */
  allLoaded(): boolean {
    return this.listed && [...this.libs.values()].every((l) => l.loaded);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  /**
   * Round 2 (review r1 should-fix 1): while a library is read in full, the listeners (the shell, and so the whole window)
   * hear of it at most once per `BUILD_EMIT_MS`, not once per note read: a 5,000-note read is a few dozen renders, not
   * 5,000. Otherwise once per task, as before. The end of a read is told at once (`load` emits with no read under way).
   */
  private emit() {
    this.cached = null;
    if (this.pending) return;
    if ([...this.libs.values()].some((l) => l.loading)) {
      this.timer ??= setTimeout(() => this.flush(), BUILD_EMIT_MS);
      return;
    }
    this.pending = true;
    queueMicrotask(() => this.flush());
  }
  private flush() {
    this.pending = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.version++;
    for (const fn of this.listeners) fn();
  }

  /** The reachable libraries in list order, with their index (the ones the app shows and resolves in). */
  reachable(): LibraryIndex[] {
    const out: LibraryIndex[] = [];
    for (const l of this.order) {
      const lib = this.libs.get(l.id);
      if (l.reachable && lib) out.push({ id: l.id, index: lib.index });
    }
    return out;
  }
  index(library: string | null): LinkIndex | undefined {
    return library ? this.libs.get(library)?.index : undefined;
  }
  /**
   * The index can answer "where does this link go": a libraries list has arrived, the last one did not fail, and every
   * reachable library has been read once. Until then a link is neither resolved nor unresolved (it is pending).
   */
  get ready(): boolean {
    return this.listed && this.listOk && this.order.filter((l) => l.reachable).every((l) => this.libs.get(l.id)?.loaded);
  }
  isLoaded(library: string | null): boolean {
    return !!library && !!this.libs.get(library)?.loaded;
  }
  /** Ready, and (for a note in a library) that library is read: a link from there can be resolved now. */
  canAnswer(library: string | null): boolean {
    return this.ready && (library === null || this.isLoaded(library));
  }
  /** Resolves once `canAnswer(library)`, or with false after `ms`. */
  whenAnswers(library: string | null, ms: number): Promise<boolean> {
    if (this.canAnswer(library)) return Promise.resolve(true);
    return new Promise((done) => {
      const off = this.subscribe(() => {
        if (!this.canAnswer(library)) return;
        clearTimeout(timer);
        off();
        done(true);
      });
      const timer = setTimeout(() => {
        off();
        done(this.canAnswer(library));
      }, ms);
    });
  }
  /** The store's libraries list failed: the last one is kept but not trusted (links are pending until a list arrives). */
  listFailed(): void {
    if (!this.listOk) return;
    this.listOk = false;
    this.emit();
  }

  /** `state().index`: a fresh plain object each call. */
  counts(): Counts {
    if (!this.cached) this.cached = countsAcross(this.reachable());
    const c = this.cached;
    return { notes: c.notes, links: c.links, unresolved: c.unresolved, tags: { ...c.tags } };
  }
  resolve(from: { library: string | null; path: string }, link: LinkRef): Resolution & { library?: string } {
    return resolveAcross(this.reachable(), { library: from.library ?? "", path: from.path }, link);
  }
  backlinks(target: { library: string; path: string }) {
    return backlinksAcross(this.reachable(), target);
  }
  title(library: string, path: string): string {
    return this.libs.get(library)?.index.note(path)?.title ?? path.replace(/\.md$/i, "").split("/").pop()!;
  }
  /** The left sidebar's tree over every reachable library. */
  tagTree(): TagNode[] {
    return buildTagTree(this.reachable().flatMap((l) => l.index.notes().map((n) => n.tags)));
  }
  /** Notes that carry `tag` or a tag below it, every reachable library. */
  notesWithTag(tag: string): { library: string; path: string; title: string }[] {
    const t = tag.toLowerCase();
    const out: { library: string; path: string; title: string }[] = [];
    for (const l of this.reachable()) for (const n of l.index.notes()) if (n.tags.some((x) => x === t || x.startsWith(t + "/"))) out.push({ library: l.id, path: n.path, title: n.title });
    return out;
  }

  // ---- keeping it current ------------------------------------------------------------------------------------------
  /** A libraries list from the store (`startedAt`: when it was asked for). New libraries are read in full. */
  sync(libraries: LibraryView[], startedAt: number): void {
    this.order = libraries;
    this.listed = true;
    this.listOk = true;
    // A library that left the list is forgotten (an unreachable one keeps its index until it is back).
    const ids = new Set(libraries.map((l) => l.id));
    for (const id of [...this.libs.keys()])
      if (!ids.has(id)) {
        this.libs.delete(id);
        this.feed?.gone(id);
      }
    for (const id of [...this.lastOwn.keys()]) if (!ids.has(id)) this.lastOwn.delete(id);
    for (const l of libraries) {
      let lib = this.libs.get(l.id);
      if (!l.reachable) {
        // T7: a Shared library whose host is down lists the notes of T8's cache, and `read` answers from it: read once, so a
        // start with the host down still has them to search (the links still count only reachable libraries).
        if (!lib && l.notes.length > 0) {
          lib = { id: l.id, index: createLinkIndex(), loaded: false, loading: true, seq: new Map(), counter: 0 };
          this.libs.set(l.id, lib);
          void this.load(lib, l.notes.filter(isNote));
        }
        continue;
      }
      if (!lib) {
        lib = { id: l.id, index: createLinkIndex(), loaded: false, loading: true, seq: new Map(), counter: 0 };
        this.libs.set(l.id, lib);
        void this.load(lib, l.notes.filter(isNote));
        continue;
      }
      if (lib.loading || (this.lastOwn.get(l.id) ?? 0) >= startedAt) continue;
      const want = new Set(l.notes.filter(isNote));
      const have = new Set(lib.index.notes().map((n) => n.path));
      for (const p of have) if (!want.has(p)) this.set(lib, p, null);
      for (const p of want) if (!have.has(p)) void this.read(lib, p);
    }
    this.feed?.listed(libraries);
    this.emit();
  }
  private async load(lib: Lib, paths: string[]) {
    await eachLimited(paths, READ_CONCURRENCY, (p) => this.read(lib, p));
    lib.loading = false;
    lib.loaded = true;
    if (this.libs.get(lib.id) === lib) this.feed?.loaded(lib.id, lib.index.notes().map((n) => n.path));
    this.emit();
  }
  /** A newer update of `path` settles it now: any read still under way for it is dropped. */
  private settle(lib: Lib, path: string) {
    lib.seq.delete(path);
  }
  private async read(lib: Lib, path: string): Promise<void> {
    const mine = ++lib.counter;
    lib.seq.set(path, mine);
    let bytes: Uint8Array | null;
    try {
      bytes = (await this.platform.store.read(lib.id, path)).bytes;
    } catch {
      bytes = null;
    }
    if (lib.seq.get(path) !== mine) return;
    lib.seq.delete(path);
    lib.index.update(path, bytes);
    if (this.libs.get(lib.id) === lib) this.feed?.note(lib.id, path, bytes);
    this.emit();
  }
  private set(lib: Lib, path: string, bytes: Uint8Array | null) {
    this.settle(lib, path);
    lib.index.update(path, bytes);
    if (this.libs.get(lib.id) === lib) this.feed?.note(lib.id, path, bytes);
    this.emit();
  }
  touch(library: string) {
    this.lastOwn.set(library, Date.now());
  }
  /** The app wrote a note (a save, a link rewrite). */
  saved(library: string, path: string, bytes: Uint8Array) {
    const lib = this.libs.get(library);
    this.touch(library);
    if (lib && isNote(path)) this.set(lib, path, bytes);
  }
  removed(library: string, path: string) {
    const lib = this.libs.get(library);
    this.touch(library);
    if (lib) this.set(lib, path, null);
  }
  /** The app moved a note (rename, move, Share / Make local). */
  moved(fromLib: string, from: string, toLib: string, to: string) {
    const a = this.libs.get(fromLib);
    const b = this.libs.get(toLib);
    this.touch(fromLib);
    this.touch(toLib);
    if (a && a === b && a.index.note(from)) {
      this.settle(a, from);
      this.settle(a, to);
      a.index.move(from, to);
      this.feed?.move(fromLib, from, to);
      this.emit();
      return;
    }
    if (a) this.set(a, from, null);
    if (b) void this.read(b, to);
  }
  /** Another program changed something (T3 watcher). */
  external(library: string, e: StoreWatchEvent) {
    const lib = this.libs.get(library);
    if (!lib || !isNote(e.path)) return;
    if (e.type === "delete") this.set(lib, e.path, null);
    else void this.read(lib, e.path);
  }
}
