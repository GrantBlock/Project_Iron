// SPDX-License-Identifier: AGPL-3.0-only
// T9: the page's side of the integrations (test/T9-CONTRACT.md "UI ids and behaviour"). Not React: the shell subscribes. It asks
// `platform.integrations.status()` at start and every 4 s (A), keeps the Jolt clipboard section's list, and runs Insert file, a clip's
// insert, Send to Collide, Reveal in Jolt, Insert from Frag and New note from a Frag session over the Workspace. The Agent gates Insert
// file, Send to Collide and Reveal in Jolt; the host gates the clips and Frag.
import { fileNameFor, parseNote, stampForSave, updateFrontMatter } from "../model";
import { assetEmbed, assetFileName } from "../editor/assets";
import { FRONT_MATTER_REFUSAL, frontMatterBroken, type Tab, type Workspace } from "../editor/workspace";
import type { Clip, FragSession, FragSessionInfo, IntegrationStatus, Platform } from "../platform/types";
import { HANDOFF_APP } from "../model/apps";
import { clipImageName, fragBlock, fragNoteBody, fragSource, joltLink } from "./model";

/** How often the page asks which backends answer (A, like the libraries). */
export const STATUS_POLL_MS = 4000;
/** How often an open Clipboard section asks the host again (A). */
export const CLIPS_POLL_MS = 10_000;
const CLIPS_KEY = "distill.clips";

export const NEEDS_AGENT_TEXT = "needs the Netting Agent, which is not running on this PC";
export const NEEDS_HOST_TEXT = "needs the Netting host, which is not reachable";

export interface IntegrationsState { agent: boolean; host: boolean; clips: number }
export interface ClipsView {
  open: boolean;
  /** null = not asked yet (or no host). */
  list: Clip[] | null;
  /** Clips this page dropped because Jolt flagged them as secrets. */
  hidden: number;
  /** The last fetch failed (text names the host). */
  error: string | null;
}
export interface FragDialogState {
  /** Bumped at every open, so the dialog starts fresh. */
  seq: number;
  tabId: string;
  /** The host's sessions (asked once per open; null while asked). */
  sessions: FragSessionInfo[] | null;
  error: string | null;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const enc = new TextEncoder();

function loadOpen(): boolean {
  try {
    const v = localStorage.getItem(CLIPS_KEY);
    return v === null ? false : (JSON.parse(v) as { open?: unknown }).open === true;
  } catch {
    return false;
  }
}

export interface IntegrationsHost {
  /** Where a new note goes (T4's rule: the selected folder, else the first reachable Shared library, else the first Local one). */
  createTarget(): { library: string; folder: string; notice?: string } | null;
  /** A sidebar notice (Reveal in Jolt). */
  sidebarNotice(text: string): void;
  /** Show the right sidebar (Insert clip opens its Clipboard section). */
  showRight(): void;
}

export class Integrations {
  status: IntegrationStatus = { agent: false, host: false };
  clips: ClipsView = { open: loadOpen(), list: null, hidden: 0, error: null };
  frag: FragDialogState | null = null;
  host: IntegrationsHost | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private statusTimer: ReturnType<typeof setInterval> | undefined;
  private clipsTimer: ReturnType<typeof setInterval> | undefined;
  private asking = false;
  private fetchSeq = 0;
  private fragSeq = 0;
  private started = false;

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

  state(): IntegrationsState {
    return { agent: this.status.agent, host: this.status.host, clips: this.clips.open && this.status.host && this.clips.list ? this.clips.list.length : 0 };
  }

  // ---- status ------------------------------------------------------------------------------------------------------------------------
  start() {
    if (this.started) return;
    this.started = true;
    void this.askStatus();
    this.statusTimer = setInterval(() => void this.askStatus(), STATUS_POLL_MS);
    this.clipsTimer = setInterval(() => {
      if (this.clips.open && this.status.host && (typeof document === "undefined" || document.visibilityState !== "hidden")) void this.fetchClips();
    }, CLIPS_POLL_MS);
  }
  stop() {
    this.started = false;
    clearInterval(this.statusTimer);
    clearInterval(this.clipsTimer);
  }
  async askStatus(): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    try {
      const s = await this.platform.integrations.status();
      const before = this.status;
      if (s.agent === before.agent && s.host === before.host) return;
      this.status = { agent: s.agent, host: s.host };
      if (!s.host) {
        // Review r1 should-fix 3: a fetch still in flight cannot fill the list again once the host is gone.
        this.fetchSeq++;
        this.clips = { ...this.clips, list: null, hidden: 0, error: null };
      }
      this.emit();
      // A host that came back: an open section lists again at once.
      if (s.host && !before.host && this.clips.open) void this.fetchClips();
    } finally {
      this.asking = false;
    }
  }

  // ---- the Clipboard section ---------------------------------------------------------------------------------------------------------
  setClipsOpen(open: boolean) {
    if (this.clips.open === open) return;
    this.clips = { ...this.clips, open };
    try {
      localStorage.setItem(CLIPS_KEY, JSON.stringify({ open }));
    } catch {
      /* private mode: the state lasts for this session */
    }
    this.emit();
    if (open && this.status.host) void this.fetchClips();
  }
  /** The toolbar's Insert clip: the right sidebar and its Clipboard section open. */
  showClips() {
    this.host?.showRight();
    if (this.clips.open) void this.fetchClips();
    else this.setClipsOpen(true);
  }
  async fetchClips(): Promise<void> {
    if (!this.status.host) return;
    const seq = ++this.fetchSeq;
    try {
      const r = await this.platform.integrations.listClips(50);
      if (seq !== this.fetchSeq || !this.status.host) return;
      // Review r1 nit 1: the same clips as before keep the list (and its thumbnails), so a refresh does not redraw them.
      const same = (a: Clip[], b: Clip[]) => a.length === b.length && a.every((c, i) => c.id === b[i].id && c.createdAt === b[i].createdAt && c.text === b[i].text);
      const list = this.clips.list && same(this.clips.list, r.clips) ? this.clips.list : r.clips;
      if (list === this.clips.list && r.hidden === this.clips.hidden && this.clips.error === null) return;
      this.clips = { ...this.clips, list, hidden: r.hidden, error: null };
    } catch (e) {
      if (seq !== this.fetchSeq) return;
      this.clips = { ...this.clips, list: null, hidden: 0, error: `The clips could not be read from the Netting host: ${errText(e)}` };
    }
    this.emit();
  }
  /** A card's click: the clip at the cursor of the active tab (text as is; an image saved into `.assets/` and embedded). */
  async insertClip(clip: Clip): Promise<void> {
    const tab = this.ws.active;
    if (!tab) return;
    try {
      await this.ws.insertLater(tab.id, async (t) => {
        if (clip.kind !== "image") return clip.text ?? "";
        if (!clip.bytes) return null;
        const [name] = await this.ws.saveAssets(t, [{ bytes: clip.bytes, pick: (taken) => clipImageName(new Date(), taken, clip.mime) }]);
        return assetEmbed(t.path!, name);
      });
    } catch (e) {
      this.ws.showNotice("info", `The clip was not inserted: ${errText(e)}`);
    }
  }

  // ---- the Agent ---------------------------------------------------------------------------------------------------------------------
  /** Insert file: Jolt's picker (the Agent shows it), then a link to the Jolt path at the cursor; nothing is copied (O4). */
  async insertFile(tab: Tab): Promise<void> {
    try {
      await this.ws.insertLater(tab.id, async () => {
        const pick = await this.platform.integrations.jolt.pick({ types: ["*"] });
        return pick ? joltLink(pick) : null;
      });
    } catch (e) {
      this.ws.showNotice("info", `Jolt could not insert a file: ${errText(e)}`);
    }
  }
  /** Send to Collide (O12): unsaved text saved first, then the note's library and path; nothing is read back. */
  async sendNote(tab: Tab): Promise<void> {
    try {
      if (tab.conflict) throw new Error("the note changed on disk; choose Keep mine or Load theirs first");
      await tab.autosave.flush();
      if (!tab.library || !tab.path) throw new Error("save the note first: it has no file yet");
      await this.platform.integrations.apps.open({ app: HANDOFF_APP, library: tab.library, path: tab.path });
      this.ws.showNotice("info", "Send to Collide: sent.");
    } catch (e) {
      this.ws.showNotice("info", `Send to Collide did not go through: ${errText(e)}`);
    }
  }
  /** Reveal in Jolt (a note, or a folder with an Agent): the library and path; nothing else changes. */
  async reveal(library: string, path: string): Promise<void> {
    if (!this.status.agent) {
      this.host?.sidebarNotice(`Reveal in Jolt ${NEEDS_AGENT_TEXT}.`);
      return;
    }
    try {
      await this.platform.integrations.jolt.reveal({ library, path });
    } catch (e) {
      this.host?.sidebarNotice(`Jolt could not reveal it: ${errText(e)}`);
    }
  }

  // ---- Frag --------------------------------------------------------------------------------------------------------------------------
  openFrag(tab: Tab) {
    const seq = ++this.fragSeq;
    this.frag = { seq, tabId: tab.id, sessions: null, error: null };
    this.emit();
    this.platform.integrations.frag.sessions().then(
      (sessions) => {
        if (this.frag?.seq !== seq) return;
        this.frag = { ...this.frag, sessions };
        this.emit();
      },
      (e: unknown) => {
        if (this.frag?.seq !== seq) return;
        this.frag = { ...this.frag, error: `The Frag sessions could not be read from the Netting host: ${errText(e)}` };
        this.emit();
      },
    );
  }
  closeFrag() {
    if (!this.frag) return;
    const tabId = this.frag.tabId;
    this.frag = null;
    this.emit();
    if (this.ws.activeId === tabId) this.ws.focusEditor();
  }
  /** Shots copied into `.assets/` (their own names), the block at the cursor, then `source` in the front matter (T2, the normal save). */
  async insertFrag(tabId: string, session: FragSession, pick: { summary: boolean; shots: string[] }): Promise<void> {
    this.closeFrag();
    const shots = session.shots.filter((s) => pick.shots.includes(s.id));
    const tab = this.ws.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    // Review r1 must-fix 1: front matter that does not parse is never edited (T2; the Properties form's rule), and nothing is copied.
    if (frontMatterBroken(tab.bytes)) {
      this.ws.showNotice("info", `Not inserted from Frag: ${FRONT_MATTER_REFUSAL}.`);
      return;
    }
    if (!shots.length && !(pick.summary && fragBlock({ notePath: "x.md", shots: [], summary: session.summary }))) return;
    try {
      await this.ws.insertLater(tabId, async (t) => {
        // Review r1 should-fix 4: `source` first (a refusal leaves no copied shot behind), then the shots, then the block at the cursor,
        // so no saved version of the note has the block without `source`.
        const refusal = await this.ws.editFrontMatter(t.id, (note) => (frontMatterBroken(note.raw) ? FRONT_MATTER_REFUSAL : updateFrontMatter(note, { source: fragSource(session.id) })));
        if (refusal) throw new Error(refusal === FRONT_MATTER_REFUSAL ? `${refusal}.` : refusal);
        if (!t.path) throw new Error("Type a title first: the note is not saved yet");
        const names = await this.ws.saveAssets(
          t,
          shots.map((s) => ({ bytes: s.bytes, pick: (taken: Set<string>) => assetFileName(s.name, taken) })),
        );
        return fragBlock({ notePath: t.path, shots: names, summary: pick.summary ? session.summary : null }) || null;
      });
    } catch (e) {
      this.ws.showNotice("info", `Not inserted from Frag: ${errText(e)}`);
    }
  }
  /** New note from a Frag session: the summary only (A), `source` set, where a new note goes, opened in a tab. */
  async newNoteFromFrag(session: FragSession): Promise<void> {
    this.closeFrag();
    const target = this.host?.createTarget() ?? null;
    if (!target) {
      this.ws.showNotice("info", "No library to put a new note in.");
      return;
    }
    if (target.notice) this.host?.sidebarNotice(target.notice);
    const { library, folder } = target;
    const now = new Date().toISOString();
    const stamped = stampForSave(parseNote(enc.encode(fragNoteBody({ title: session.title, summary: session.summary }))), now);
    const bytes = updateFrontMatter(stamped, { source: fragSource(session.id) }).raw.slice();
    const base = fileNameFor(session.title);
    const listed = new Set((this.ws.libraries.find((l) => l.id === library)?.notes ?? []).map((p) => p.toLowerCase()));
    const taken = (p: string) => listed.has(p.toLowerCase());
    let n = 1;
    let path = join(folder, `${base}.md`);
    while (taken(path)) path = join(folder, `${base} ${++n}.md`);
    for (let tries = 0; ; tries++) {
      try {
        const { rev } = await this.platform.store.create(library, path, bytes);
        this.ws.openCreated(library, path, bytes, rev);
        this.ws.index.saved(library, path, bytes);
        this.ws.listener?.changed(library, [path]);
        void this.ws.refreshLibraries();
        return;
      } catch (e) {
        if (errText(e).split(":")[0] === "exists" && tries < 20) {
          path = join(folder, `${base} ${++n}.md`);
          continue;
        }
        this.ws.showNotice("info", `The note was not made: ${errText(e)}`);
        return;
      }
    }
  }
}
