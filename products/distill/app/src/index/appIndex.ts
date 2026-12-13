// SPDX-License-Identifier: AGPL-3.0-only
// The app's link index (T6): one LinkIndex per library, a cache rebuilt from the files at any time. Notes are enumerated
// from `libraries()` (LibraryView.notes) and read with `store.read`; never `store.list`, never a write. Kept current from
// the T3 watcher, the app's own saves and renames, and the libraries poll. Contract: test/T6-CONTRACT.md "The app's index".
import type { LibraryView, Platform, StoreWatchEvent } from "../platform/types";
import { backlinksAcross, countsAcross, createLinkIndex, resolveAcross, type Counts, type LibraryIndex, type LinkIndex, type LinkRef, type Resolution } from "./links";
import { buildTagTree, type TagNode } from "./tags";

interface Lib {
  id: string;
  index: LinkIndex;
  loaded: boolean;
  loading: boolean;
  /** Per path: bumped by every update, so a read that started before a newer update is dropped. */
  seq: Map<string, number>;
}

const isNote = (p: string) => /\.md$/i.test(p) && !p.split("/").some((s) => s.startsWith(".") || /\.assets$/i.test(s));

export class AppIndex {
  version = 0;
  private libs = new Map<string, Lib>();
  private order: LibraryView[] = [];
  private listeners = new Set<() => void>();
  private pending = false;
  /** When the app itself last changed a library's files (a libraries list fetched before that is stale for the diff). */
  private lastOwn = new Map<string, number>();
  private cached: Counts | null = null;

  constructor(private platform: Platform) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.cached = null;
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      this.version++;
      for (const fn of this.listeners) fn();
    });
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
  /** Every reachable library has been read once. */
  get ready(): boolean {
    return this.order.filter((l) => l.reachable).every((l) => this.libs.get(l.id)?.loaded);
  }
  isLoaded(library: string | null): boolean {
    return !!library && !!this.libs.get(library)?.loaded;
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
    for (const l of libraries) {
      if (!l.reachable) continue;
      let lib = this.libs.get(l.id);
      if (!lib) {
        lib = { id: l.id, index: createLinkIndex(), loaded: false, loading: true, seq: new Map() };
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
    this.emit();
  }
  private async load(lib: Lib, paths: string[]) {
    await Promise.all(paths.map((p) => this.read(lib, p)));
    lib.loading = false;
    lib.loaded = true;
    this.emit();
  }
  private bump(lib: Lib, path: string): number {
    const n = (lib.seq.get(path) ?? 0) + 1;
    lib.seq.set(path, n);
    return n;
  }
  private set(lib: Lib, path: string, bytes: Uint8Array | null) {
    this.bump(lib, path);
    lib.index.update(path, bytes);
    this.emit();
  }
  private async read(lib: Lib, path: string): Promise<void> {
    const mine = this.bump(lib, path);
    try {
      const { bytes } = await this.platform.store.read(lib.id, path);
      if (lib.seq.get(path) !== mine) return;
      lib.index.update(path, bytes);
    } catch {
      if (lib.seq.get(path) !== mine) return;
      lib.index.update(path, null);
    }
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
      this.bump(a, from);
      this.bump(a, to);
      a.index.move(from, to);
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
