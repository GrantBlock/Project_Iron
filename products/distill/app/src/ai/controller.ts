// SPDX-License-Identifier: AGPL-3.0-only
// T10: the page's side of Distill actions and AI (test/T10-CONTRACT.md "UI ids and behaviour"). Not React: the shell subscribes.
// It asks `platform.ai.status()` at start and every 4 s (A, as T9), keeps the AI notes of the active note (`<note>.assets/ai-notes.md`,
// read when the note becomes active and before each write), runs the five AI actions one request at a time per note, and the no-AI
// actions (Outline, Collect actions, Collect highlights). No request is ever made except by a click: opening, editing, saving and
// idling send nothing. An AI action writes only the AI notes file, always with `origin: "ai"`; the note itself is never written by it.
import { fileNameFor, parseNote, stampForSave } from "../model";
import type { Tab, Workspace } from "../editor/workspace";
import { uniqueForm } from "../index/forms";
import type { AiStatus, Platform } from "../platform/types";
import { expandSection } from "../shell/panelSections";
import { actionsBody, collectHighlights, collectTasks, collectedName, highlightsBody } from "./collect";
import {
  actionAllowed,
  addEntry,
  aiAvailability,
  aiCallout,
  aiNotesPath,
  aiRequest,
  aiTime,
  noteIdOf,
  parseAiNotes,
  removeEntry,
  suggestionText,
  type AiAction,
  type AiEntry,
  type AiMode,
} from "./model";

/** How often the page asks which AI service answers (A, as T9's integrations). */
export const AI_STATUS_POLL_MS = 4000;
/** The menu's hint when no AI service is set up (contract, exact). */
export const NO_AI_HINT = "Turn on an AI service in Settings to Summarize and Extract.";
export const BUSY_REASON = "Working: one request at a time for this note";
export const NO_FILE_REASON = "Save the note first: it has no file yet";

export type AiShellMode = AiMode | "legacy";
export interface AiState { mode: AiShellMode; busy: boolean; entries: number }
export type CollectScope = "note" | "folder" | "tag";
export interface CollectDialogState { seq: number; tabId: string; folders: string[]; tags: string[]; libraryName: string }

/** The actions that send the selection when there is one (A): Summarize, Extract actions, Distill selection. */
const TAKES_SELECTION = new Set<AiAction>(["summarize", "extract-actions", "distill-selection"]);

const enc = new TextEncoder();
const dec = new TextDecoder();
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown) => errText(e).split(":")[0];
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const dirOf = (p: string) => p.split("/").slice(0, -1).join("/");
const baseOf = (p: string) => p.split("/").pop() ?? p;

export interface AiHost {
  /** Show the right sidebar (an expanded section must be visible). */
  showRight(): void;
}

interface NoteFile { key: string; library: string; path: string; text: string | null }

export class AiController {
  /** undefined = not answered yet (the shell is drawn as the old one until then, A). */
  status: AiStatus | null | undefined = undefined;
  menuOpen = false;
  collect: CollectDialogState | null = null;
  host: AiHost | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private asking = false;
  private started = false;
  private busy = new Set<string>();
  private errors = new Map<string, string>();
  private file: NoteFile | null = null;
  private loadSeq = 0;
  private collectSeq = 0;
  private offWs: (() => void) | null = null;

  constructor(
    private platform: Platform,
    private ws: Workspace,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  // ---- availability ------------------------------------------------------------------------------------------------------------------
  get mode(): AiShellMode {
    if (this.status === undefined || this.status === null) return "legacy";
    return aiAvailability(this.status).mode;
  }
  /** "Netting core" / "Claude" while AI is available. */
  get label(): string | null {
    return this.status ? aiAvailability(this.status).label : null;
  }
  get available(): boolean {
    return this.mode === "core" || this.mode === "claude";
  }
  /** The AI notes section is drawn unless the bridge says no service is set up (`none`); the old shell keeps it (A). */
  get showsAiNotes(): boolean {
    return this.mode !== "none";
  }

  start() {
    if (this.started) return;
    this.started = true;
    void this.askStatus();
    this.timer = setInterval(() => void this.askStatus(), AI_STATUS_POLL_MS);
    const offWs = this.ws.subscribe(() => this.follow());
    // Review r1 should-fix 5: a change to the active note's own ai-notes.md made elsewhere (a sync, another program) reloads the list.
    const onExternal = (library: string, e: { path: string }) => {
      const f = this.file;
      if (f && f.library === library && e.path === aiNotesPath(f.path)) void this.reload(f.key, f.library, f.path);
    };
    this.ws.externalObservers.add(onExternal);
    this.offWs = () => {
      offWs();
      this.ws.externalObservers.delete(onExternal);
    };
    this.follow();
  }
  stop() {
    this.started = false;
    clearInterval(this.timer);
    this.offWs?.();
    this.offWs = null;
  }
  async askStatus(): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    try {
      const s = await this.platform.ai.status();
      const before = this.status;
      if (before !== undefined && (before === null ? s === null : s !== null && s.host === before.host && s.claude === before.claude)) return;
      this.status = s === null ? null : { host: s.host, claude: s.claude };
      this.emit();
    } finally {
      this.asking = false;
    }
  }

  state(): AiState {
    const key = this.activeKey();
    const entries = key && this.file?.key === key && this.mode !== "none" ? parseAiNotes(this.file.text ?? "").length : 0;
    return { mode: this.mode, busy: !!key && this.busy.has(key), entries };
  }

  // ---- the active note's AI notes ------------------------------------------------------------------------------------------------------
  private keyOf(tab: Tab | null | undefined): string | null {
    return tab?.library && tab.path ? `${tab.library}\n${tab.path}` : null;
  }
  private activeKey(): string | null {
    return this.keyOf(this.ws.active);
  }
  /** A note became active: read its AI notes file (a read of a file, never an AI request). */
  private follow() {
    const tab = this.ws.active;
    const key = this.keyOf(tab);
    if (!key || !tab?.library || !tab.path) {
      if (this.file) {
        this.file = null;
        this.emit();
      }
      return;
    }
    if (this.file?.key === key) return;
    this.file = { key, library: tab.library, path: tab.path, text: null };
    this.emit();
    void this.reload(key, tab.library, tab.path);
  }
  private async readNotes(library: string, path: string): Promise<{ text: string; rev: string } | null> {
    try {
      const r = await this.platform.store.read(library, aiNotesPath(path));
      return { text: dec.decode(r.bytes), rev: r.rev };
    } catch (e) {
      if (codeOf(e) === "not-found") return null;
      throw e;
    }
  }
  private async reload(key: string, library: string, path: string) {
    const seq = ++this.loadSeq;
    let text: string | null;
    try {
      text = (await this.readNotes(library, path))?.text ?? null;
    } catch {
      text = null;
    }
    if (seq !== this.loadSeq || this.file?.key !== key) return;
    this.file = { key, library, path, text };
    this.emit();
  }
  /** The AI notes of the active note, newest first. */
  entries(): AiEntry[] {
    const key = this.activeKey();
    return key && this.file?.key === key ? parseAiNotes(this.file.text ?? "") : [];
  }
  isBusy(tab: Tab | null | undefined = this.ws.active): boolean {
    const k = this.keyOf(tab);
    return !!k && this.busy.has(k);
  }
  error(tab: Tab | null | undefined = this.ws.active): string | null {
    const k = this.keyOf(tab);
    return k ? (this.errors.get(k) ?? null) : null;
  }
  aiEnabled(tab: Tab | null | undefined = this.ws.active): boolean {
    return tab?.note?.ai === "enabled";
  }

  /**
   * Write the AI notes file with `change` applied to its current text (read again first; created when absent). The only write an AI
   * action makes, always with `origin: "ai"`. One retry when the file changed between the read and the write.
   */
  private async writeNotes(library: string, path: string, change: (text: string) => string): Promise<string> {
    const target = aiNotesPath(path);
    for (let attempt = 0; ; attempt++) {
      const cur = await this.readNotes(library, path);
      const next = change(cur?.text ?? "");
      try {
        if (cur) {
          const r = await this.platform.store.write(library, target, enc.encode(next), { baseRev: cur.rev, origin: "ai" });
          if (!r.ok) {
            if (attempt < 1) continue;
            throw new Error("conflict: the AI notes file changed meanwhile; try again");
          }
        } else {
          await this.platform.store.create(library, target, enc.encode(next), { origin: "ai" });
        }
      } catch (e) {
        if (codeOf(e) === "exists" && attempt < 1) continue;
        throw e;
      }
      const key = `${library}\n${path}`;
      if (this.file?.key === key) this.file = { ...this.file, text: next };
      return next;
    }
  }

  // ---- the menu ----------------------------------------------------------------------------------------------------------------------
  openMenu() {
    this.menuOpen = true;
    this.emit();
  }
  closeMenu() {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.emit();
    this.ws.focusEditor();
  }
  toggleMenu() {
    if (this.menuOpen) this.closeMenu();
    else this.openMenu();
  }
  /** Why an AI action cannot run on the active note now, or null. */
  reasonFor(action: AiAction, tab: Tab | null | undefined = this.ws.active): string | null {
    if (!tab) return "Open a note first";
    if (!tab.path || !tab.library) return NO_FILE_REASON;
    if (this.isBusy(tab)) return BUSY_REASON;
    const src = tab.note?.frontMatter?.source as { app?: unknown } | undefined;
    const ok = actionAllowed(action, { selection: this.ws.selectedText(tab.id), fragSource: !!src && typeof src === "object" && src.app === "frag" });
    return ok.ok ? null : ok.reason;
  }

  // ---- the AI actions ----------------------------------------------------------------------------------------------------------------
  /** One request for the active note (a click; a second one while it runs sends nothing). */
  async run(action: AiAction): Promise<void> {
    const tab = this.ws.active;
    if (!tab || !this.available || this.reasonFor(action, tab) !== null) return;
    const library = tab.library!;
    const path = tab.path!;
    const key = `${library}\n${path}`;
    const selection = TAKES_SELECTION.has(action) ? this.ws.selectedText(tab.id) : "";
    const req = aiRequest({ action, noteId: noteIdOf({ id: tab.note?.frontMatter?.id, library, path }), selection, input: this.ws.bodyText(tab.id) });
    this.busy.add(key);
    this.errors.delete(key);
    this.host?.showRight();
    expandSection("ai-notes");
    this.emit();
    try {
      const r = await this.platform.ai.run(req);
      const text = action === "suggest" ? suggestionText(r.text, this.tagsInUse(library)) : r.text;
      const entry: AiEntry = { action, service: r.service, time: aiTime(new Date()), text };
      if (action === "distill-selection") entry.from = selection;
      await this.writeNotes(library, path, (cur) => addEntry(cur, entry));
      const manual = !this.aiEnabled(this.ws.tabs.find((t) => t.library === library && t.path === path) ?? tab);
      this.ws.showNotice("info", manual ? "Added to AI notes · body unchanged (manual note)" : "Added to AI notes · Insert into note is yours to click");
    } catch (e) {
      this.errors.set(key, errText(e));
    } finally {
      this.busy.delete(key);
      this.emit();
    }
  }
  /**
   * T16: a finished transcription becomes an AI notes entry of its note (action `transcript`, service Netting core), through the same write
   * path as every AI action (`origin: "ai"`, the AI notes file only; the note's body is never written). The section opens.
   */
  async addTranscript(library: string, path: string, text: string): Promise<void> {
    const key = `${library}\n${path}`;
    this.host?.showRight();
    expandSection("ai-notes");
    try {
      await this.writeNotes(library, path, (cur) => addEntry(cur, { action: "transcript", service: "core", time: aiTime(new Date()), text }));
      this.errors.delete(key);
    } catch (e) {
      this.errors.set(key, errText(e));
    }
    this.emit();
  }
  /** The tags in use in a library (T6's index), for Suggest title and tags. */
  private tagsInUse(library: string): string[] {
    const idx = this.ws.index.index(library);
    return idx ? [...new Set(idx.notes().flatMap((n) => n.tags))] : [];
  }

  copy(index: number) {
    const e = this.entries()[index];
    if (!e) return;
    void navigator.clipboard?.writeText(e.text).catch(() => undefined);
  }
  async remove(index: number): Promise<void> {
    const tab = this.ws.active;
    if (!tab?.library || !tab.path) return;
    const want = this.entries()[index];
    if (!want) return;
    const key = `${tab.library}\n${tab.path}`;
    try {
      await this.writeNotes(tab.library, tab.path, (cur) => {
        // The file as it is now: the same entry, found again if the file changed since it was drawn.
        const list = parseAiNotes(cur);
        const at = list[index] && same(list[index]!, want) ? index : list.findIndex((x) => same(x, want));
        return at < 0 ? cur : removeEntry(cur, at);
      });
      this.errors.delete(key);
    } catch (e) {
      this.errors.set(key, errText(e));
    }
    this.emit();
  }
  /** Insert into note: only in an AI-enabled note, at the cursor, through the editor (the normal autosave saves it). */
  insert(index: number) {
    const tab = this.ws.active;
    const e = this.entries()[index];
    if (!tab || !e || !this.aiEnabled(tab)) return;
    this.ws.insertBlock(tab.id, aiCallout(e));
  }

  /** The toolbar's AI toggle: the note's front matter `ai` between manual and enabled (the Properties path). */
  async toggleAi(): Promise<void> {
    const tab = this.ws.active;
    if (!tab) return;
    const next = this.aiEnabled(tab) ? "manual" : "enabled";
    const err = await this.ws.setProperties(tab.id, { ai: next });
    if (err) this.ws.showNotice("info", err);
    this.emit();
  }

  // ---- the no-AI actions -------------------------------------------------------------------------------------------------------------
  outline() {
    this.host?.showRight();
    expandSection("outline");
  }
  /** Collect actions: the scope dialog (folders that hold notes, tags in use of the active note's library). */
  openCollect() {
    const tab = this.ws.active;
    if (!tab?.library) return;
    const lib = this.ws.libraries.find((l) => l.id === tab.library);
    const folders = new Set<string>([""]);
    for (const p of lib?.notes ?? []) {
      const parts = p.split("/").slice(0, -1);
      for (let i = 1; i <= parts.length; i++) folders.add(parts.slice(0, i).join("/"));
    }
    this.collect = { seq: ++this.collectSeq, tabId: tab.id, folders: [...folders].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b))), tags: this.tagsInUse(tab.library).sort(), libraryName: lib?.name ?? tab.library };
    this.emit();
  }
  closeCollect() {
    if (!this.collect) return;
    this.collect = null;
    this.emit();
    this.ws.focusEditor();
  }
  /** Read the notes' files as saved (open tabs of the library are saved first). */
  private async texts(library: string, paths: string[]): Promise<{ path: string; text: string }[]> {
    await this.ws.flushLibrary(library).catch(() => undefined);
    const out: { path: string; text: string }[] = [];
    for (const p of paths) {
      try {
        out.push({ path: p, text: dec.decode((await this.platform.store.read(library, p)).bytes) });
      } catch {
        /* a note that cannot be read adds nothing (A) */
      }
    }
    return out;
  }
  async runCollect(scope: CollectScope, target: string): Promise<void> {
    const d = this.collect;
    const tab = this.ws.tabs.find((t) => t.id === d?.tabId) ?? this.ws.active;
    this.collect = null;
    this.emit();
    if (!tab?.library) return;
    const library = tab.library;
    const notes = this.ws.libraries.find((l) => l.id === library)?.notes ?? [];
    let paths: string[];
    let folder: string;
    let prefix = "Actions from";
    let base: string;
    if (scope === "note") {
      if (!tab.path) {
        this.ws.showNotice("info", NO_FILE_REASON);
        return;
      }
      paths = [tab.path];
      folder = dirOf(tab.path);
      base = this.ws.titleOf(tab);
    } else if (scope === "folder") {
      paths = notes.filter((p) => target === "" || p.startsWith(`${target}/`));
      folder = target;
      base = target === "" ? (d?.libraryName ?? library) : baseOf(target);
    } else {
      const t = target.toLowerCase();
      paths = this.ws.index.notesWithTag(t).filter((n) => n.library === library).map((n) => n.path);
      folder = "";
      prefix = "Actions from tag";
      base = target;
    }
    paths = [...new Set(paths)].sort();
    const items = (await this.texts(library, paths)).flatMap(({ path, text }) => collectTasks(text).map((x) => ({ text: x.text, line: x.line, source: uniqueForm(notes.length ? notes : [path], path) })));
    await this.makeNote(library, folder, prefix, base, actionsBody(`${prefix} ${base}`, items));
  }
  async runHighlights(): Promise<void> {
    const tab = this.ws.active;
    if (!tab?.library) return;
    if (!tab.path) {
      this.ws.showNotice("info", NO_FILE_REASON);
      return;
    }
    const library = tab.library;
    const path = tab.path;
    const notes = this.ws.libraries.find((l) => l.id === library)?.notes ?? [];
    const base = this.ws.titleOf(tab);
    const [file] = await this.texts(library, [path]);
    const source = uniqueForm(notes.length ? notes : [path], path);
    const items = file ? collectHighlights(file.text).map((h) => ({ ...h, source })) : [];
    await this.makeNote(library, dirOf(path), "Highlights from", base, highlightsBody(`Highlights from ${base}`, items));
  }
  /** A new note with the T9 new-note rules (front matter id, created, updated), opened in a tab; a taken name gets " 2", " 3" … */
  private async makeNote(library: string, folder: string, prefix: string, base: string, body: string) {
    const notes = this.ws.libraries.find((l) => l.id === library)?.notes ?? [];
    const taken = new Set(notes.filter((p) => dirOf(p) === folder).map(baseOf));
    const bytes = stampForSave(parseNote(enc.encode(body)), new Date().toISOString()).raw.slice();
    const stem = fileNameFor(base);
    for (let tries = 0; tries < 50; tries++) {
      const name = collectedName(prefix, stem, taken);
      const path = join(folder, name);
      try {
        const { rev } = await this.platform.store.create(library, path, bytes);
        this.ws.openCreated(library, path, bytes, rev);
        this.ws.index.saved(library, path, bytes);
        this.ws.listener?.changed(library, [path]);
        void this.ws.refreshLibraries();
        return;
      } catch (e) {
        if (codeOf(e) === "exists") {
          taken.add(name);
          continue;
        }
        this.ws.showNotice("info", `The note was not made: ${errText(e)}`);
        return;
      }
    }
  }
}

const same = (a: AiEntry, b: AiEntry) => a.action === b.action && a.service === b.service && a.time === b.time && a.text === b.text && a.from === b.from;
