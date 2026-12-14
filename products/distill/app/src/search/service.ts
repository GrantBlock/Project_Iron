// SPDX-License-Identifier: AGPL-3.0-only
// The app's search (T7, test/T7-CONTRACT.md): one full-text index (src/search/engine.ts) over every library the T6 index reads,
// kept current through its feed (the T3 watcher, which for a Shared library is T8's change feed; own saves, creates, renames,
// moves, deletes and transfers; the libraries poll). The index is a per-PC cache (`platform.searchCache`, ISSUES 7): loaded at
// start when it is good, then brought up to date from the files by content; written after the first build and after changes.
// Also the state of the Quick open palette (Ctrl+K) and the Search panel (Ctrl+Shift+F). Not React: the views subscribe.
// (A, ISSUES) the index runs on the page's main thread, not in a worker: the T6 index already reads and parses every note there,
// and the timing budget holds (test/t7-timing.test.ts, e2e/t7-timing.spec.ts).
import type { Workspace } from "../editor/workspace";
import type { IndexFeed } from "../index/appIndex";
import { fileNameFor, parseNote, stampForSave } from "../model";
import type { LibraryView, Platform } from "../platform/types";
import { noteStem, unreachableText } from "../sidebar/model";
import { createSearchIndex, loadSearchIndex, type NoteKey, type QuickHit, type SearchFilters, type SearchHit, type SearchIndex } from "./engine";

/** The Search panel draws at most this many notes (A); the count says how many matched. */
export const RENDER_LIMIT = 100;
/** Quick open lists at most this many rows (A). */
export const QUICK_LIMIT = 20;
/** While the index is first built, the views hear of new notes at most this often (round 2, A; keys and clicks at once). */
const BUILD_EMIT_MS = 250;
/** The cache is written this long after the last change (debounced, A). */
const SAVE_DEBOUNCE_MS = 2000;
/** ... and at the latest this long after the first unsaved change. */
const SAVE_MAX_WAIT_MS = 10000;

export type ScopeChoice = "all" | "local" | "shared";
export interface FilterForm {
  scope: ScopeChoice;
  library: string;
  folder: string;
  tag: string;
  updatedFrom: string;
  updatedTo: string;
}
export const EMPTY_FORM: FilterForm = { scope: "all", library: "", folder: "", tag: "", updatedFrom: "", updatedTo: "" };

export interface SearchStateFilters {
  scope: ScopeChoice;
  library: string | null;
  folder: string | null;
  tag: string | null;
  updatedFrom: string | null;
  updatedTo: string | null;
}
export interface SearchState {
  query: string;
  filters: SearchStateFilters;
  results: number;
  indexedNotes: number;
  lastBuildMs: number | null;
  source: "cache" | "files" | null;
}

export const normTag = (t: string) => t.trim().replace(/^#+/, "").toLowerCase();
export const normFolder = (f: string) => f.trim().replace(/\/+$/, "");
const isNotePath = (p: string) => /\.md$/i.test(p);
const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
const enc = new TextEncoder();
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Op = { k: "note"; library: string; path: string; bytes: Uint8Array | null } | { k: "move"; library: string; from: string; to: string } | { k: "listed"; libraries: LibraryView[] } | { k: "loaded"; library: string; paths: string[] } | { k: "gone"; library: string };

export interface CreateTarget {
  library: string;
  folder: string;
  notice?: string;
}
export interface SearchHost {
  /** Recent notes, newest first (`<library>:<path>` keys of the sidebar). */
  recent(): string[];
  /** Where a new note goes (T4's rule: the selected folder, else the default library). */
  createTarget(): CreateTarget | null;
  /** The left sidebar is collapsed: expand it (the panel lives there). */
  expandLeft(): void;
  notice(text: string): void;
}

export class SearchService implements IndexFeed {
  version = 0;
  private listeners = new Set<() => void>();
  private index: SearchIndex = createSearchIndex();
  private indexVersion = 0;
  private libs = new Map<string, LibraryView>();
  private everListed = false;
  private cacheReady = false;
  private buffered: Op[] = [];
  private started = false;
  private t0 = 0;
  private built = false;
  source: "cache" | "files" | null = null;
  lastBuildMs: number | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private firstUnsaved = 0;
  private pending = false;
  private soon: ReturnType<typeof setTimeout> | null = null;
  private hasCache = true;

  // ---- the panel ------------------------------------------------------------------------------------------------
  panelOpen = false;
  query = "";
  form: FilterForm = { ...EMPTY_FORM };
  active = 0;
  /** Round 2: why a result was not opened (its Local library is not reachable); cleared by the next query or open. */
  searchNotice: string | null = null;
  /** Bumped when the panel's box should take the focus (open, a tag click). */
  focusPanel = 0;
  // ---- the palette ----------------------------------------------------------------------------------------------
  paletteOpen = false;
  quickQuery = "";
  selected = 0;
  /** Round 2: the same for a Quick open row. */
  quickNotice: string | null = null;
  private returnFocus: HTMLElement | null = null;

  private memo: { key: string; hits: SearchHit[] } | null = null;
  private quickMemo: { key: string; out: { hits: QuickHit[]; create: string | null } } | null = null;

  constructor(
    private platform: Platform,
    private ws: Workspace,
    private host: SearchHost,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      this.emitNow();
    });
  }
  /**
   * Round 2 (review r1 should-fix 1): a note the first build adds is told within `BUILD_EMIT_MS`, so a 5,000-note build is a few
   * dozen renders of the views, not one per note. After the build, as `emit`.
   */
  private emitSoon() {
    if (this.built) return this.emit();
    this.soon ??= setTimeout(() => this.emitNow(), BUILD_EMIT_MS);
  }
  private emitNow() {
    if (this.soon) clearTimeout(this.soon);
    this.soon = null;
    this.version++;
    for (const fn of this.listeners) fn();
  }

  /** Load the cache (if any), then take the feed. Called once by the shell. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.t0 = performance.now();
    this.ws.index.feed = this;
    void (async () => {
      let text: string | null;
      try {
        text = await this.platform.searchCache.load();
      } catch {
        text = null;
        this.hasCache = false;
      }
      const t1 = performance.now();
      const loaded = text ? loadSearchIndex(text) : null;
      if (loaded) {
        this.index = loaded;
        this.source = "cache";
        this.lastBuildMs = Math.round(performance.now() - t1);
      }
      this.cacheReady = true;
      const ops = this.buffered;
      this.buffered = [];
      for (const op of ops) this.apply(op);
      this.changed();
      this.checkBuilt();
    })();
  }
  stop(): void {
    if (this.ws.index.feed === this) this.ws.index.feed = null;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    if (this.soon) clearTimeout(this.soon);
    this.soon = null;
  }

  // ---- the feed (src/index/appIndex.ts) -------------------------------------------------------------------------
  note(library: string, path: string, bytes: Uint8Array | null) {
    this.op({ k: "note", library, path, bytes });
  }
  move(library: string, from: string, to: string) {
    this.op({ k: "move", library, from, to });
  }
  listed(libraries: LibraryView[]) {
    this.op({ k: "listed", libraries });
  }
  loaded(library: string, paths: string[]) {
    this.op({ k: "loaded", library, paths });
  }
  gone(library: string) {
    this.op({ k: "gone", library });
  }
  private op(o: Op) {
    if (!this.cacheReady) {
      this.buffered.push(o);
      return;
    }
    this.apply(o);
    this.changed();
    this.checkBuilt();
  }
  private scopeOf(library: string): "local" | "shared" {
    return this.libs.get(library)?.scope ?? "local";
  }
  private apply(o: Op) {
    switch (o.k) {
      case "note":
        this.index.update({ library: o.library, path: o.path, scope: this.scopeOf(o.library) }, o.bytes);
        break;
      case "move":
        this.index.move(o.library, o.from, o.to);
        break;
      case "listed": {
        this.libs = new Map(o.libraries.map((l) => [l.id, l]));
        // A library no longer in the settings is gone from the index (a cached one too).
        for (const id of this.index.libraryIds()) if (!this.libs.has(id)) this.index.removeLibrary(id);
        // A note kept under the other scope (a library's scope changed) is healed on its next read (`update` compares scope).
        this.everListed = true;
        break;
      }
      case "loaded": {
        // Brought up to date: what the cache held for this library and the files no longer have goes.
        const want = new Set(o.paths);
        for (const p of this.index.paths(o.library)) if (!want.has(p)) this.index.update({ library: o.library, path: p, scope: this.scopeOf(o.library) }, null);
        break;
      }
      case "gone":
        this.index.removeLibrary(o.library);
        break;
    }
  }
  private changed() {
    this.indexVersion++;
    this.memo = null;
    this.quickMemo = null;
    if (this.built) this.scheduleSave();
    this.emitSoon();
  }
  private checkBuilt() {
    if (this.built || !this.cacheReady || !this.everListed || !this.ws.index.allLoaded()) return;
    this.built = true;
    if (!this.source) {
      this.source = "files";
      this.lastBuildMs = Math.round(performance.now() - this.t0);
    }
    this.saveNow();
    this.emit();
  }
  private scheduleSave() {
    if (!this.hasCache) return;
    const now = Date.now();
    if (!this.firstUnsaved) this.firstUnsaved = now;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    const wait = Math.max(0, Math.min(SAVE_DEBOUNCE_MS, this.firstUnsaved + SAVE_MAX_WAIT_MS - now));
    this.saveTimer = setTimeout(() => this.saveNow(), wait);
  }
  private saveNow() {
    if (!this.hasCache) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.firstUnsaved = 0;
    let text: string;
    try {
      text = this.index.serialize();
    } catch {
      return;
    }
    // Not saved (no room): the next change tries again; the index itself is fine.
    this.platform.searchCache.save(text).catch(() => undefined);
  }

  // ---- reading ------------------------------------------------------------------------------------------------
  get indexedNotes(): number {
    return this.index.size();
  }
  library(id: string): LibraryView | undefined {
    return this.libs.get(id) ?? this.ws.libraries.find((l) => l.id === id);
  }
  /** The libraries filter's options, in list order. */
  libraryChoices(): { id: string; name: string }[] {
    return this.ws.libraries.map((l) => ({ id: l.id, name: l.name }));
  }
  /**
   * Round 2 (review r1 should-fix 3): a note of a Local library whose folder is missing or unreadable. Its notes stay in the
   * index (flagged `unreachable`); opening one says why instead of opening a tab. Never together with `offline` (Shared only).
   */
  unreachable(library: string): boolean {
    const l = this.ws.libraries.find((x) => x.id === library) ?? this.libs.get(library);
    return !!l && l.scope === "local" && !l.reachable;
  }
  /** The notice for a note `unreachable` says no to, or null when it can be opened. */
  private refusal(library: string, path: string, title: string): string | null {
    if (!this.unreachable(library)) return null;
    const l = this.library(library)!;
    return unreachableText(l, `“${title || noteStem(path)}” cannot be opened`);
  }
  /** A Shared note whose host cannot be reached (the tree's `offline` flag). */
  offline(library: string): boolean {
    const l = this.ws.libraries.find((x) => x.id === library) ?? this.libs.get(library);
    return !!l && l.scope === "shared" && !l.reachable;
  }
  filters(): SearchFilters {
    const f = this.form;
    const out: SearchFilters = {};
    if (f.scope !== "all") out.scope = f.scope;
    if (f.library) out.library = f.library;
    const folder = normFolder(f.folder);
    if (folder) out.folder = folder;
    const tag = normTag(f.tag);
    if (tag) out.tag = tag;
    if (f.updatedFrom) out.updatedFrom = f.updatedFrom;
    if (f.updatedTo) out.updatedTo = f.updatedTo;
    return out;
  }
  hasFilter(): boolean {
    return Object.keys(this.filters()).length > 0;
  }
  /** The panel's hits, ranked (memoised per index version, query and filters). */
  results(): SearchHit[] {
    const filters = this.filters();
    const key = `${this.indexVersion}\u0000${this.query}\u0000${JSON.stringify(filters)}`;
    if (!this.memo || this.memo.key !== key) this.memo = { key, hits: this.index.search(this.query, filters) };
    return this.memo.hits;
  }
  quick(): { hits: QuickHit[]; create: string | null } {
    const recent = this.recentKeys();
    const key = `${this.indexVersion}\u0000${this.quickQuery}\u0000${recent.map((r) => `${r.library}:${r.path}`).join("\n")}`;
    if (!this.quickMemo || this.quickMemo.key !== key) this.quickMemo = { key, out: this.index.quickOpen(this.quickQuery, { recent, limit: QUICK_LIMIT }) };
    return this.quickMemo.out;
  }
  private recentKeys(): NoteKey[] {
    return this.host
      .recent()
      .filter(isNotePath)
      .map((k) => ({ library: k.slice(0, k.indexOf(":")), path: k.slice(k.indexOf(":") + 1) }));
  }
  /** `state().search`: a fresh plain object each call. */
  state(): SearchState {
    const f = this.filters();
    return {
      query: this.query,
      filters: { scope: f.scope ?? "all", library: f.library ?? null, folder: f.folder ?? null, tag: f.tag ?? null, updatedFrom: f.updatedFrom ?? null, updatedTo: f.updatedTo ?? null },
      results: this.results().length,
      indexedNotes: this.index.size(),
      lastBuildMs: this.lastBuildMs,
      source: this.source,
    };
  }

  // ---- the panel ------------------------------------------------------------------------------------------------
  openPanel() {
    if (!this.panelOpen) this.active = 0;
    this.searchNotice = null;
    this.panelOpen = true;
    this.paletteOpen = false;
    this.host.expandLeft();
    this.focusPanel++;
    this.emitNow();
  }
  closePanel() {
    if (!this.panelOpen) return;
    this.panelOpen = false;
    this.searchNotice = null;
    this.emitNow();
  }
  togglePanel() {
    if (this.panelOpen) this.closePanel();
    else this.openPanel();
  }
  setQuery(q: string) {
    this.query = q;
    this.active = 0;
    this.searchNotice = null;
    this.emitNow();
  }
  setForm(patch: Partial<FilterForm>) {
    this.form = { ...this.form, ...patch };
    this.active = 0;
    this.emitNow();
  }
  resetFilters() {
    this.form = { ...EMPTY_FORM };
    this.active = 0;
    this.emitNow();
  }
  /** A tag click (left Tags tree or a note's chip): the panel with that tag, no words, the other filters reset (A). */
  openTag(tag: string) {
    this.query = "";
    this.form = { ...EMPTY_FORM, tag: normTag(tag) };
    this.openPanel();
  }
  moveActive(step: 1 | -1) {
    const n = Math.min(this.results().length, RENDER_LIMIT);
    if (!n) return;
    this.active = Math.max(0, Math.min(n - 1, this.active + step));
    this.emitNow();
  }
  /** Enter / Ctrl+Enter in the box: the active note at its first matching line (the top when none). */
  openActive(newTab: boolean) {
    const h = this.results()[this.active];
    if (!h) return;
    if (this.refuse(h)) return;
    void this.ws.open(h.library, h.path, undefined, newTab, h.matches[0]?.line);
  }
  openHit(h: SearchHit, line?: number) {
    const i = this.results().indexOf(h);
    if (i >= 0 && i < RENDER_LIMIT) this.active = i;
    if (!this.refuse(h)) void this.ws.open(h.library, h.path, undefined, false, line);
    this.emitNow();
  }
  /** The panel's notice for a hit that cannot be opened; true when it was refused. */
  private refuse(h: SearchHit): boolean {
    const why = this.refusal(h.library, h.path, h.title);
    this.searchNotice = why;
    if (why) this.emitNow();
    return why !== null;
  }

  // ---- the palette ----------------------------------------------------------------------------------------------
  openPalette() {
    if (this.paletteOpen) return;
    const a = typeof document !== "undefined" ? document.activeElement : null;
    this.returnFocus = a instanceof HTMLElement && a !== document.body ? a : null;
    this.paletteOpen = true;
    this.quickNotice = null;
    this.quickQuery = "";
    this.selected = 0;
    this.emitNow();
  }
  closePalette(restore = true) {
    if (!this.paletteOpen) return;
    this.paletteOpen = false;
    this.emitNow();
    const el = this.returnFocus;
    this.returnFocus = null;
    if (restore && el && el.isConnected)
      setTimeout(() => {
        if (this.paletteOpen || !el.isConnected) return;
        if (el.closest(".cm-editor") && this.ws.focusEditor()) return;
        el.focus();
      }, 0);
  }
  setQuickQuery(q: string) {
    this.quickQuery = q;
    this.selected = 0;
    this.quickNotice = null;
    this.emitNow();
  }
  /** The rows: the hits, then Create note when offered. */
  quickRowCount(): number {
    const q = this.quick();
    return q.hits.length + (q.create ? 1 : 0);
  }
  moveSelected(step: 1 | -1) {
    const n = this.quickRowCount();
    if (!n) return;
    this.selected = (this.selected + step + n) % n;
    this.emitNow();
  }
  /** Enter (or a click) on row `i`: open the note (a new tab with Ctrl+Enter), or create the note. */
  chooseQuick(i: number, newTab: boolean) {
    const q = this.quick();
    const h = q.hits[i];
    if (h) {
      const why = this.refusal(h.library, h.path, h.title);
      if (why) {
        // Not reachable: the palette stays, with the reason, and no tab opens.
        this.quickNotice = why;
        this.emitNow();
        return;
      }
      this.closePalette(false);
      void this.ws.open(h.library, h.path, undefined, newTab);
      return;
    }
    if (q.create && i === q.hits.length) {
      const title = q.create;
      this.closePalette(false);
      void this.createNote(title);
    }
  }

  /**
   * Create note (A, contract "Quick open"): in the selected folder, else where T4's New note goes; file name T2 `fileNameFor`
   * with ` 2`, ` 3` for a taken name; front matter stamped by T2 `stampForSave`, the body `# <title>`. One create, then a tab.
   */
  async createNote(title: string): Promise<void> {
    const target = this.host.createTarget();
    if (!target) {
      this.host.notice("No library to put a new note in.");
      return;
    }
    if (target.notice) this.host.notice(target.notice);
    const { library, folder } = target;
    const base = fileNameFor(title);
    const listed = new Set((this.ws.libraries.find((l) => l.id === library)?.notes ?? []).map((p) => p.toLowerCase()));
    const taken = (p: string) => listed.has(p.toLowerCase()) || this.index.has({ library, path: p });
    const bytes = stampForSave(parseNote(enc.encode(`# ${title}\n`)), new Date().toISOString()).raw.slice();
    let n = 1;
    let path = join(folder, `${base}.md`);
    while (taken(path)) path = join(folder, `${base} ${++n}.md`);
    let rev: string;
    for (let tries = 0; ; tries++) {
      try {
        rev = (await this.platform.store.create(library, path, bytes)).rev;
        break;
      } catch (e) {
        if (errText(e).split(":")[0] === "exists" && tries < 20) {
          path = join(folder, `${base} ${++n}.md`);
          continue;
        }
        this.host.notice(`Could not make "${title}": ${errText(e)}`);
        return;
      }
    }
    // The tab first, in the same task as the create's answer (no second read), the caret at the end of the note (a line far
    // past the last is the last); then the index, the tree and the libraries list.
    this.ws.openCreated(library, path, bytes, rev, Number.MAX_SAFE_INTEGER);
    this.ws.index.saved(library, path, bytes);
    this.ws.listener?.changed(library, [path]);
    void this.ws.refreshLibraries();
  }
}
