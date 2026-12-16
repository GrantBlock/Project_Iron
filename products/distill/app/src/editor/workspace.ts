// SPDX-License-Identifier: AGPL-3.0-only
// The open notes (T5): tabs, one CodeMirror view for the active tab, autosave through the store, attachments, the file
// name that follows the title, and external changes. Not React: the shell subscribes and re-renders on `emit`.
import { history, historyKeymap, defaultKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { Compartment, EditorSelection, EditorState, Facet, StateEffect, StateField, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import { parseDocument, isMap } from "yaml";
import { fileNameFor, parseNote, stampForSave, titleOf, updateFrontMatter, type Note } from "../model";
import { AppIndex } from "../index/appIndex";
import { renameWithLinks, type BatchHost, type BatchResult } from "../index/batch";
import { isAttachmentTarget, type LinkRef } from "../index/links";
import { completeLink } from "../index/suggest";
import { linkCompletion } from "./linkComplete";
import type { LibraryView, Platform, StoreWatchEvent } from "../platform/types";
import { assetEmbed, assetFileName, assetsFolderOf, pasteImageName } from "./assets";
import { createAutosave, type Autosave } from "./autosave";
import { editorContext, indexChanged, inkSaved, isImageTarget, linkTargetName, livePreview, revealed, sourceView, unreveal, type EditorContext, type LinkState } from "./livePreview";
import { obsidianMarkdown } from "./markdownExt";
import { joltMarkerMode, joltMarkers } from "./joltMarks";
import { findJoltLinks, newLocalJoltLinks } from "../sidebar/joltLinks";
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
  /** The note's line separator (review r1 must-fix 3): the editor holds LF text, a save writes the body with this. */
  eol: Eol;
  /** A close is waiting for its flush. */
  closing: boolean;
  /** T4: the folder a new note is first saved in ("" = the library root). */
  folder: string;
  /** T4 (O4): Local Jolt targets this note's session already has or was warned about. */
  joltSeen: Set<string>;
  /** T6: a position to scroll into view once the editor shows this tab (a link or backlink opened it at a line). */
  pendingScroll: number | null;
}

/** T4: what the sidebar hears from the open notes. */
export interface WorkspaceListener {
  /** A note was opened (click, link, Recent) or a new note was first saved. */
  opened(library: string, path: string): void;
  /** The app itself created or renamed a note (a watcher does not report own writes). */
  changed(library: string, paths: string[]): void;
  /** A note's file was renamed from the editor (title-driven): Recent, Pinned and selected follow it (T4 review r1 should-fix 3). */
  moved(library: string, from: string, to: string): void;
  /** Another program changed something in a library. */
  external(library: string, e: StoreWatchEvent): void;
}

export type Eol = "\n" | "\r\n";
/** A body's line separator: CRLF when at least half its line ends are CRLF (A: a mixed file takes the majority). */
export function eolOf(body: string): Eol {
  const crlf = body.split("\r\n").length - 1;
  const lf = body.split("\n").length - 1 - crlf;
  return crlf > 0 && crlf >= lf ? "\r\n" : "\n";
}
/** The editor's text of a body: every line end "\n", as CodeMirror's own text model joins lines. */
export const toEditorText = (body: string): string => body.replace(/\r\n?/g, "\n");
/** The body a save writes: the editor's text with the note's separator. */
export const toFileText = (text: string, eol: Eol): string => (eol === "\r\n" ? text.replace(/\n/g, "\r\n") : text);

/** T8: `conflict` is there (true) only while the tab's note has an open sync conflict. */
export interface TabInfo { id: string; path: string | null; title: string; dirty: boolean; view: TabView; conflict?: true }

const tabId = Facet.define<string, string>({ combine: (v) => v[0] ?? "" });
const viewMode = new Compartment();
/** T14: the editor's spellcheck attribute follows the setting, in every open tab. */
const spellMode = new Compartment();
const spellAttr = (on: boolean) => EditorView.contentAttributes.of({ spellcheck: on ? "true" : "false" });
/** T14: the editor settings the workspace applies itself (font size and line width are CSS on <html>, src/settings/apply.ts). */
export interface WorkspaceEditorSettings { sourceByDefault: boolean; spellcheck: boolean }
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown) => errText(e).split(":")[0];
const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { ignoreBOM: true });
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The YAML between a note's front-matter fences (offsets in the text without BOM), even when it does not parse. */
export function frontMatterRange(text: string): { start: number; end: number } | null {
  const first = /^---[ \t]*\r?\n/.exec(text);
  if (!first) return null;
  const re = /^(---|\.\.\.)[ \t]*(\r?\n|$)/gm;
  re.lastIndex = first[0].length;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index < first[0].length) continue;
    if (m.index !== 0 && text[m.index - 1] !== "\n") continue;
    return { start: first[0].length, end: m.index };
  }
  return null;
}
/** The Properties form's refusal for front matter that does not parse. */
export const FRONT_MATTER_REFUSAL = "The front matter is not valid YAML. Fix it in Raw YAML first";
/** A front-matter block is there (both fences) but it does not parse: the form must not touch the note. */
export function frontMatterBroken(bytes: Uint8Array | null): boolean {
  if (!bytes) return false;
  if (!frontMatterRange(dec.decode(bytes).replace(/^\uFEFF/, ""))) return false;
  return parseNote(bytes).frontMatter === null;
}
/** How many lines of the file come before the body (the front matter and its fences): file line = editor line + this. */
export function bodyLineOffset(bytes: Uint8Array | null): number {
  if (!bytes) return 0;
  const note = parseNote(bytes);
  const full = dec.decode(bytes).replace(/^\uFEFF/, "");
  const body = note.body;
  if (body.length === full.length) return 0;
  return full.slice(0, full.length - body.length).split("\n").length - 1;
}
/** A `[[link]]` target as the editor has it (`Note#Heading`, `Note#^block`) as a link reference. */
export function refOf(raw: string): LinkRef {
  const hash = raw.indexOf("#");
  const target = (hash >= 0 ? raw.slice(0, hash) : raw).trim();
  const rest = hash >= 0 ? raw.slice(hash + 1) : null;
  const block = rest !== null && rest.startsWith("^") ? rest.slice(1) : null;
  return { target, heading: rest !== null && block === null ? rest : null, block, type: "wiki" };
}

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
  /** T4 (O4): the one-time warning for a Local Jolt link typed into a Shared note. */
  joltWarning: { tabId: string; target: string } | null = null;
  listener: WorkspaceListener | null = null;
  /** T4: Ctrl+N, New note and the New tab button go through the sidebar's rule (selected folder, default scope). */
  onNewNote: (() => void) | null = null;
  private closed: { library: string; path: string; view: TabView }[] = [];
  private listeners = new Set<() => void>();
  private view: EditorView | null = null;
  private seq = 0;
  private pendingSeq = 0;
  private watched = new Map<string, () => void>();
  private fileUrls = new Map<string, string>();
  /** `<library>\n<path>` of attachments being created now (names reserved across concurrent pastes). */
  private reserved = new Set<string>();
  private watchTries = new Map<string, number>();
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  version = 0;
  /**
   * T8: the bridge has sync (Electron): a Shared note's stale write is held by the main process as the conflict's
   * `mine` (the tab counts as saved, the conflict window decides), and a remote change under unsaved edits flushes the
   * tab so the host's 409 makes the conflict. Local notes and bridges without sync keep T5's banner (contract rule 9).
   */
  syncOn = false;
  /** T14: Source by default (new tabs) and spell check (every tab), from the saved settings. */
  editorSettings: WorkspaceEditorSettings = { sourceByDefault: false, spellcheck: true };
  /** T14: where a new note goes with nothing selected (Settings › Default scope). */
  defaultScope: "local" | "shared" = "shared";
  /** T14: apply the saved editor settings: spell check at once in every open tab, Source by default for tabs opened after. */
  setEditorSettings(e: WorkspaceEditorSettings) {
    const spellChanged = e.spellcheck !== this.editorSettings.spellcheck;
    this.editorSettings = { sourceByDefault: e.sourceByDefault, spellcheck: e.spellcheck };
    if (!spellChanged) return;
    const effects = spellMode.reconfigure(spellAttr(e.spellcheck));
    for (const tab of this.tabs) {
      if (this.view && this.activeId === tab.id && this.view.state.facet(tabId) === tab.id) this.view.dispatch({ effects });
      else tab.state = tab.state.update({ effects }).state;
    }
    this.emit();
  }
  /** T8: does a note have an open sync conflict (the controller answers). */
  conflictCheck: ((library: string | null, path: string | null) => boolean) | null = null;
  private syncShared(library: string | null) {
    return this.syncOn && this.isShared(library);
  }
  /** T8: re-render (the sync snapshot changed). */
  touch() {
    this.emit();
  }
  /** T8: after a conflict was resolved, the note's clean tabs take what the store now has. */
  async reloadNote(library: string, path: string): Promise<void> {
    const tabs = this.tabs.filter((t) => t.library === library && t.path === path && !t.autosave.dirty);
    if (!tabs.length) return;
    try {
      const { bytes, rev } = await this.platform.store.read(library, path);
      for (const t of tabs) {
        if (t.autosave.dirty) continue;
        t.conflict = false;
        this.applyFile(t, bytes, rev);
      }
      this.index.saved(library, path, bytes);
    } catch (e) {
      for (const t of tabs) t.error = `Could not read: ${errText(e)}`;
    }
    this.emit();
  }
  /** T6: the link index of every library (cache only). */
  readonly index: AppIndex;
  /** T6: what a rename with link updates needs from the workspace. */
  readonly batchHost: BatchHost;
  /** T6: a rename that rewrote links (the sidebar shows the notice with Undo). */
  onLinkBatch: ((r: BatchResult) => void) | null = null;

  constructor(private platform: Platform, private enabled: boolean) {
    this.index = new AppIndex(platform);
    this.index.subscribe(() => {
      // The link marks follow the index (resolved or not); the panels re-render with the shell.
      this.view?.dispatch({ effects: indexChanged.of(null) });
      this.emit();
    });
    this.batchHost = {
      platform,
      index: this.index,
      flushLibrary: (l) => this.flushLibrary(l),
      applied: (l, p, b, r) => this.applyWritten(l, p, b, r),
      notes: (l) => this.libraries.find((x) => x.id === l)?.notes ?? [],
    };
  }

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
    const startedAt = Date.now();
    try {
      const next = await this.platform.libraries();
      // Round 2 (review r1 should-fix 1): the same list as before (the 4 s poll, most of the time) keeps its identity, so the views
      // that follow it (the library tree) are not drawn again for nothing.
      if (JSON.stringify(next) !== JSON.stringify(this.libraries)) this.libraries = next;
    } catch {
      // The list failed (review r1 must-fix 1): the last one stays, but the index does not trust it until a list arrives,
      // so no link is read as "to nothing" and no click makes a note meanwhile.
      this.index.listFailed();
      this.emit();
      return;
    }
    this.index.sync(this.libraries, startedAt);
    for (const l of this.libraries) {
      if (!l.reachable || this.watched.has(l.id)) continue;
      try {
        const id = l.id;
        const off = this.platform.watch(id, (e) => void this.onExternal(id, e), (err) => this.watchFailed(id, off, err));
        this.watched.set(id, off);
      } catch {
        /* no watcher on this platform */
      }
    }
    this.emit();
  }
  /** The main process refused a watch (review r1 item 7): try again a few times, then say so. */
  private watchFailed(library: string, off: () => void, err: Error) {
    if (this.watched.get(library) === off) this.watched.delete(library);
    const tries = (this.watchTries.get(library) ?? 0) + 1;
    this.watchTries.set(library, tries);
    if (tries <= 3) setTimeout(() => void this.refreshLibraries(), 2000 * tries);
    else this.showNotice("info", `Changes made by other programs are not seen in ${this.libraries.find((l) => l.id === library)?.name ?? library}: ${err.message}`);
  }
  private defaultLibrary(): string | null {
    if (this.defaultScope === "local") {
      const local = this.libraries.find((l) => l.reachable && l.scope === "local");
      if (local) return local.id;
    }
    return this.libraries.find((l) => l.reachable && l.scope === "shared")?.id ?? this.libraries.find((l) => l.reachable && l.scope === "local")?.id ?? null;
  }
  isShared(library: string | null): boolean {
    return this.libraries.find((l) => l.id === library)?.scope === "shared";
  }
  /**
   * A `[[link]]` target by file name (T6 does aliases and headings): in the note's own library first, then in the other
   * reachable libraries in their order (T4, A: links keep resolving after Share / Make local).
   */
  resolveLink(library: string | null, target: string): { library: string; path: string } | null {
    const order = [...this.libraries.filter((l) => l.id === library), ...this.libraries.filter((l) => l.id !== library && l.reachable)];
    for (const l of order) {
      const path = this.resolveNote(l.id, target);
      if (path) return { library: l.id, path };
    }
    return null;
  }
  /** A `[[link]]` target by file name in one library: the note path, or null. */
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
      tabs: this.tabs.map((t) => ({ id: t.id, path: t.path, title: this.titleOf(t), dirty: t.autosave.dirty, view: t.view, ...(this.conflictCheck?.(t.library, t.path) ? { conflict: true as const } : {}) })),
      activeTab: this.activeId,
      lastSavedAt: this.lastSavedAt,
    };
  }

  private makeTab(init: { library: string | null; path: string | null; bytes: Uint8Array | null; rev: string | null; view?: TabView; folder?: string }): Tab {
    const note = init.bytes ? parseNote(init.bytes) : null;
    const text = note ? toEditorText(note.body) : "";
    const id = `tab-${++this.seq}`;
    const tab = {
      id,
      library: init.library,
      path: init.path,
      bytes: init.bytes,
      rev: init.rev,
      note,
      text,
      view: init.view ?? (this.editorSettings.sourceByDefault ? "source" : "live"),
      conflict: false,
      declined: new Set<string>(),
      renameAsk: null,
      error: null,
      eol: note ? eolOf(note.body) : "\n",
      closing: false,
      folder: init.folder ?? "",
      pendingScroll: null,
      joltSeen: new Set(findJoltLinks(text).filter((l) => l.scope === "local").map((l) => l.target)),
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
      linkState: (target) => this.linkState(tab, target),
      audio: {
        player: (target) => (this.audioHost ? this.audioHost.player(tab, target) : Promise.resolve(null)),
      },
      ink: {
        preview: (target) => (this.inkHost ? this.inkHost.preview(tab, target) : Promise.resolve({ kind: "missing" as const })),
        open: (target) => this.inkHost?.open(tab, target),
      },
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
      linkCompletion((typed) => {
        const idx = this.index.index(tab.library);
        return idx ? completeLink(idx, typed, this.fromPath(tab)) : [];
      }),
      keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.contentAttributes.of({ "data-testid": "editor", "aria-label": "Note text" }),
      spellMode.of(spellAttr(this.editorSettings.spellcheck)),
      viewMode.of(tab.view === "live" ? livePreview : sourceView),
      joltMarkerMode.of(joltMarkers(this.isShared(tab.library))),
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
    return EditorState.create({ doc: text, extensions: ext });
  }

  private add(tab: Tab) {
    this.tabs.push(tab);
    this.activate(tab.id);
  }

  /**
   * An untitled note, saved on its first save in `folder` of `library` (T4: the sidebar picks them; the default is the
   * first reachable Shared library's root, else the first Local one).
   */
  newNote(target?: { library: string | null; folder: string }) {
    this.add(this.makeTab({ library: target ? target.library : this.defaultLibrary(), path: null, bytes: null, rev: null, folder: target?.folder ?? "" }));
  }
  /** Ctrl+N and the New tab button. */
  requestNewNote() {
    if (this.onNewNote) this.onNewNote();
    else this.newNote();
  }

  /**
   * Open a note, or focus its tab if it is open (A; a sidebar click). `newTab` (a link click, T5 contract: "opens the
   * target in a new tab") always opens one more tab. Opening reads, never writes.
   */
  async open(library: string, path: string, view?: TabView, newTab = false, line?: number): Promise<void> {
    const open = newTab ? undefined : this.tabs.find((t) => t.library === library && t.path === path);
    if (open) {
      this.activate(open.id);
      this.listener?.opened(library, path);
      if (line !== undefined) this.goToLine(open.id, line);
      return;
    }
    try {
      const { bytes, rev } = await this.platform.store.read(library, path);
      const again = newTab ? undefined : this.tabs.find((t) => t.library === library && t.path === path);
      this.listener?.opened(library, path);
      if (again) {
        this.activate(again.id);
        if (line !== undefined) this.goToLine(again.id, line);
        return;
      }
      const tab = this.makeTab({ library, path, bytes, rev, view });
      this.add(tab);
      if (line !== undefined) this.goToLine(tab.id, line);
    } catch (e) {
      this.showNotice("info", `Could not open ${path}: ${errText(e)}`);
    }
  }

  /**
   * T7: a note the app has just created (Quick open's Create note): its tab opens at once from the bytes written and the
   * revision the create returned, with no second read (the file and the tab appear together). Caret at `line`.
   */
  openCreated(library: string, path: string, bytes: Uint8Array, rev: string, line?: number) {
    this.listener?.opened(library, path);
    const tab = this.makeTab({ library, path, bytes, rev });
    this.add(tab);
    if (line !== undefined) this.goToLine(tab.id, line);
  }

  /** T6: caret on `fileLine` (1-based in the whole file, front matter counted), the line in view, focus in the editor. */
  goToLine(id: string, fileLine: number) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    const state = this.view && this.activeId === id ? this.view.state : tab.state;
    const n = Math.min(Math.max(1, fileLine - bodyLineOffset(tab.bytes)), state.doc.lines);
    const pos = state.doc.line(n).from;
    if (this.view && this.activeId === id) {
      this.view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
      this.scrollLater(pos);
      this.focusSoon();
    } else {
      tab.state = tab.state.update({ selection: { anchor: pos } }).state;
      tab.pendingScroll = pos;
    }
  }
  /** Once more after layout: the first scroll of a fresh view can come before its lines are measured. */
  private scrollLater(pos: number) {
    const v = this.view;
    const id = this.activeId;
    requestAnimationFrame(() => {
      // T7: the view may have been mounted again meanwhile (React's dev double mount): scroll the one that is there now.
      const now = this.view;
      if (now && (now === v || this.activeId === id) && pos <= now.state.doc.length) now.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
    });
  }
  private flushScroll(tab: Tab) {
    if (tab.pendingScroll === null || !this.view) return;
    const pos = Math.min(tab.pendingScroll, this.view.state.doc.length);
    tab.pendingScroll = null;
    this.view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
    this.scrollLater(pos);
  }

  activate(id: string) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    const prev = this.active;
    if (prev && this.view && prev.id !== id) prev.state = this.view.state;
    this.activeId = id;
    if (this.view && this.view.state !== tab.state) this.view.setState(tab.state);
    this.flushScroll(tab);
    this.emit();
    this.focusSoon();
  }
  private focusSoon() {
    const v = this.view;
    if (v) v.focus();
    queueMicrotask(() => this.view?.focus());
  }

  /**
   * Close a tab. Its unsaved text is saved first (flush). If it is still unsaved afterwards (the save failed, or the note
   * is in "Changed on disk" conflict), the tab stays open and dirty with a notice (review r1 must-fix 2, A: no confirm
   * dialog); closing it again once the cause is gone saves and closes it.
   */
  async close(id: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab || tab.closing) return;
    if (this.view && this.activeId === id) tab.state = this.view.state;
    tab.closing = true;
    let failure: unknown = null;
    try {
      if (tab.conflict) throw new Error("conflict: changed on disk");
      await tab.autosave.flush();
    } catch (e) {
      failure = e;
    } finally {
      tab.closing = false;
    }
    if (!this.tabs.includes(tab)) return;
    if (tab.autosave.dirty || tab.conflict) {
      this.showNotice("info", this.unsavedText(tab, failure));
      return;
    }
    const i = this.tabs.indexOf(tab);
    if (this.view && this.activeId === id) tab.state = this.view.state;
    this.tabs.splice(i, 1);
    tab.autosave.dispose();
    if (tab.library && tab.path) this.closed.push({ library: tab.library, path: tab.path, view: tab.view });
    if (tab.library && !this.tabs.some((t) => t.library === tab.library)) this.revokeFiles(tab.library);
    if (this.activeId === id) {
      const next = this.tabs[i] ?? this.tabs[i - 1] ?? null;
      this.activeId = null;
      if (next) this.activate(next.id);
    }
    this.emit();
  }

  /** The notice for a tab whose text did not land. */
  private unsavedText(tab: Tab, failure: unknown): string {
    const title = this.titleOf(tab);
    if (tab.conflict) return `"${title}" was not saved: it changed on disk. Choose Keep mine or Load theirs, then close the tab.`;
    const why = failure ?? tab.autosave.error;
    return `"${title}" was not saved${why ? ` (${errText(why)})` : ""}. The tab stays open with your text.`;
  }

  /**
   * Before the window closes or the app quits (review r1 must-fix 1): every tab's unsaved text is saved now. Resolves
   * true when every tab is clean; false (with a notice) when a tab's text could not be saved.
   */
  async flushAll(): Promise<boolean> {
    if (this.view && this.active && this.view.state.facet(tabId) === this.active.id) this.active.state = this.view.state;
    const unsaved: Tab[] = [];
    await Promise.all(
      this.tabs.map(async (t) => {
        try {
          if (!t.conflict) await t.autosave.flush();
        } catch {
          /* listed below */
        }
        if (t.autosave.dirty || t.conflict) unsaved.push(t);
      }),
    );
    if (!unsaved.length) return true;
    const names = unsaved.map((t) => `"${this.titleOf(t)}"`).join(", ");
    this.showNotice("info", `Not saved: ${names}. Fix it and close again, or close again to quit without that text.`);
    return false;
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

  // ---- T4: the sidebar moves and deletes notes -----------------------------------------------------------------
  /** Save an open note's text before the sidebar moves it (a failed save rejects, and the move does not happen). */
  async flushNote(library: string, path: string): Promise<void> {
    if (this.view && this.active && this.view.state.facet(tabId) === this.active.id) this.active.state = this.view.state;
    for (const t of this.tabs.filter((x) => x.library === library && x.path === path)) {
      if (t.conflict) throw new Error("conflict: the note changed on disk; choose Keep mine or Load theirs first");
      await t.autosave.flush();
    }
  }
  /**
   * The sidebar moved a note (rename, move, Share / Make local): open tabs follow it, with no "Changed on disk" and no
   * write; the file is read again for its new revision (a move may give it one).
   */
  async retarget(fromLibrary: string, fromPath: string, toLibrary: string, toPath: string): Promise<void> {
    const tabs = this.tabs.filter((t) => t.library === fromLibrary && t.path === fromPath);
    this.index.moved(fromLibrary, fromPath, toLibrary, toPath);
    for (const t of tabs) {
      t.library = toLibrary;
      t.path = toPath;
      this.dispatchTo(t, { effects: joltMarkerMode.reconfigure(joltMarkers(this.isShared(toLibrary))) });
    }
    if (fromLibrary !== toLibrary) this.revokeFiles(fromLibrary);
    this.closed = this.closed.map((c) => (c.library === fromLibrary && c.path === fromPath ? { ...c, library: toLibrary, path: toPath } : c));
    await this.refreshLibraries();
    for (const t of tabs) {
      try {
        const { bytes, rev } = await this.platform.store.read(toLibrary, toPath);
        if (t.autosave.dirty) {
          t.rev = rev;
          t.bytes = bytes;
        } else this.applyFile(t, bytes, rev);
      } catch {
        /* the next save says what is wrong */
      }
    }
    this.emit();
  }
  /** The sidebar deleted a note: its tabs close without writing (A). */
  dropNote(library: string, path: string) {
    this.index.removed(library, path);
    for (const t of this.tabs.filter((x) => x.library === library && x.path === path)) {
      const i = this.tabs.indexOf(t);
      this.tabs.splice(i, 1);
      t.autosave.dispose();
      if (this.activeId === t.id) {
        const next = this.tabs[i] ?? this.tabs[i - 1] ?? null;
        this.activeId = null;
        if (next) this.activate(next.id);
      }
    }
    this.closed = this.closed.filter((c) => !(c.library === library && c.path === path));
    this.revokeFiles(library);
    this.emit();
  }

  // ---- the view ------------------------------------------------------------------------------------------------
  /** Mount the one editor view into `parent` (the page column). Returns the unmount. */
  mount(parent: HTMLElement): () => void {
    const tab = this.active;
    const view = new EditorView({ parent, state: tab ? tab.state : EditorState.create() });
    this.view = view;
    if (tab) this.flushScroll(tab);
    this.focusSoon();
    return () => {
      const t = this.active;
      if (t && t.state !== view.state && view.state.facet(tabId) === t.id) t.state = view.state;
      view.destroy();
      if (this.view === view) this.view = null;
    };
  }
  /** T16: the recorder's side (src/audio/controller.ts): an audio embed's player and its Transcribe action. */
  audioHost: { player(tab: Tab, target: string): Promise<{ url: string; transcribe: (() => void) | null } | null> } | null = null;
  /** T12: the pen's side (src/ink/controller.ts): an ink embed's preview and a click on it. */
  inkHost: { preview(tab: Tab, target: string): Promise<{ kind: "ok"; url: string } | { kind: "error"; reason: string } | { kind: "missing" }>; open(tab: Tab, target: string): void } | null = null;
  /** T12: a drawing was saved (its previews load again); `rendered` draws the note fully rendered again (the canvas closed, A). */
  inkChanged(rendered: boolean): void {
    const v = this.view;
    if (!v) return;
    v.dispatch({ effects: rendered ? [inkSaved.of(null), unreveal.of(null)] : [inkSaved.of(null)] });
  }
  /** T7: focus back in the editor with its own selection (a plain DOM focus would put the caret at the top). */
  focusEditor(): boolean {
    const v = this.view;
    if (!v) return false;
    v.focus();
    v.dispatch({ selection: v.state.selection });
    return true;
  }
  get editorView(): EditorView | null {
    return this.view;
  }

  // ---- edits and saves -----------------------------------------------------------------------------------------
  private change(tab: Tab, text: string) {
    const before = tab.text;
    tab.text = text;
    tab.autosave.change(text);
    this.checkJoltLinks(tab, before, text);
  }

  /** O4 (T4): a Local Jolt link newly typed into a Shared note warns once per target for this note's session. */
  private checkJoltLinks(tab: Tab, before: string, text: string) {
    if (!this.isShared(tab.library) || !text.includes("jolt://local/")) return;
    const fresh = newLocalJoltLinks(before, text).filter((l) => !tab.joltSeen.has(l.target));
    if (!fresh.length) return;
    for (const l of fresh) tab.joltSeen.add(l.target);
    this.joltWarning = { tabId: tab.id, target: fresh[0].target };
    this.emit();
  }
  dismissJoltWarning() {
    this.joltWarning = null;
    this.emit();
    this.focusSoon();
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
    const plan = prepareSave({ body: toFileText(text, tab.eol), current: tab.bytes, fileName: tab.path ? baseName(tab.path) : null, now });
    if (!plan) return;
    try {
      if (tab.bytes === null || tab.path === null) {
        const stem = plan.fileName.replace(/\.md$/i, "");
        for (let n = 1; ; n++) {
          const path = join(tab.folder, n === 1 ? plan.fileName : `${stem} ${n}.md`);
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
        this.index.saved(library, tab.path!, plan.bytes);
        tab.baseTitle = this.titleOf({ ...tab, text });
        this.listener?.changed(library, [tab.path!]);
        this.listener?.opened(library, tab.path!);
        void this.refreshLibraries();
      } else {
        // bytes and rev are set together by every read and write; a tab without a rev cannot say what it overwrites.
        if (!tab.rev) throw new Error("invalid: no revision for this note; reopen it");
        const r = await this.platform.store.write(library, tab.path, plan.bytes, { baseRev: tab.rev });
        if (!r.ok && this.syncShared(library)) {
          // T8: the main process keeps this text durably as the conflict's `mine`; the conflict window decides. The
          // tab keeps its revision, so a later save is held the same way until the conflict is resolved.
          tab.bytes = plan.bytes;
          tab.note = parseNote(plan.bytes);
          tab.error = null;
          this.lastSavedAt = now;
          this.emit();
          return;
        }
        if (!r.ok) {
          tab.conflict = true;
          this.emit();
          throw new Error("conflict: changed on disk");
        }
        tab.rev = r.rev;
        tab.bytes = plan.bytes;
        tab.note = parseNote(plan.bytes);
        this.index.saved(library, tab.path, plan.bytes);
        this.askRename(tab, text);
        // Another tab of the same note (a link opens a new tab) takes the saved text unless it has its own edits.
        for (const o of this.tabs) if (o !== tab && o.library === library && o.path === tab.path && !o.autosave.dirty && !o.conflict) this.applyFile(o, plan.bytes, r.rev);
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
    const library = tab.library;
    try {
      // Every tab of the note is saved first, then all of them follow the file (review r1 should-fix 3), as the sidebar's
      // own rename does: no write to the old path, each reads the new revision.
      const from = tab.path;
      await this.flushNote(library, from);
      if (tab.library !== library || tab.path !== from) return;
      const res = await renameWithLinks(this.batchHost, library, from, () => this.platform.store.rename(library, from, fileNameFor(title) + ".md"));
      const path = res.path;
      tab.baseTitle = title;
      tab.error = null;
      this.listener?.moved(library, from, path);
      await this.retarget(library, from, library, path);
      this.onLinkBatch?.(res);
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
      const plan = prepareSave({ body: toFileText(text, tab.eol), current: bytes, fileName: baseName(tab.path), now });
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
    tab.eol = eolOf(note.body);
    const text = toEditorText(note.body);
    tab.autosave.markSaved(text);
    if (text !== tab.text) this.replaceText(tab, text);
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

  /** T10: other parts of the page that follow changes made by other programs (the AI notes list). */
  readonly externalObservers = new Set<(library: string, e: StoreWatchEvent) => void>();
  private async onExternal(library: string, e: StoreWatchEvent) {
    for (const fn of this.externalObservers) fn(library, e);
    this.revokeFiles(library, e.path);
    this.index.external(library, e);
    this.listener?.external(library, e);
    if (e.type === "delete") return; // (A) not handled in T5
    for (const tab of this.tabs.filter((t) => t.library === library && t.path === e.path)) {
      if (this.syncShared(library) && tab.autosave.dirty && !tab.conflict) {
        // T8 rule 6: unsaved edits under another PC's change: saved the normal way (the old revision), so the host's
        // 409 makes the conflict and the window opens; no T5 banner for a synced Shared note.
        try {
          await tab.autosave.flush();
        } catch {
          /* that tab says why */
        }
        if (!tab.autosave.dirty && !this.conflictCheck?.(library, e.path)) {
          // The save went through (the event was older than our revision): take the file if it is newer.
          try {
            const { bytes, rev } = await this.platform.store.read(library, e.path);
            if (!tab.autosave.dirty && rev !== tab.rev) this.applyFile(tab, bytes, rev);
          } catch {
            /* leave the tab */
          }
        }
        this.emit();
        continue;
      }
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
    if (e.type !== "change") void this.refreshLibraries();
  }

  // ---- links and embeds ----------------------------------------------------------------------------------------
  /** The path a tab's links resolve from (an unsaved note: its folder). */
  private fromPath(tab: Tab): string {
    return tab.path ?? join(tab.folder, "Untitled.md");
  }
  /**
   * T6: is a `[[link]]` target found in some reachable library? "pending" while the index cannot answer (not built, the
   * note's library not read yet, or the last libraries list failed): such a link is neither good nor to nothing.
   * Attachment links are not note links (ISSUES 47) and are never pending or unresolved.
   */
  private linkState(tab: Tab, raw: string): LinkState {
    const ref = refOf(raw);
    if (ref.target !== "" && isAttachmentTarget(ref.target)) return "resolved";
    if (!this.index.canAnswer(tab.library)) return "pending";
    return this.index.resolve({ library: tab.library, path: this.fromPath(tab) }, ref).status === "resolved" ? "resolved" : "unresolved";
  }
  /** How long a click on a pending link waits for the index before it says so. */
  static LINK_WAIT_MS = 8000;
  private linkWaits = new Set<string>();
  /**
   * A click on a link: a new tab at the note (and the heading or block line); a link to nothing creates the note (A).
   * While the index cannot answer, nothing is made (review r1 must-fix 1): the click waits for the index and resolves
   * again, or says to try again.
   */
  private openLink(tab: Tab, raw: string, split: boolean) {
    if (split) {
      this.showNotice("split", "Split view is not built yet: the link stays closed and this note stays open.");
      return;
    }
    const ref = refOf(raw);
    if (!(ref.target !== "" && isAttachmentTarget(ref.target)) && !this.index.canAnswer(tab.library)) {
      const key = `${tab.id}\n${raw}`;
      if (this.linkWaits.has(key)) return; // the same link clicked again while it waits
      this.linkWaits.add(key);
      this.showNotice("info", "Still reading the libraries: the link opens once they are read.");
      void this.index.whenAnswers(tab.library, Workspace.LINK_WAIT_MS).then((ok) => {
        this.linkWaits.delete(key);
        if (!this.tabs.includes(tab)) return;
        if (!ok) {
          this.showNotice("info", "Still reading the libraries, try again");
          return;
        }
        if (this.notice?.text.startsWith("Still reading")) {
          this.notice = null;
          this.emit();
        }
        this.openLink(tab, raw, false);
      });
      return;
    }
    const r = this.index.resolve({ library: tab.library, path: this.fromPath(tab) }, ref);
    if (r.status === "resolved" && r.library) {
      void this.open(r.library, r.path, undefined, true, r.line ?? undefined);
      return;
    }
    // The index may not have caught up yet (a note made a moment ago): T4's lookup by file name.
    const hit = ref.target ? this.resolveLink(tab.library, ref.target) : null;
    if (hit) {
      void this.open(hit.library, hit.path, undefined, true);
      return;
    }
    void this.createLinked(tab, ref.target);
  }
  /**
   * T6 (A): an unresolved link's note, made with an id and `# Name`, then opened. `[[Name]]` goes in the linking note's
   * folder; `[[Folder/Name]]` and `[[/Name]]` are paths from the library root, as Obsidian reads them. A path with a part
   * that starts with "." (`.distill`, `.obsidian`, `..`) is refused.
   */
  private async createLinked(tab: Tab, target: string) {
    const clean = target.replace(/\.md$/i, "").trim();
    const fromRoot = clean.includes("/");
    const parts = clean.replace(/^\/+/, "").split("/").map((x) => x.trim());
    const name = parts[parts.length - 1] ?? "";
    const library = tab.library ?? this.defaultLibrary();
    if (!name || !library) {
      this.showNotice("info", `No note named "${target}"`);
      return;
    }
    if (parts.some((x) => x === "" || x.startsWith("."))) {
      this.showNotice("info", `Not made: "${target}" names a hidden or empty folder`);
      return;
    }
    // A note of that name in the Trash is not made again (A): the user restores it (T4's Trash) or deletes it for good.
    try {
      const want = (fromRoot ? parts.join("/") : name).toLowerCase();
      const trashed = (await this.platform.store.listTrash(library)).find((t) => {
        const p = t.originalPath.replace(/\.md$/i, "").toLowerCase();
        return p === want || (!fromRoot && p.endsWith("/" + want));
      });
      if (trashed) {
        this.showNotice("info", `“${trashed.originalPath}” is in the Trash. Restore it from Trash to follow this link.`);
        return;
      }
    } catch {
      /* no trash on this platform: make the note */
    }
    const path = fromRoot ? `${parts.join("/")}.md` : join(tab.path ? dirOf(tab.path) : tab.folder, `${name}.md`);
    const bytes = stampForSave(parseNote(enc.encode(`# ${name}\n`)), new Date().toISOString()).raw.slice();
    try {
      await this.platform.store.create(library, path, bytes);
      this.index.saved(library, path, bytes);
      this.listener?.changed(library, [path]);
      void this.refreshLibraries();
    } catch (e) {
      if (codeOf(e) !== "exists") {
        this.showNotice("info", `Could not make "${name}": ${errText(e)}`);
        return;
      }
    }
    await this.open(library, path, undefined, true);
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
  /** Drop the cached blob URL of one file (it changed on disk), or of every file of a library (its last tab closed). */
  private revokeFiles(library: string, path?: string) {
    for (const [k, url] of [...this.fileUrls]) {
      if (k === `${library}\n${path}` || (path === undefined && k.startsWith(`${library}\n`))) {
        URL.revokeObjectURL(url);
        this.fileUrls.delete(k);
      }
    }
  }
  private async loadNote(tab: Tab, target: string): Promise<string | null> {
    const r = this.index.resolve({ library: tab.library, path: this.fromPath(tab) }, refOf(target));
    const hit = r.status === "resolved" && r.library ? { library: r.library, path: r.path } : this.resolveLink(tab.library, linkTargetName(target));
    if (!hit) return null;
    try {
      return parseNote((await this.platform.store.read(hit.library, hit.path)).bytes).body;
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

  /**
   * Save each file into `<note>.assets/` and put an embed for it at the cursor (or `at`), cursor after it. Names are
   * reserved before the first await on them, so two pastes at once get distinct names (review r1 item 4); a file that
   * does not land gets no embed, the ones that did keep theirs, and a notice says which failed.
   */
  private async attach(tab: Tab, files: File[], naming: "paste" | "own-name", at?: number) {
    const key = ++this.pendingSeq;
    const pos = at ?? (this.view && this.activeId === tab.id ? this.view.state : tab.state).selection.main.head;
    this.dispatchTo(tab, { effects: addPending.of({ key, pos }) });
    const embeds: string[] = [];
    const failed: { name: string; error: unknown }[] = [];
    try {
      // A note's attachment first saves the note if it has never been saved.
      if (!tab.path) {
        try {
          await tab.autosave.flush();
        } catch (e) {
          throw new Error(`the note is not saved yet (${errText(e)})`, { cause: e });
        }
      }
      if (!tab.path || !tab.library) throw new Error("Type a title first: the note is not saved yet");
      const library = tab.library;
      const notePath = tab.path;
      const folder = assetsFolderOf(notePath);
      let listed: string[] = [];
      try {
        listed = (await this.platform.store.list(library, folder)).map((x) => x.name);
      } catch {
        listed = [];
      }
      for (const f of files) {
        try {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const pick = (taken: Set<string>) => (naming === "paste" && f.type.startsWith("image/") ? pasteImageName(new Date(), taken, f.type) : assetFileName(f.name, taken));
          const name = await this.createAsset(library, folder, listed, pick, bytes);
          listed.push(name);
          embeds.push(assetEmbed(notePath, name));
        } catch (e) {
          failed.push({ name: f.name || "file", error: e });
        }
      }
    } catch (e) {
      failed.push({ name: "", error: e });
    }
    const state = this.view && this.activeId === tab.id ? this.view.state : tab.state;
    if (embeds.length) {
      const p = state.field(pendingField).get(key) ?? state.selection.main.head;
      const insert = embeds.join(naming === "paste" ? "" : "\n");
      this.dispatchTo(tab, { changes: { from: p, insert }, selection: EditorSelection.cursor(p + insert.length), effects: dropPending.of(key) });
    } else this.dispatchTo(tab, { effects: dropPending.of(key) });
    if (failed.length) {
      const what = failed.map((x) => (x.name ? `${x.name} (${errText(x.error)})` : errText(x.error))).join(", ");
      tab.error = `Not attached: ${what}`;
      this.showNotice("info", embeds.length ? `Not attached: ${what}. ${embeds.length === 1 ? "The other file was" : `The other ${embeds.length} files were`} attached.` : `Not attached: ${what}`);
    }
  }

  // ---- T9: inserts from Jolt, the clips and Frag ------------------------------------------------------------------
  /**
   * Insert text that `produce` makes asynchronously at the tab's cursor as it is now (a selection is replaced), mapped through any
   * typing meanwhile; the cursor ends after it and the editor has the focus. `produce` answering null or "" inserts nothing. A
   * rejection inserts nothing and is passed on.
   */
  async insertLater(tabId: string, produce: (tab: Tab) => Promise<string | null>): Promise<boolean> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return false;
    const sel = (this.view && this.activeId === tab.id ? this.view.state : tab.state).selection.main;
    const a = ++this.pendingSeq;
    const b = ++this.pendingSeq;
    this.dispatchTo(tab, { effects: [addPending.of({ key: a, pos: sel.from }), addPending.of({ key: b, pos: sel.to })] });
    let text: string | null = null;
    try {
      text = await produce(tab);
    } finally {
      const state = this.view && this.activeId === tab.id ? this.view.state : tab.state;
      const from = state.field(pendingField).get(a);
      const to = state.field(pendingField).get(b);
      const drop = [dropPending.of(a), dropPending.of(b)];
      if (this.tabs.includes(tab) && text && from !== undefined && to !== undefined) {
        const end = Math.max(from, to);
        this.dispatchTo(tab, { changes: { from, to: end, insert: text }, selection: EditorSelection.cursor(from + text.length), effects: drop });
      } else if (this.tabs.includes(tab)) this.dispatchTo(tab, { effects: drop });
      if (this.activeId === tab.id) this.focusEditor();
    }
    return !!text;
  }
  /**
   * T10: insert `text` as a block of its own at the tab's cursor (Insert into note): a newline first when the cursor is not at the
   * start of a line, one after the text. It goes through the editor like typing, so the normal autosave saves it. Focus returns to
   * the editor when the tab is the active one.
   */
  insertBlock(tabId: string, text: string): boolean {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return false;
    const state = this.view && this.activeId === tab.id ? this.view.state : tab.state;
    const pos = state.selection.main.head;
    const insert = (pos === state.doc.lineAt(pos).from ? "" : "\n") + text + "\n";
    this.dispatchTo(tab, { changes: { from: pos, insert }, selection: EditorSelection.cursor(pos + insert.length), userEvent: "input" });
    if (this.activeId === tab.id) this.focusEditor();
    return true;
  }
  /** T10: the active tab's selected text (the main selection), "" when there is none. */
  selectedText(tabId: string): string {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return "";
    const state = this.view && this.activeId === tab.id ? this.view.state : tab.state;
    const sel = state.selection.main;
    return sel.empty ? "" : state.sliceDoc(sel.from, sel.to);
  }
  /** T10: the tab's note text after the front matter as the file would hold it (the editor's text, with the note's line ends). */
  bodyText(tabId: string): string {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return "";
    const text = this.view && this.activeId === tab.id ? this.view.state.doc.toString() : tab.text;
    return toFileText(text, tab.eol);
  }
  /** Save bytes into the tab's `<note>.assets/` (the note is saved first if it never was, as T5); the names used, in order. */
  async saveAssets(tab: Tab, items: { bytes: Uint8Array; pick: (taken: Set<string>) => string }[]): Promise<string[]> {
    if (!items.length) return [];
    if (!tab.path) {
      try {
        await tab.autosave.flush();
      } catch (e) {
        throw new Error(`the note is not saved yet (${errText(e)})`, { cause: e });
      }
    }
    if (!tab.path || !tab.library) throw new Error("Type a title first: the note is not saved yet");
    const library = tab.library;
    const folder = assetsFolderOf(tab.path);
    let listed: string[];
    try {
      listed = (await this.platform.store.list(library, folder)).map((x) => x.name);
    } catch {
      listed = [];
    }
    const names: string[] = [];
    for (const it of items) {
      const name = await this.createAsset(library, folder, listed, it.pick, it.bytes);
      listed.push(name);
      names.push(name);
    }
    return names;
  }

  /** Create `<folder>/<name>` with a name nobody else is creating now; a name taken on disk moves to the next one. */
  private async createAsset(library: string, folder: string, listed: string[], pick: (taken: Set<string>) => string, bytes: Uint8Array): Promise<string> {
    const prefix = `${library}\n${folder}/`;
    const taken = new Set(listed);
    for (let tries = 0; tries < 100; tries++) {
      for (const r of this.reserved) if (r.startsWith(prefix)) taken.add(r.slice(prefix.length));
      const name = pick(taken);
      const k = prefix + name;
      this.reserved.add(k);
      try {
        await this.platform.store.create(library, `${folder}/${name}`, bytes);
        return name;
      } catch (e) {
        if (codeOf(e) !== "exists") throw e;
        taken.add(name);
      } finally {
        this.reserved.delete(k);
      }
    }
    throw new Error(`exists: ${folder}`);
  }
  // ---- T6: link batches and Properties ------------------------------------------------------------------------
  /** Save every open tab of a library now (a rename with link updates reads the files next). */
  async flushLibrary(library: string): Promise<void> {
    if (this.view && this.active && this.view.state.facet(tabId) === this.active.id) this.active.state = this.view.state;
    await Promise.all(
      this.tabs
        .filter((t) => t.library === library && t.path && !t.conflict)
        .map(async (t) => {
          try {
            await t.autosave.flush();
          } catch {
            /* that tab says why; the batch then finds its rev unchanged or stops */
          }
        }),
    );
  }
  /** A note the app wrote outside its tab (a link rewrite, an Undo): clean tabs take the bytes without a banner. */
  applyWritten(library: string, path: string, bytes: Uint8Array, rev: string) {
    for (const t of this.tabs.filter((x) => x.library === library && x.path === path)) {
      if (t.autosave.dirty || t.conflict) continue;
      this.applyFile(t, bytes, rev);
    }
    this.emit();
  }
  /** The front matter text between the fences, exactly as in the file ("" when there is none). */
  rawFrontMatter(tab: Tab): string {
    if (!tab.bytes) return "";
    const text = dec.decode(tab.bytes).replace(/^\uFEFF/, "");
    const r = frontMatterRange(text);
    return r ? text.slice(r.start, r.end) : "";
  }
  /**
   * Change the front matter of a tab's note and save it the normal way (`stampForSave`: `updated` changes). `edit`
   * returns the new note, or a message when it refuses. Returns null when done (or nothing changed), else the message.
   */
  editFrontMatter(id: string, edit: (note: Note) => Note | string): Promise<string | null> {
    // One Properties edit at a time per tab: each starts from the bytes the one before it wrote.
    const prev = this.fmQueue.get(id) ?? Promise.resolve(null);
    const run = prev.then(() => this.editFrontMatterNow(id, edit));
    this.fmQueue.set(id, run);
    return run;
  }
  private fmQueue = new Map<string, Promise<string | null>>();
  private async editFrontMatterNow(id: string, edit: (note: Note) => Note | string): Promise<string | null> {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return null;
    try {
      await tab.autosave.flush();
    } catch (e) {
      return `Not saved: ${errText(e)}`;
    }
    if (tab.conflict) return "Not saved: the note changed on disk";
    if (!tab.library || !tab.path || !tab.bytes || !tab.rev) return "Type a title first: the note is not saved yet";
    const before = tab.bytes;
    const next = edit(parseNote(before));
    if (typeof next === "string") return next;
    if (sameBytes(next.raw, before)) return null;
    const now = new Date().toISOString();
    const bytes = stampForSave(next, now).raw.slice();
    try {
      const r = await this.platform.store.write(tab.library, tab.path, bytes, { baseRev: tab.rev });
      if (!r.ok) {
        tab.conflict = true;
        this.emit();
        return "Not saved: the note changed on disk";
      }
      const library = tab.library;
      const path = tab.path;
      this.lastSavedAt = now;
      this.index.saved(library, path, bytes);
      for (const t of this.tabs.filter((x) => x.library === library && x.path === path)) {
        if (t === tab || (!t.autosave.dirty && !t.conflict)) this.applyFile(t, bytes, r.rev);
      }
      this.emit();
      return null;
    } catch (e) {
      tab.error = `Not saved: ${errText(e)}`;
      this.emit();
      return tab.error;
    }
  }
  /**
   * Properties form: set (or with undefined, remove) front-matter keys; only those keys' lines change. A note whose
   * front matter has its fences but does not parse is refused (review r1 must-fix 2): nothing is written, nothing is
   * repaired; Raw YAML Apply is the way out.
   */
  setProperties(id: string, changes: Record<string, unknown>): Promise<string | null> {
    const tab = this.tabs.find((t) => t.id === id);
    if (tab && frontMatterBroken(tab.bytes)) return Promise.resolve(FRONT_MATTER_REFUSAL);
    return this.editFrontMatter(id, (note) => {
      if (frontMatterBroken(note.raw)) return FRONT_MATTER_REFUSAL;
      const fm = note.frontMatter ?? {};
      const real: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(changes)) if (v !== undefined || k in fm) real[k] = v;
      return Object.keys(real).length ? updateFrontMatter(note, real) : note;
    });
  }
  /** Raw YAML Apply: the typed text becomes the front matter, as typed. Text that is not YAML (or not a mapping) is refused. */
  applyRawYaml(id: string, yaml: string): Promise<string | null> {
    return this.editFrontMatter(id, (note) => {
      const doc = parseDocument(yaml);
      if (doc.errors.length) return `Not YAML: ${doc.errors[0].message.split("\n")[0]}`;
      if (doc.contents !== null && !isMap(doc.contents)) return "Not YAML front matter: it must be keys with values";
      const full = dec.decode(note.raw);
      const bom = full.startsWith("\uFEFF") ? "\uFEFF" : "";
      const text = full.slice(bom.length);
      const eol = text.split("\n")[0].endsWith("\r") ? "\r\n" : "\n";
      let y = yaml.replace(/\r\n/g, "\n").replace(/\n/g, eol);
      if (y !== "" && !y.endsWith(eol)) y += eol;
      const r = frontMatterRange(text);
      let out: string;
      if (r) out = bom + text.slice(0, r.start) + y + text.slice(r.end);
      else if (y.trim() === "") return note;
      else out = bom + "---" + eol + y + "---" + eol + text;
      return parseNote(enc.encode(out));
    });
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
