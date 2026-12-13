// SPDX-License-Identifier: AGPL-3.0-only
// The open notes (T5): tabs, one CodeMirror view for the active tab, autosave through the store, attachments, the file
// name that follows the title, and external changes. Not React: the shell subscribes and re-renders on `emit`.
import { history, historyKeymap, defaultKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { Compartment, EditorSelection, EditorState, Facet, StateEffect, StateField, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import { fileNameFor, parseNote, titleOf, type Note } from "../model";
import type { LibraryView, Platform, StoreWatchEvent } from "../platform/types";
import { assetEmbed, assetFileName, assetsFolderOf, pasteImageName } from "./assets";
import { createAutosave, type Autosave } from "./autosave";
import { editorContext, isImageTarget, livePreview, revealed, sourceView, type EditorContext } from "./livePreview";
import { obsidianMarkdown } from "./markdownExt";
import { prepareSave } from "./save";

export type TabView = "live" | "source";

export interface Tab {
  id: string;
  library: string | null;
  path: string | null;
  /** The file's bytes as last read or written; null = never saved. */
  bytes: Uint8Array | null;
  rev: string | null;
  /** The note as read (front matter for the title); null for a new note. */
  note: Note | null;
  /** The editor's text now (the body, no front matter). */
  text: string;
  view: TabView;
  autosave: Autosave;
  state: EditorState;
  /** Changed on disk while dirty, or a write came back `conflict` (until T8: the banner). */
  conflict: boolean;
  /** The title when opened or first saved: the rename question is asked only when the title moves away from it. */
  baseTitle: string;
  /** Titles the user answered "Keep file name" for. */
  declined: Set<string>;
  /** The title the rename question is asked for, or null. */
  renameAsk: string | null;
  error: string | null;
}

export interface TabInfo { id: string; path: string | null; title: string; dirty: boolean; view: TabView }

const tabId = Facet.define<string, string>({ combine: (v) => v[0] ?? "" });
const viewMode = new Compartment();
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown) => errText(e).split(":")[0];
const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

/** Positions waiting for an async insert (a pasted image), mapped through every change. */
const addPending = StateEffect.define<{ key: number; pos: number }>();
const dropPending = StateEffect.define<number>();
const pendingField = StateField.define<Map<number, number>>({
  create: () => new Map(),
  update(value, tr) {
    let next = value;
    if (tr.docChanged && value.size) {
      next = new Map();
      for (const [k, p] of value) next.set(k, tr.changes.mapPos(p, 1));
    }
    for (const e of tr.effects) {
      if (e.is(addPending)) (next = new Map(next)).set(e.value.key, e.value.pos);
      if (e.is(dropPending)) (next = new Map(next)).delete(e.value);
    }
    return next;
  },
});

export class Workspace {
  tabs: Tab[] = [];
  activeId: string | null = null;
  libraries: LibraryView[] = [];
  lastSavedAt: string | null = null;
  notice: { kind: "split" | "info"; text: string } | null = null;
  private closed: { library: string; path: string; view: TabView }[] = [];
  private listeners = new Set<() => void>();
  private view: EditorView | null = null;
  private seq = 0;
  private pendingSeq = 0;
  private watched = new Map<string, () => void>();
  private fileUrls = new Map<string, string>();
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  version = 0;

  constructor(private platform: Platform, private enabled: boolean) {}

  // ---- subscription --------------------------------------------------------------------------------------------
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  // ---- libraries -----------------------------------------------------------------------------------------------
  async refreshLibraries(): Promise<void> {
    if (!this.enabled) return;
    try {
      this.libraries = await this.platform.libraries();
    } catch {
      this.libraries = [];
    }
    for (const l of this.libraries) {
      if (l.scope !== "local" || !l.reachable || this.watched.has(l.id)) continue;
      try {
        this.watched.set(l.id, this.platform.watch(l.id, (e) => void this.onExternal(l.id, e)));
      } catch {
        /* no watcher on this platform */
      }
    }
    this.emit();
  }
  private defaultLibrary(): string | null {
    return this.libraries.find((l) => l.reachable && l.scope === "local")?.id ?? this.libraries.find((l) => l.reachable)?.id ?? null;
  }
  /** A `[[link]]` target by file name (T6 does aliases and headings): the note path in the library, or null. */
  resolveNote(library: string | null, target: string): string | null {
    const lib = this.libraries.find((l) => l.id === library);
    if (!lib) return null;
    const want = target.replace(/\.md$/i, "").toLowerCase();
    if (want.includes("/")) return lib.notes.find((p) => p.replace(/\.md$/i, "").toLowerCase() === want) ?? lib.notes.find((p) => p.replace(/\.md$/i, "").toLowerCase().endsWith("/" + want)) ?? null;
    return lib.notes.find((p) => baseName(p).replace(/\.md$/i, "").toLowerCase() === want) ?? null;
  }

  // ---- tabs ----------------------------------------------------------------------------------------------------
  get active(): Tab | null {
    return this.tabs.find((t) => t.id === this.activeId) ?? null;
  }
  titleOf(tab: Tab): string {
    const note: Note = tab.note ? { ...tab.note, body: tab.text } : { raw: new Uint8Array(), frontMatter: null, body: tab.text, id: null, ai: "manual", issues: [] };
    return titleOf(note, tab.path ? baseName(tab.path) : "Untitled.md");
  }
  info(): { tabs: TabInfo[]; activeTab: string | null; lastSavedAt: string | null } {
    return {
      tabs: this.tabs.map((t) => ({ id: t.id, path: t.path, title: this.titleOf(t), dirty: t.autosave.dirty, view: t.view })),
      activeTab: this.activeId,
      lastSavedAt: this.lastSavedAt,
    };
  }

  private makeTab(init: { library: string | null; path: string | null; bytes: Uint8Array | null; rev: string | null; view?: TabView }): Tab {
    const note = init.bytes ? parseNote(init.bytes) : null;
    const text = note ? note.body : "";
    const id = `tab-${++this.seq}`;
    const tab = {
      id,
      library: init.library,
      path: init.path,
      bytes: init.bytes,
      rev: init.rev,
      note,
      text,
      view: init.view ?? "live",
      conflict: false,
      declined: new Set<string>(),
      renameAsk: null,
      error: null,
    } as unknown as Tab;
    tab.autosave = createAutosave({ initial: text, save: (t) => this.save(tab, t), onState: () => this.emit() });
    tab.state = this.makeState(tab, text);
    tab.baseTitle = this.titleOf(tab);
    return tab;
  }

  private makeState(tab: Tab, text: string): EditorState {
    const ctx: EditorContext = {
      loadFile: (target) => this.loadFile(tab, target),
      loadNote: (target) => this.loadNote(tab, target),
      openLink: (target, split) => this.openLink(tab, target, split),
    };
    const ext: Extension[] = [
      tabId.of(tab.id),
      editorContext.of(ctx),
      pendingField,
      revealed,
      history(),
      drawSelection(),
      EditorView.lineWrapping,
      markdown({ base: markdownLanguage, extensions: [obsidianMarkdown], addKeymap: false }),
      keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.contentAttributes.of({ "data-testid": "editor", "aria-label": "Note text", spellcheck: "true" }),
      viewMode.of(tab.view === "live" ? livePreview : sourceView),
      EditorView.updateListener.of((u) => {
        if (!u.docChanged && !u.selectionSet && !u.transactions.some((tr) => tr.reconfigured)) return;
        const t = this.tabs.find((x) => x.id === u.state.facet(tabId));
        if (!t) return;
        t.state = u.state;
        if (u.docChanged) this.change(t, u.state.doc.toString());
      }),
      EditorView.domEventHandlers({
        paste: (e) => this.onPaste(tab, e),
        drop: (e, view) => this.onDrop(tab, e, view),
        dragover: (e) => {
          if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
            e.preventDefault();
            return true;
          }
          return false;
        },
      }),
    ];
    if (text.includes("\r\n")) ext.push(EditorState.lineSeparator.of("\r\n"));
    return EditorState.create({ doc: text, extensions: ext });
  }

  private add(tab: Tab) {
    this.tabs.push(tab);
    this.activate(tab.id);
  }

  /** Ctrl+N and the New tab button: an untitled note in the first reachable library's root (A). */
  newNote() {
    this.add(this.makeTab({ library: this.defaultLibrary(), path: null, bytes: null, rev: null }));
  }

  /** Open a note, or focus its tab if it is open (A). Opening reads, never writes. */
  async open(library: string, path: string, view?: TabView): Promise<void> {
    const open = this.tabs.find((t) => t.library === library && t.path === path);
    if (open) {
      this.activate(open.id);
      return;
    }
    try {
      const { bytes, rev } = await this.platform.store.read(library, path);
      const again = this.tabs.find((t) => t.library === library && t.path === path);
      if (again) return this.activate(again.id);
      this.add(this.makeTab({ library, path, bytes, rev, view }));
    } catch (e) {
      this.showNotice("info", `Could not open ${path}: ${errText(e)}`);
    }
  }

  activate(id: string) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    const prev = this.active;
    if (prev && this.view && prev.id !== id) prev.state = this.view.state;
    this.activeId = id;
    if (this.view && this.view.state !== tab.state) this.view.setState(tab.state);
    this.emit();
    this.focusSoon();
  }
  private focusSoon() {
    const v = this.view;
    if (v) v.focus();
    queueMicrotask(() => this.view?.focus());
  }

  close(id: string) {
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const tab = this.tabs[i];
    if (this.view && this.activeId === id) tab.state = this.view.state;
    this.tabs.splice(i, 1);
    const hadPath = tab.path !== null;
    if (tab.library && tab.path) this.closed.push({ library: tab.library, path: tab.path, view: tab.view });
    // Unsaved text is saved first (flush), then the tab's timers are dropped. A new note saved by this flush can be reopened too.
    void tab.autosave
      .flush()
      .catch(() => undefined)
      .finally(() => {
        tab.autosave.dispose();
        if (!hadPath && tab.library && tab.path) this.closed.push({ library: tab.library, path: tab.path, view: tab.view });
      });
    if (this.activeId === id) {
      const next = this.tabs[i] ?? this.tabs[i - 1] ?? null;
      this.activeId = null;
      if (next) this.activate(next.id);
    }
    this.emit();
  }

  /** Ctrl+Shift+T: the last closed tab (a stack). */
  async reopen() {
    while (this.closed.length) {
      const c = this.closed.pop()!;
      if (this.tabs.some((t) => t.library === c.library && t.path === c.path)) continue;
      await this.open(c.library, c.path, c.view);
      return;
    }
  }

  cycle(step: 1 | -1) {
    if (!this.tabs.length) return;
    const i = this.tabs.findIndex((t) => t.id === this.activeId);
    const next = this.tabs[(i + step + this.tabs.length) % this.tabs.length];
    this.activate(next.id);
  }

  toggleView(id = this.activeId) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    tab.view = tab.view === "live" ? "source" : "live";
    const effects = viewMode.reconfigure(tab.view === "live" ? livePreview : sourceView);
    if (this.view && this.activeId === tab.id) this.view.dispatch({ effects });
    else tab.state = tab.state.update({ effects }).state;
    this.emit();
    if (this.activeId === tab.id) this.focusSoon();
  }

  // ---- the view ------------------------------------------------------------------------------------------------
  /** Mount the one editor view into `parent` (the page column). Returns the unmount. */
  mount(parent: HTMLElement): () => void {
    const tab = this.active;
    const view = new EditorView({ parent, state: tab ? tab.state : EditorState.create() });
    this.view = view;
    this.focusSoon();
    return () => {
      const t = this.active;
      if (t && t.state !== view.state && view.state.facet(tabId) === t.id) t.state = view.state;
      view.destroy();
      if (this.view === view) this.view = null;
    };
  }
  get editorView(): EditorView | null {
    return this.view;
  }

  // ---- edits and saves -----------------------------------------------------------------------------------------
  private change(tab: Tab, text: string) {
    tab.text = text;
    tab.autosave.change(text);
  }

  private async save(tab: Tab, text: string): Promise<void> {
    if (tab.conflict) throw new Error("conflict: changed on disk");
    const library = tab.library ?? this.defaultLibrary();
    if (!library) {
      tab.error = "No library to save into";
      this.emit();
      throw new Error("not-found: no library");
    }
    tab.library = library;
    const now = new Date().toISOString();
    const plan = prepareSave({ body: text, current: tab.bytes, fileName: tab.path ? baseName(tab.path) : null, now });
    if (!plan) return;
    try {
      if (tab.bytes === null || tab.path === null) {
        const stem = plan.fileName.replace(/\.md$/i, "");
        for (let n = 1; ; n++) {
          const path = n === 1 ? plan.fileName : `${stem} ${n}.md`;
          try {
            const { rev } = await this.platform.store.create(library, path, plan.bytes);
            tab.path = path;
            tab.rev = rev;
            break;
          } catch (e) {
            if (codeOf(e) !== "exists" || n > 99) throw e;
          }
        }
        tab.bytes = plan.bytes;
        tab.note = parseNote(plan.bytes);
        tab.baseTitle = this.titleOf({ ...tab, text });
        void this.refreshLibraries();
      } else {
        const r = await this.platform.store.write(library, tab.path, plan.bytes, { baseRev: tab.rev ?? "" });
        if (!r.ok) {
          tab.conflict = true;
          this.emit();
          throw new Error("conflict: changed on disk");
        }
        tab.rev = r.rev;
        tab.bytes = plan.bytes;
        tab.note = parseNote(plan.bytes);
        this.askRename(tab, text);
      }
      tab.error = null;
      this.lastSavedAt = now;
    } catch (e) {
      if (codeOf(e) !== "conflict") tab.error = `Not saved: ${errText(e)}`;
      this.emit();
      throw e;
    }
  }

  /** After a save: the title moved away from the one at open or first save => ask whether to rename the file (A). */
  private askRename(tab: Tab, text: string) {
    if (!tab.path) return;
    const title = this.titleOf({ ...tab, text });
    const target = fileNameFor(title) + ".md";
    if (title === tab.baseTitle || tab.declined.has(title) || target === baseName(tab.path)) {
      if (tab.renameAsk && tab.renameAsk !== title) tab.renameAsk = null;
      return;
    }
    tab.renameAsk = title;
  }

  async answerRename(id: string, rename: boolean) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab || !tab.renameAsk) return;
    const title = tab.renameAsk;
    tab.renameAsk = null;
    this.emit();
    if (this.activeId === tab.id) this.focusSoon();
    if (!rename) {
      tab.declined.add(title);
      return;
    }
    if (!tab.library || !tab.path) return;
    try {
      await tab.autosave.flush();
      const { path } = await this.platform.store.rename(tab.library, tab.path, fileNameFor(title) + ".md");
      tab.path = path;
      tab.baseTitle = title;
      tab.error = null;
      await this.refreshLibraries();
    } catch (e) {
      tab.error = `Not renamed: ${errText(e)}`;
      this.emit();
    }
  }

  /** The banner's Keep mine: my text over theirs, on purpose, with their rev as the base. */
  async keepMine(id: string) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab || !tab.library || !tab.path) return;
    try {
      const { bytes, rev } = await this.platform.store.read(tab.library, tab.path);
      const text = tab.text;
      const now = new Date().toISOString();
      const plan = prepareSave({ body: text, current: bytes, fileName: baseName(tab.path), now });
      if (plan) {
        const r = await this.platform.store.write(tab.library, tab.path, plan.bytes, { baseRev: rev });
        if (!r.ok) throw new Error("conflict: changed on disk again");
        tab.bytes = plan.bytes;
        tab.rev = r.rev;
        this.lastSavedAt = now;
      } else {
        tab.bytes = bytes;
        tab.rev = rev;
      }
      tab.note = parseNote(tab.bytes);
      tab.conflict = false;
      tab.error = null;
      tab.autosave.markSaved(text);
    } catch (e) {
      tab.error = `Not saved: ${errText(e)}`;
    }
    this.emit();
    if (this.activeId === tab.id) this.focusSoon();
  }

  /** The banner's Load theirs: the file's text, my unsaved text dropped. */
  async loadTheirs(id: string) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab || !tab.library || !tab.path) return;
    try {
      const { bytes, rev } = await this.platform.store.read(tab.library, tab.path);
      tab.conflict = false;
      this.applyFile(tab, bytes, rev);
    } catch (e) {
      tab.error = `Could not read: ${errText(e)}`;
    }
    this.emit();
    if (this.activeId === tab.id) this.focusSoon();
  }

  /** Put the file's bytes into the tab: text replaced (only the part that differs), saved state follows. */
  private applyFile(tab: Tab, bytes: Uint8Array, rev: string) {
    const note = parseNote(bytes);
    tab.bytes = bytes;
    tab.rev = rev;
    tab.note = note;
    tab.error = null;
    tab.autosave.markSaved(note.body);
    if (note.body !== tab.text) this.replaceText(tab, note.body);
  }
  private replaceText(tab: Tab, next: string) {
    const cur = tab.text;
    let a = 0;
    while (a < cur.length && a < next.length && cur[a] === next[a]) a++;
    let b = 0;
    while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++;
    const changes = { from: a, to: cur.length - b, insert: next.slice(a, next.length - b) };
    if (this.view && this.activeId === tab.id) this.view.dispatch({ changes });
    else {
      tab.state = tab.state.update({ changes }).state;
      this.change(tab, next);
    }
  }

  private async onExternal(library: string, e: StoreWatchEvent) {
    if (e.type === "delete") return; // (A) not handled in T5
    for (const tab of this.tabs.filter((t) => t.library === library && t.path === e.path)) {
      if (tab.autosave.dirty || tab.conflict) {
        tab.conflict = true;
        this.emit();
        continue;
      }
      try {
        const { bytes, rev } = await this.platform.store.read(library, e.path);
        if (tab.autosave.dirty) {
          tab.conflict = true;
        } else this.applyFile(tab, bytes, rev);
      } catch {
        /* gone or unreadable: leave the tab as it is */
      }
      this.emit();
    }
    if (e.type === "create") void this.refreshLibraries();
  }

  // ---- links and embeds ----------------------------------------------------------------------------------------
  private openLink(tab: Tab, target: string, split: boolean) {
    if (split) {
      this.showNotice("split", "Split view is not built yet: the link stays closed and this note stays open.");
      return;
    }
    const path = this.resolveNote(tab.library, target);
    if (!path || !tab.library) {
      this.showNotice("info", `No note named "${target}"`);
      return;
    }
    void this.open(tab.library, path);
  }
  showNotice(kind: "split" | "info", text: string) {
    this.notice = { kind, text };
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.notice = null;
      this.emit();
    }, 6000);
    this.emit();
  }
  /** An embed's file: relative to the note's folder first, then from the library root (A). */
  private async loadFile(tab: Tab, target: string): Promise<{ url: string; image: boolean } | null> {
    if (!tab.library) return null;
    const candidates = [join(tab.path ? dirOf(tab.path) : "", target), target];
    for (const path of candidates) {
      const key = `${tab.library}\n${path}`;
      const cached = this.fileUrls.get(key);
      if (cached) return { url: cached, image: isImageTarget(path) };
      try {
        const { bytes } = await this.platform.store.read(tab.library, path);
        const type = isImageTarget(path) ? (/\.svg$/i.test(path) ? "image/svg+xml" : `image/${path.split(".").pop()!.toLowerCase().replace("jpg", "jpeg")}`) : "application/octet-stream";
        const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type }));
        this.fileUrls.set(key, url);
        return { url, image: isImageTarget(path) };
      } catch {
        /* try the next place */
      }
    }
    return null;
  }
  private async loadNote(tab: Tab, target: string): Promise<string | null> {
    const path = this.resolveNote(tab.library, target);
    if (!path || !tab.library) return null;
    try {
      return parseNote((await this.platform.store.read(tab.library, path)).bytes).body;
    } catch {
      return null;
    }
  }

  // ---- attachments ---------------------------------------------------------------------------------------------
  private onPaste(tab: Tab, e: ClipboardEvent): boolean {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (!files.length) return false;
    e.preventDefault();
    void this.attach(tab, files, "paste");
    return true;
  }
  private onDrop(tab: Tab, e: DragEvent, view: EditorView): boolean {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.length) return false;
    e.preventDefault();
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? undefined;
    void this.attach(tab, files, "own-name", pos);
    return true;
  }
  /** The toolbar's Insert image: the chosen files under their own names. */
  insertFiles(files: File[]) {
    const tab = this.active;
    if (tab && files.length) void this.attach(tab, files, "own-name");
  }

  /** Save each file into `<note>.assets/` and put an embed for it at the cursor (or `at`), cursor after it. */
  private async attach(tab: Tab, files: File[], naming: "paste" | "own-name", at?: number) {
    const key = ++this.pendingSeq;
    const pos = at ?? (this.view && this.activeId === tab.id ? this.view.state : tab.state).selection.main.head;
    this.dispatchTo(tab, { effects: addPending.of({ key, pos }) });
    try {
      // A note's attachment first saves the note if it has never been saved.
      if (!tab.path) await tab.autosave.flush();
      if (!tab.path || !tab.library) throw new Error("Type a title first: the note is not saved yet");
      const folder = assetsFolderOf(tab.path);
      let taken: string[] = [];
      try {
        taken = (await this.platform.store.list(tab.library, folder)).map((x) => x.name);
      } catch {
        taken = [];
      }
      const embeds: string[] = [];
      for (const f of files) {
        const name = naming === "paste" && f.type.startsWith("image/") ? pasteImageName(new Date(), taken) : assetFileName(f.name, taken);
        const bytes = new Uint8Array(await f.arrayBuffer());
        await this.platform.store.create(tab.library, `${folder}/${name}`, bytes);
        taken.push(name);
        embeds.push(assetEmbed(tab.path, name));
      }
      const state = this.view && this.activeId === tab.id ? this.view.state : tab.state;
      const p = state.field(pendingField).get(key) ?? state.selection.main.head;
      const insert = embeds.join(naming === "paste" ? "" : "\n");
      this.dispatchTo(tab, { changes: { from: p, insert }, selection: EditorSelection.cursor(p + insert.length), effects: dropPending.of(key) });
    } catch (e) {
      this.dispatchTo(tab, { effects: dropPending.of(key) });
      tab.error = `Not attached: ${errText(e)}`;
      this.emit();
    }
  }
  private dispatchTo(tab: Tab, spec: Parameters<EditorView["dispatch"]>[0]) {
    if (this.view && this.activeId === tab.id) this.view.dispatch(spec);
    else {
      const tr = tab.state.update(spec);
      tab.state = tr.state;
      if (tr.docChanged) this.change(tab, tr.state.doc.toString());
    }
  }
}
