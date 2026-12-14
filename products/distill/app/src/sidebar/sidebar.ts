// SPDX-License-Identifier: AGPL-3.0-only
// The left sidebar (T4, ticket T4, test/T4-CONTRACT.md): Recent, Pinned, LOCAL / SHARED groups with each library as a
// lazy folder tree, New note, the context menu, rename / delete / trash, drag to move, Share / Make local, and the
// per-device memory. Not React: the view (SidebarView.tsx) subscribes and re-renders on `emit`, like the Workspace.
import type { Workspace } from "../editor/workspace";
import { renameWithLinks, undoBatch, type BatchResult, type LinkBatch } from "../index/batch";
import type { LibraryView, Platform, StoreEntry, StoreWatchEvent } from "../platform/types";
import type { CreateTarget, SearchService } from "../search/service";
import { baseNameOf, compareItems, dirOf, joinPath, loadMemory, noteStem, pushRecent, rekey, saveMemory, sidebarKey, splitSidebarKey, unreachableText, type SidebarMemory } from "./model";

export interface TreeItem {
  name: string;
  path: string;
  kind: "note" | "folder";
  unsupported: boolean;
}
export interface MenuTarget {
  kind: "note" | "folder" | "library";
  library: string;
  path: string;
}
export type Editing = { kind: "rename"; library: string; path: string } | { kind: "new-folder"; library: string; parent: string };
export interface Confirm {
  title: string;
  text: string;
  ok: string;
  run(): Promise<void> | void;
}
export interface TrashRow {
  library: string;
  libraryName: string;
  trashPath: string;
  originalPath: string;
  deletedAt: string;
  canPurge: boolean;
}
export interface SidebarInfo {
  selected: string | null;
  expanded: string[];
  recent: string[];
  pinned: string[];
}

export const GROUP_LOCAL = "group:local";
export const GROUP_SHARED = "group:shared";
const NOTICE_MS = 6000;
/** T6 (A): a notice with Undo stays at least 10 s (or until the next sidebar notice). */
const UNDO_NOTICE_MS = 12000;
/** How far (px) a pressed note must travel before a release over a folder counts as a drop. */
const PRESS_MOVE = 5;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown) => errText(e).split(":")[0];
const isNotePath = (p: string) => /\.md$/i.test(p);
/** A listed file the tree shows: a note, or a name Distill refuses that still looks like one ("Trailing.md "). */
const showsFile = (e: StoreEntry) => /\.md$/i.test(e.name) || (!!e.unsupported && /\.md[. ]*$/i.test(e.name));
const scopeName = (l: LibraryView) => (l.scope === "shared" ? "Shared" : "Local");

const storage = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** T6: the left Tags section's open state, per device (`localStorage`). */
const TAGS_KEY = "distill.leftTags";
function loadTagsOpen(): boolean {
  try {
    return storage()?.getItem(TAGS_KEY) !== "closed";
  } catch {
    return true;
  }
}

/** Review r1 should-fix 2 (A): the waits before a failed listing is asked again; the last one repeats. */
export const LIST_RETRY_MS = [2000, 4000, 8000, 15000];

export class Sidebar {
  version = 0;
  private listeners = new Set<() => void>();
  private mem: SidebarMemory;
  private expandedSet: Set<string>;
  /** Listed folders: `<library>:<folder>` -> items in tree order. */
  private folders = new Map<string, TreeItem[]>();
  private loading = new Map<string, boolean>(); // value: listed again once the running call ends
  private lastLibs: LibraryView[] | null = null;
  private lastStatus = new Map<string, string>();
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  notice: string | null = null;
  /** T6: the Undo of the last rename's link updates, shown in the notice. */
  noticeUndo: LinkBatch | null = null;
  /** T7: Quick open and the Search panel (set by the shell). */
  search: SearchService | null = null;
  /** T6: expanded parent tags (parents start collapsed, A; in memory). */
  private tagOpen = new Set<string>();
  /** T6 (ISSUES 49 #4, Planner (A)): the left Tags section is open (default) or collapsed, per device. */
  tagsOpen = loadTagsOpen();
  menu: { x: number; y: number; target: MenuTarget } | null = null;
  editing: Editing | null = null;
  confirm: Confirm | null = null;
  trash: { rows: TrashRow[]; status: string | null } | null = null;
  drag: { library: string; path: string } | null = null;
  private pressed: { library: string; path: string; x: number; y: number } | null = null;
  dropTarget: string | null = null;
  /** T9: Reveal in Jolt through the Netting Agent (src/integrations/controller.ts); null = no integrations (the notice of T4). */
  integrations: { agent(): boolean; reveal(library: string, path: string): void } | null = null;

  /**
   * Review r1 should-fix 2: with `attachFirst` (the shell) nothing is listed until attach() runs from an effect, so an instance React
   * renders and throws away (StrictMode's double render) never lists or keeps a retry timer. Without it (unit tests) it is live at once.
   */
  private live: boolean;

  constructor(
    private platform: Platform,
    private ws: Workspace,
    opts: { attachFirst?: boolean } = {},
  ) {
    this.live = !opts.attachFirst;
    const saved = loadMemory(storage());
    this.mem = saved ?? { expanded: [GROUP_LOCAL, GROUP_SHARED], recent: [], pinned: [], selected: null, seen: [], known: [] };
    this.expandedSet = new Set(this.mem.expanded);
    ws.listener = {
      opened: (library, path) => this.touchRecent(sidebarKey(library, path)),
      changed: (library, paths) => {
        // A note the app made or renamed shows in the tree: its folder opens (A).
        if (paths.length) this.reveal(library, dirOf(paths[paths.length - 1]), true);
        paths.forEach((p) => this.relistAround(library, p));
        this.emit();
      },
      moved: (library, from, to) => {
        this.moved(library, from, library, to);
        this.emit();
      },
      external: (library, e) => this.onExternal(library, e),
    };
    ws.onNewNote = () => this.newNote();
    ws.onLinkBatch = (r) => this.linksNotice(r);
  }

  // ---- subscription --------------------------------------------------------------------------------------------
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  /**
   * Review r1 should-fix 2: folders whose last listing failed (sidebar keys) and the retry that is due. Each is asked again by itself
   * with backoff (LIST_RETRY_MS: 2 s, 4 s, 8 s, then every 15 s; never shorter than the wait before), so a share that is away or a disk
   * that is back later lists again without a restart and never in a tight loop. What was listed stays (offline, A).
   */
  private failing = new Map<string, { count: number; timer: ReturnType<typeof setTimeout> | undefined }>();
  /** A subfolder that is gone (not-found): not asked again until the libraries change (its parent's listing no longer shows it). */
  private gone = new Set<string>();
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }
  private persist() {
    this.mem.expanded = [...this.expandedSet];
    saveMemory(storage(), this.mem);
  }

  /** `state().sidebar`: a fresh copy each call. */
  info(): SidebarInfo {
    return { selected: this.mem.selected, expanded: [...this.expandedSet], recent: [...this.mem.recent], pinned: [...this.mem.pinned] };
  }
  get selected(): string | null {
    return this.mem.selected;
  }
  get recent(): string[] {
    return this.mem.recent;
  }
  get pinned(): string[] {
    return this.mem.pinned;
  }
  isExpanded(key: string): boolean {
    return this.expandedSet.has(key);
  }
  /** T6: the link index (tags, titles). */
  get index() {
    return this.ws.index;
  }
  /** T6: open a note from the Tags list. */
  openNote(library: string, path: string) {
    this.touchRecent(sidebarKey(library, path));
    void this.ws.open(library, path);
  }
  get libraries(): LibraryView[] {
    return this.ws.libraries;
  }
  library(id: string): LibraryView | undefined {
    return this.ws.libraries.find((l) => l.id === id);
  }
  /** The items of a listed folder, or null before its first listing. */
  items(library: string, folder: string): TreeItem[] | null {
    return this.folders.get(sidebarKey(library, folder)) ?? null;
  }
  /** Shared and not online: the items it has are shown greyed with "offline" (A). */
  isOffline(l: LibraryView): boolean {
    return l.scope === "shared" && l.status !== "online";
  }
  /** New note is possible when some library can take a note. */
  get canCreate(): boolean {
    return this.ws.libraries.some((l) => l.reachable);
  }

  private setSelected(key: string | null) {
    this.mem.selected = key;
    this.persist();
  }
  private touchRecent(key: string) {
    if (!isNotePath(splitSidebarKey(key).path)) return;
    this.mem.recent = pushRecent(this.mem.recent, key);
    this.persist();
    this.emit();
  }
  showNotice(text: string, undo: LinkBatch | null = null) {
    this.notice = text;
    this.noticeUndo = undo;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.notice = null;
      this.noticeUndo = null;
      this.emit();
    }, undo ? UNDO_NOTICE_MS : NOTICE_MS);
    this.emit();
  }
  /** T6: "Updated 13 links in 5 notes" with Undo, after a rename or move that rewrote links; skipped notes are named. */
  private linksNotice(r: BatchResult) {
    const b = r.batch;
    const counted = (links: number, notes: number) => `${links} ${links === 1 ? "link" : "links"} in ${notes} ${notes === 1 ? "note" : "notes"}`;
    const skipped = r.skipped.length ? ` Skipped ${r.skipped.join(", ")} (not UTF-8, links there still name the old note).` : "";
    if (r.stopped) {
      const done = b ? ` ${counted(b.links, b.notes)} were updated.` : "";
      const why = r.stopped.reason === "changed" ? "changed meanwhile" : `could not be written (${r.stopped.detail ?? "error"})`;
      this.showNotice(`Links not all updated: “${r.stopped.note}” ${why}.${done}${skipped}`, b);
      return;
    }
    if (!b) {
      if (skipped) this.showNotice(`No links updated.${skipped}`);
      return;
    }
    this.showNotice(`Updated ${counted(b.links, b.notes)}.${skipped}`, b);
  }
  /**
   * T6: Undo the whole batch (the note back to its path, every rewritten note to its bytes), all or nothing (review r1
   * must-fix 3). While it runs the Undo button is gone; when it did not finish, the Undo stays for another try.
   */
  async undoLinks() {
    const b = this.noticeUndo;
    if (!b) return;
    this.noticeUndo = null;
    this.emit();
    try {
      const r = await undoBatch(this.ws.batchHost, b);
      if (!r.ok) {
        if (r.kind === "refused") {
          const why =
            r.why === "changed"
              ? `“${r.note}” changed since the rename`
              : r.why === "taken"
                ? `“${r.note}” already exists again, so the note cannot go back there`
                : `“${r.note}” could not be checked (${r.detail ?? "error"})`;
          this.showNotice(`Not undone: ${why}. Nothing was changed.`, b);
        } else if (r.kind === "rolledBack") {
          this.showNotice(`Not undone: “${r.note}” could not be written (${r.detail}). Every note is as it was before Undo.`, b);
        } else {
          this.showNotice(`Partly undone: “${r.note}” could not be written (${r.detail}), and putting back ${r.left.map((n) => `“${n}”`).join(", ")} failed too. Undo again to finish.`, b);
        }
        return;
      }
      this.moved(b.library, b.to, b.library, b.from);
      await this.ws.retarget(b.library, b.to, b.library, b.from);
      this.setSelected(sidebarKey(b.library, b.from));
      this.notice = null;
      this.emit();
    } catch (e) {
      this.showNotice(`Not undone: ${errText(e)}`, b);
    }
  }

  // ---- T6: the Tags list ---------------------------------------------------------------------------------------
  toggleTags() {
    this.tagsOpen = !this.tagsOpen;
    try {
      storage()?.setItem(TAGS_KEY, this.tagsOpen ? "open" : "closed");
    } catch {
      /* private mode: the choice lasts for this session */
    }
    this.emit();
  }
  isTagOpen(tag: string): boolean {
    return this.tagOpen.has(tag);
  }
  toggleTagOpen(tag: string) {
    if (this.tagOpen.has(tag)) this.tagOpen.delete(tag);
    else this.tagOpen.add(tag);
    this.emit();
  }
  /** A click on a tag (T7): the Search panel opens with that tag as its filter. */
  clickTag(tag: string) {
    this.search?.openTag(tag);
  }
  /** The note's own tag chip (right sidebar): the same. */
  filterTag(tag: string) {
    this.search?.openTag(tag);
  }

  // ---- libraries and the lazy tree -----------------------------------------------------------------------------
  /** Called on every render of the shell: picks up new library lists (and status changes) from the workspace. */
  sync() {
    const libs = this.ws.libraries;
    if (libs === this.lastLibs) return;
    this.lastLibs = libs;
    this.gone.clear();
    // A library that left the list takes its retries with it.
    for (const [k, f] of this.failing) {
      if (!libs.some((l) => l.id === splitSidebarKey(k).library)) {
        clearTimeout(f.timer);
        this.failing.delete(k);
      }
    }
    let changed = false;
    for (const l of libs) {
      if (!this.mem.known.includes(l.id)) {
        // A device's first view of a library: its root starts open (groups and libraries start open, contract).
        this.mem.known.push(l.id);
        this.expandedSet.add(sidebarKey(l.id, ""));
        changed = true;
      }
      const before = this.lastStatus.get(l.id);
      this.lastStatus.set(l.id, l.status);
      // Back online: what was listed is listed again (the host may have changed meanwhile).
      if (before !== undefined && before !== l.status && l.reachable) for (const k of this.folders.keys()) if (splitSidebarKey(k).library === l.id) this.relist(l.id, splitSidebarKey(k).path);
    }
    if (changed) this.persist();
    this.ensure();
  }

  /** The shell's effect: the instance on screen lists from now on; the cleanup stops its retries. */
  attach(): () => void {
    this.live = true;
    this.ensure();
    return () => {
      this.live = false;
      for (const f of this.failing.values()) clearTimeout(f.timer);
      this.failing.clear();
    };
  }

  /** List every expanded folder that is visible and not listed yet. */
  private ensure() {
    if (!this.live) return;
    for (const l of this.ws.libraries) {
      // T8: an offline Shared library with notes in this PC's cache is listed from the cache (the main process answers).
      const cachedOffline = l.scope === "shared" && l.status === "offline" && l.notes.length > 0;
      if ((!l.reachable && !cachedOffline) || !this.expandedSet.has(l.scope === "shared" ? GROUP_SHARED : GROUP_LOCAL) || !this.expandedSet.has(sidebarKey(l.id, ""))) continue;
      const walk = (folder: string) => {
        const items = this.folders.get(sidebarKey(l.id, folder));
        if (!items) {
          // A failing folder is asked again by its own timer, a gone one not at all.
          if (this.failing.has(sidebarKey(l.id, folder)) || this.gone.has(sidebarKey(l.id, folder))) return;
          this.relist(l.id, folder);
          return;
        }
        for (const it of items) if (it.kind === "folder" && !it.unsupported && this.expandedSet.has(sidebarKey(l.id, it.path))) walk(it.path);
      };
      walk("");
    }
  }

  /** (Re)list one folder from the store. Errors keep what was listed (offline, A). */
  private relist(library: string, folder: string) {
    if (!this.live) return;
    const key = sidebarKey(library, folder);
    if (this.loading.has(key)) {
      this.loading.set(key, true);
      return;
    }
    this.loading.set(key, false);
    void (async () => {
      let failed = false;
      try {
        const entries = await this.platform.store.list(library, folder);
        const items: TreeItem[] = entries
          .filter((e) => (e.kind === "dir" ? !/\.assets$/i.test(e.name) : showsFile(e)))
          .sort(compareItems)
          .map((e) => ({ name: e.name, path: e.path, kind: e.kind === "dir" ? ("folder" as const) : ("note" as const), unsupported: !!e.unsupported }));
        this.folders.set(key, items);
        const f = this.failing.get(key);
        if (f) {
          clearTimeout(f.timer);
          this.failing.delete(key);
        }
        if (folder === "" && !this.mem.seen.includes(library)) {
          // First listing of this library on this device: its top-level folders start open (A, ISSUES 37).
          this.mem.seen.push(library);
          for (const it of items) if (it.kind === "folder" && !it.unsupported) this.expandedSet.add(sidebarKey(library, it.path));
          this.persist();
        }
      } catch (e) {
        if (codeOf(e) === "not-found" && folder) {
          this.folders.delete(key);
          this.gone.add(key);
        } else {
          failed = true;
          this.listFailed(library, folder);
        }
      } finally {
        const again = this.loading.get(key);
        this.loading.delete(key);
        // After a failure the backoff's timer asks again, not a call that came in meanwhile (no tight loop).
        if (again && !failed) this.relist(library, folder);
      }
      this.ensure();
      this.emit();
    })();
  }

  /** A listing failed: the next try comes after the backoff's next step (the wait only grows), by itself. */
  private listFailed(library: string, folder: string) {
    const key = sidebarKey(library, folder);
    const f = this.failing.get(key) ?? { count: 0, timer: undefined };
    clearTimeout(f.timer);
    const wait = LIST_RETRY_MS[Math.min(f.count, LIST_RETRY_MS.length - 1)];
    f.count++;
    f.timer = setTimeout(() => {
      f.timer = undefined;
      const l = this.ws.libraries.find((x) => x.id === library);
      // Gone, or not reachable now (its own status line says so): the retry ends; ensure() lists it when it is back.
      if (!l || (!l.reachable && !(l.scope === "shared" && l.status === "offline" && l.notes.length > 0))) {
        this.failing.delete(key);
        this.emit();
        return;
      }
      this.relist(library, folder);
    }, wait);
    this.failing.set(key, f);
  }
  /** Review r1 should-fix 2: the library has a folder whose listing is failing (the row says "Could not list <library>"). */
  listError(library: string): boolean {
    for (const k of this.failing.keys()) if (splitSidebarKey(k).library === library) return true;
    return false;
  }

  /** Re-list the listed folders on the way to `path` (a file or folder that came, went or changed). */
  private relistAround(library: string, path: string) {
    const parts = path.split("/");
    for (let i = 0; i < parts.length; i++) {
      const folder = parts.slice(0, i).join("/");
      if (this.folders.has(sidebarKey(library, folder))) this.relist(library, folder);
    }
  }
  private onExternal(library: string, e: StoreWatchEvent) {
    // A "change" of a path the tree does not show yet is a create the watcher folded into a change (a delete and a
    // re-create within its debounce): listed again too.
    if (e.type === "change" && this.folders.get(sidebarKey(library, dirOf(e.path)))?.some((it) => it.path === e.path)) return;
    this.relistAround(library, e.path);
  }

  // ---- clicks and keys -----------------------------------------------------------------------------------------
  toggle(key: string) {
    if (this.expandedSet.has(key)) this.expandedSet.delete(key);
    else this.expandedSet.add(key);
    this.persist();
    this.ensure();
    this.emit();
  }
  clickLibrary(id: string) {
    this.setSelected(sidebarKey(id, ""));
    this.toggle(sidebarKey(id, ""));
  }
  clickItem(library: string, it: TreeItem) {
    if (it.unsupported) {
      this.showNotice(`“${it.name}” has a name Distill cannot open (a “:” or a dot or space at the end). Rename it in another program.`);
      return;
    }
    const key = sidebarKey(library, it.path);
    this.setSelected(key);
    if (it.kind === "folder") {
      this.toggle(key);
      return;
    }
    this.touchRecent(key);
    void this.ws.open(library, it.path);
  }
  /** A Recent or Pinned row: a note opens; a folder is revealed (its parents open) and selected. */
  openKey(key: string) {
    const { library, path } = splitSidebarKey(key);
    const l = this.library(library);
    if (!l) return;
    if (isNotePath(path)) {
      this.setSelected(key);
      this.touchRecent(key);
      void this.ws.open(library, path);
      return;
    }
    this.reveal(library, path, true);
    this.setSelected(key);
    this.emit();
  }
  /** Open the group, the library and every folder down to `path` (and `path` itself when `self`). */
  private reveal(library: string, path: string, self: boolean) {
    const l = this.library(library);
    if (!l) return;
    this.expandedSet.add(l.scope === "shared" ? GROUP_SHARED : GROUP_LOCAL);
    this.expandedSet.add(sidebarKey(library, ""));
    const parts = path ? path.split("/") : [];
    for (let i = 1; i <= parts.length - (self ? 0 : 1); i++) this.expandedSet.add(sidebarKey(library, parts.slice(0, i).join("/")));
    this.persist();
    this.ensure();
  }
  /** Ctrl+K and the Quick open button (T7). */
  quickOpen() {
    this.search?.openPalette();
  }
  /** Ctrl+Shift+F opens the Search panel (T7); the Search button toggles it. */
  openSearch() {
    this.search?.openPanel();
  }
  toggleSearch() {
    this.search?.togglePanel();
  }
  /** T7, Quick open's Create note: where New note would put it (the selected folder, else the default library). */
  createTarget(): CreateTarget | null {
    const sel = this.mem.selected ? splitSidebarKey(this.mem.selected) : null;
    const selLib = sel ? this.library(sel.library) : undefined;
    if (sel && selLib?.reachable) return { library: selLib.id, folder: isNotePath(sel.path) ? dirOf(sel.path) : sel.path };
    const libs = this.ws.libraries;
    // T14: default scope Local sends it to the first reachable Local library, no notice (A).
    const localFirst = this.ws.defaultScope === "local" ? libs.find((l) => l.scope === "local" && l.reachable) : undefined;
    if (localFirst) return { library: localFirst.id, folder: "" };
    const shared = libs.find((l) => l.scope === "shared" && l.reachable);
    if (shared) return { library: shared.id, folder: "" };
    const local = libs.find((l) => l.scope === "local" && l.reachable);
    if (!local) return null;
    const s = libs.filter((l) => l.scope === "shared");
    const why = s.length === 0 ? "No Netting host or Shared library" : s.some((l) => l.status === "unauthorized") ? "Sign in again to the Netting host" : s.some((l) => l.status === "offline") ? "Netting host offline" : "No Netting host";
    return { library: local.id, folder: "", notice: `${why}: the new note goes to ${local.name} (Local).` };
  }
  /** T7: a one-line notice in the sidebar (the search's own messages). */
  say(text: string) {
    this.showNotice(text);
  }

  // ---- New note ------------------------------------------------------------------------------------------------
  /**
   * Button, Ctrl+N, New tab: in the selected folder (or the selected note's folder) if its library can take a note;
   * else the first reachable Shared library's root (O3); else the first Local library's root with a one-line notice (A). T14: with
   * the default scope Local, the first reachable Local library's root, no notice (A).
   */
  newNote() {
    const sel = this.mem.selected ? splitSidebarKey(this.mem.selected) : null;
    const selLib = sel ? this.library(sel.library) : undefined;
    if (sel && selLib?.reachable) {
      this.ws.newNote({ library: selLib.id, folder: isNotePath(sel.path) ? dirOf(sel.path) : sel.path });
      return;
    }
    this.newNoteIn(null);
  }
  /** New note in a given place (context menu), or by the default rule when `at` is null. */
  newNoteIn(at: { library: string; folder: string } | null) {
    if (at) {
      const l = this.library(at.library);
      if (l?.reachable) {
        if (at.folder) this.setSelected(sidebarKey(at.library, at.folder));
        this.ws.newNote(at);
        return;
      }
      if (l) this.showNotice(this.unreachableText(l, "A new note cannot go there"));
      return;
    }
    const libs = this.ws.libraries;
    // T14: default scope Local sends it to the first reachable Local library, no notice (A).
    const localFirst = this.ws.defaultScope === "local" ? libs.find((l) => l.scope === "local" && l.reachable) : undefined;
    if (localFirst) {
      this.ws.newNote({ library: localFirst.id, folder: "" });
      return;
    }
    const shared = libs.find((l) => l.scope === "shared" && l.reachable);
    if (shared) {
      this.ws.newNote({ library: shared.id, folder: "" });
      return;
    }
    const local = libs.find((l) => l.scope === "local" && l.reachable);
    if (local) {
      const s = libs.filter((l) => l.scope === "shared");
      const why = s.length === 0 ? "No Netting host or Shared library" : s.some((l) => l.status === "unauthorized") ? "Sign in again to the Netting host" : s.some((l) => l.status === "offline") ? "Netting host offline" : "No Netting host";
      this.showNotice(`${why}: the new note goes to ${local.name} (Local).`);
    }
    this.ws.newNote({ library: local?.id ?? null, folder: "" });
  }
  private unreachableText(l: LibraryView, what: string): string {
    return unreachableText(l, what);
  }

  // ---- context menu --------------------------------------------------------------------------------------------
  openMenu(x: number, y: number, target: MenuTarget) {
    this.menu = { x, y, target };
    this.emit();
  }
  closeMenu() {
    if (!this.menu) return;
    this.menu = null;
    this.emit();
  }
  /** The menu's items for a target, in order (contract: exact names). */
  menuItems(t: MenuTarget): string[] {
    if (t.kind === "library") return ["New note", "New folder"];
    const pin = this.mem.pinned.includes(sidebarKey(t.library, t.path)) ? "Unpin" : "Pin";
    // T9 (A): a folder offers Reveal in Jolt only while the Netting Agent answers; a note always does (T4's list).
    if (t.kind === "folder") return this.integrations?.agent() ? ["New note", "New folder", pin, "Reveal in Jolt"] : ["New note", "New folder", pin];
    const l = this.library(t.library);
    return ["New note", "Rename", "Delete", pin, l?.scope === "shared" ? "Make local" : "Share", "Reveal in Jolt"];
  }
  runMenu(item: string) {
    const t = this.menu?.target;
    this.menu = null;
    this.emit();
    if (!t) return;
    const folder = t.kind === "note" ? dirOf(t.path) : t.path;
    switch (item) {
      case "New note":
        this.newNoteIn({ library: t.library, folder });
        break;
      case "New folder":
        this.startNewFolder(t.library, folder);
        break;
      case "Rename":
        this.startRename(t.library, t.path);
        break;
      case "Delete":
        void this.deleteNote(t.library, t.path);
        break;
      case "Pin":
      case "Unpin":
        this.togglePin(sidebarKey(t.library, t.path));
        break;
      case "Share":
      case "Make local": {
        const from = this.library(t.library);
        const to = this.ws.libraries.find((l) => l.reachable && from && l.scope !== from.scope);
        if (!from || !to) {
          this.showNotice(item === "Share" ? "No reachable Shared library to share to." : "No Local library to make it local in.");
          break;
        }
        this.askTransfer(t.library, t.path, to.id, "");
        break;
      }
      case "Reveal in Jolt":
        if (this.integrations) this.integrations.reveal(t.library, t.path);
        else this.showNotice("Reveal in Jolt needs the Netting Agent, which is not running on this PC.");
        break;
    }
  }
  togglePin(key: string) {
    this.mem.pinned = this.mem.pinned.includes(key) ? this.mem.pinned.filter((k) => k !== key) : [...this.mem.pinned, key];
    this.persist();
    this.emit();
  }

  // ---- inline input: rename and New folder ---------------------------------------------------------------------
  startRename(library: string, path: string) {
    this.editing = { kind: "rename", library, path };
    this.emit();
  }
  startNewFolder(library: string, parent: string) {
    this.reveal(library, parent, true);
    this.editing = { kind: "new-folder", library, parent };
    this.emit();
  }
  cancelEdit() {
    if (!this.editing) return;
    this.editing = null;
    this.emit();
  }
  async commitEdit(value: string) {
    const e = this.editing;
    this.editing = null;
    this.emit();
    if (!e) return;
    const name = value.trim();
    if (!name) return;
    if (/[\\/]/.test(name)) {
      this.showNotice(`“${name}” cannot hold a / or \\.`);
      return;
    }
    if (e.kind === "rename") await this.renameNote(e.library, e.path, name);
    else await this.makeFolder(e.library, e.parent, name);
  }
  private placeName(library: string, folder: string): string {
    const l = this.library(library);
    return `${l?.name ?? library}${folder ? ` › ${folder}` : ""}`;
  }
  private refusal(e: unknown, what: string, name: string, library: string, folder: string): string {
    const code = codeOf(e);
    if (code === "exists") return `${what}: “${name}” already exists in ${this.placeName(library, folder)}.`;
    if (code === "offline") return `${what}: the Netting host is offline.`;
    if (code === "unauthorized") return `${what}: sign in again to the Netting host.`;
    if (code === "bad-path") return `${what}: “${name}” is not a name Distill can use.`;
    return `${what}: ${errText(e)}`;
  }
  async renameNote(library: string, path: string, stem: string) {
    const newName = `${stem}.md`;
    if (newName === baseNameOf(path)) return;
    try {
      await this.ws.flushNote(library, path);
      const r = await renameWithLinks(this.ws.batchHost, library, path, () => this.platform.store.rename(library, path, newName));
      const to = r.path;
      this.moved(library, path, library, to);
      await this.ws.retarget(library, path, library, to);
      this.setSelected(sidebarKey(library, to));
      this.linksNotice(r);
    } catch (e) {
      this.showNotice(this.refusal(e, "Not renamed", newName, library, dirOf(path)));
    }
    this.emit();
  }
  private async makeFolder(library: string, parent: string, name: string) {
    const path = joinPath(parent, name);
    try {
      await this.platform.store.mkdir(library, path);
      this.relist(library, parent);
      this.setSelected(sidebarKey(library, path));
    } catch (e) {
      this.showNotice(this.refusal(e, "No folder made", name, library, parent));
    }
    this.emit();
  }

  /** A note's keys (Recent, Pinned, selected) follow it to its new place; its folders are listed again. */
  private moved(fromLib: string, from: string, toLib: string, to: string) {
    const a = sidebarKey(fromLib, from);
    const b = sidebarKey(toLib, to);
    this.mem.recent = this.mem.recent.map((k) => rekey(k, a, b));
    this.mem.pinned = this.mem.pinned.map((k) => rekey(k, a, b));
    if (this.mem.selected) this.mem.selected = rekey(this.mem.selected, a, b);
    this.persist();
    this.relist(fromLib, dirOf(from));
    this.reveal(toLib, dirOf(to), true);
    this.relist(toLib, dirOf(to));
  }
  private forget(library: string, path: string) {
    const k = sidebarKey(library, path);
    this.mem.recent = this.mem.recent.filter((x) => x !== k);
    this.mem.pinned = this.mem.pinned.filter((x) => x !== k);
    if (this.mem.selected === k) this.mem.selected = null;
    this.persist();
  }

  // ---- delete, trash -------------------------------------------------------------------------------------------
  async deleteNote(library: string, path: string) {
    const l = this.library(library);
    if (!l) return;
    if (!l.reachable) {
      this.showNotice(this.unreachableText(l, `“${noteStem(path)}” was not deleted`));
      return;
    }
    try {
      // The open tab's last keystrokes go into the trashed copy (review r1 should-fix 5); a tab that cannot be saved stops
      // the delete (A).
      await this.ws.flushNote(library, path);
    } catch (e) {
      this.showNotice(`“${noteStem(path)}” was not deleted: its open tab could not be saved (${errText(e)}).`);
      this.emit();
      return;
    }
    try {
      await this.platform.store.delete(library, path);
      this.ws.dropNote(library, path);
      this.forget(library, path);
      this.relist(library, dirOf(path));
      void this.ws.refreshLibraries();
    } catch (e) {
      this.showNotice(this.refusal(e, "Not deleted", baseNameOf(path), library, dirOf(path)));
    }
    this.emit();
  }
  async openTrash() {
    this.trash = { rows: [], status: null };
    this.emit();
    await this.loadTrash();
  }
  closeTrash() {
    this.trash = null;
    this.emit();
  }
  private async loadTrash() {
    const rows: TrashRow[] = [];
    for (const l of this.ws.libraries.filter((x) => x.reachable)) {
      try {
        for (const t of await this.platform.store.listTrash(l.id))
          rows.push({ library: l.id, libraryName: l.name, trashPath: t.trashPath, originalPath: t.originalPath, deletedAt: t.deletedAt, canPurge: l.scope === "local" });
      } catch {
        /* that library's trash is not listed now */
      }
    }
    rows.sort((a, b) => (a.deletedAt === b.deletedAt ? (a.trashPath < b.trashPath ? -1 : 1) : a.deletedAt < b.deletedAt ? 1 : -1));
    if (this.trash) this.trash = { ...this.trash, rows };
    this.emit();
  }
  async restore(row: TrashRow) {
    try {
      const { path } = await this.platform.store.restore(row.library, row.trashPath);
      if (this.trash) this.trash.status = null;
      this.reveal(row.library, dirOf(path), true);
      this.relistAround(row.library, path);
      this.relist(row.library, dirOf(path));
      await this.ws.refreshLibraries();
    } catch (e) {
      const name = noteStem(row.originalPath);
      const text = codeOf(e) === "exists" ? `“${name}” was not restored: a note already exists at ${row.originalPath}. Nothing was lost.` : `“${name}” was not restored: ${errText(e)}`;
      if (this.trash) this.trash.status = text;
      else this.showNotice(text);
    }
    await this.loadTrash();
  }
  askPurge(row: TrashRow) {
    this.confirm = {
      title: `Delete forever: “${noteStem(row.originalPath)}”?`,
      text: `The trash copy in ${row.libraryName} and its attachments are removed for good. This cannot be undone.`,
      ok: "Delete forever",
      run: async () => {
        try {
          await this.platform.store.purge(row.library, row.trashPath);
        } catch (e) {
          if (this.trash) this.trash.status = `Not deleted: ${errText(e)}`;
        }
        await this.loadTrash();
      },
    };
    this.emit();
  }

  // ---- confirm -------------------------------------------------------------------------------------------------
  cancelConfirm() {
    this.confirm = null;
    this.emit();
  }
  async acceptConfirm() {
    const c = this.confirm;
    this.confirm = null;
    this.emit();
    if (c) await c.run();
  }
  /** Escape: the topmost of confirm, menu, trash closes. */
  escape(): boolean {
    if (this.confirm) this.cancelConfirm();
    else if (this.menu) this.closeMenu();
    else if (this.trash) this.closeTrash();
    else return false;
    return true;
  }

  // ---- drag, move, Share / Make local --------------------------------------------------------------------------
  startDrag(library: string, path: string) {
    this.pressed = null;
    this.drag = { library, path };
  }
  /** A mouse press on a note row (the start of a drag if the browser starts one). */
  press(library: string, path: string, x: number, y: number) {
    this.pressed = { library, path, x, y };
  }
  release() {
    this.pressed = null;
  }
  /**
   * A mouseup over a drop target: true (and the press becomes the drag) when a note was pressed, the pointer moved at
   * least `PRESS_MOVE` px, and no native drag started, so the drop does not depend on the browser starting one.
   */
  pressedDrop(x: number, y: number): boolean {
    const p = this.pressed;
    this.pressed = null;
    if (!p || this.drag || Math.hypot(x - p.x, y - p.y) < PRESS_MOVE) return false;
    this.drag = { library: p.library, path: p.path };
    return true;
  }
  endDrag() {
    this.drag = null;
    if (this.dropTarget !== null) {
      this.dropTarget = null;
      this.emit();
    }
  }
  setDropTarget(key: string | null) {
    if (this.dropTarget === key) return;
    this.dropTarget = key;
    this.emit();
  }
  /** A note dropped on a folder or a library header: a move in its library, else Share / Make local (asks first). */
  async drop(library: string, folder: string) {
    const d = this.drag;
    this.endDrag();
    if (!d) return;
    if (d.library === library) {
      await this.moveNote(d.library, d.path, folder);
      return;
    }
    this.askTransfer(d.library, d.path, library, folder);
  }
  async moveNote(library: string, path: string, folder: string) {
    const to = joinPath(folder, baseNameOf(path));
    if (to === path) return;
    const l = this.library(library);
    if (l && !l.reachable) {
      this.showNotice(this.unreachableText(l, `“${noteStem(path)}” was not moved`));
      return;
    }
    try {
      await this.ws.flushNote(library, path);
      const r = await renameWithLinks(this.ws.batchHost, library, path, () => this.platform.store.move(library, path, to));
      this.moved(library, path, library, r.path);
      await this.ws.retarget(library, path, library, r.path);
      this.linksNotice(r);
    } catch (e) {
      this.showNotice(this.refusal(e, "Not moved", baseNameOf(path), library, folder));
    }
    this.emit();
  }
  /** The question for Share / Make local (and a move between two libraries of one scope, A), naming both places. */
  askTransfer(fromLib: string, path: string, toLib: string, folder: string) {
    const a = this.library(fromLib);
    const b = this.library(toLib);
    if (!a || !b) return;
    for (const l of [a, b]) {
      if (!l.reachable) {
        this.showNotice(this.unreachableText(l, `“${noteStem(path)}” was not moved`));
        return;
      }
    }
    const verb = a.scope === b.scope ? "Move" : b.scope === "shared" ? "Share" : "Make local";
    const name = noteStem(path);
    const src = `${a.name} (${scopeName(a)})${dirOf(path) ? `, folder ${dirOf(path)}` : ""}`;
    const dst = `${b.name} (${scopeName(b)})${folder ? `, folder ${folder}` : ""}`;
    this.confirm = {
      title: `${verb}: “${name}”?`,
      text: `“${name}” moves from ${src} to ${dst}. Its attachments (.assets) go with it.${b.scope === "shared" && a.scope === "local" ? " Everyone with access to the Shared library can open it." : ""}`,
      ok: verb,
      run: () => this.transfer(fromLib, path, toLib, folder),
    };
    this.emit();
  }
  private async transfer(fromLib: string, path: string, toLib: string, folder: string) {
    const to = joinPath(folder, baseNameOf(path));
    try {
      await this.ws.flushNote(fromLib, path);
      const r = await this.platform.store.transfer(fromLib, path, toLib, to);
      this.moved(fromLib, path, toLib, r.path);
      await this.ws.retarget(fromLib, path, toLib, r.path);
    } catch (e) {
      this.showNotice(this.transferRefusal(e, path, toLib, folder));
    }
    this.emit();
  }
  /** The notice for a refused Share / Make local: it names what stopped it (the note, its attachments, a change). */
  private transferRefusal(e: unknown, path: string, toLib: string, folder: string): string {
    const code = codeOf(e);
    const detail = errText(e).slice(code.length + 1).trim();
    const name = noteStem(path);
    const assets = `${name}.assets`;
    if (code === "exists" && /\.assets$/i.test(detail))
      return `Not moved: the attachments folder “${assets}” already exists in ${this.placeName(toLib, folder)} with other files. Nothing was changed.`;
    if (code === "bad-path" && /\.assets(\/|:|$)/i.test(detail))
      return `Not moved: the attachments (${assets}) of “${name}” hold something Distill cannot copy (${detail.replace(/^.*?: /, "")}). Nothing was changed.`;
    if (code === "invalid" && /changed/i.test(detail)) return `Not moved: “${name}” changed while it was being copied. Nothing was moved; Share or Make local again.`;
    if (code === "invalid" && /does not match/i.test(detail)) return `Not moved: the copy of “${name}” did not read back the same. Nothing was moved.`;
    return this.refusal(e, "Not moved", baseNameOf(path), toLib, folder);
  }
}
