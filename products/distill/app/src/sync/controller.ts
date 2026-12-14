// SPDX-License-Identifier: AGPL-3.0-only
// T8, renderer: the conflict controller (test/T8-CONTRACT.md "Platform and bridge"). It follows the main process's sync
// snapshot, opens Jolt's conflict window once for each new conflict (any note, open in a tab or not) through
// `platform.jolt` (the bridge's Jolt, or the in-app window), applies the answer with `platform.sync.resolve` and tells
// the open tabs. A closed window resolves nothing; the tab's Conflict badge asks again. Not React: the shell subscribes.
import type { Platform } from "../platform/types";
import type { Workspace } from "../editor/workspace";
import type { ConflictInfo, ConflictRequest, ConflictResolution, SyncSnapshot } from "./types";

const keyOf = (library: string, path: string) => `${library}\n${path}`;
const stemOf = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.md$/i, "");

export class SyncController {
  /** null: the bridge has no sync (web build, the other browser tests' fake bridges). */
  snapshot: SyncSnapshot | null = null;
  notice: string | null = null;
  /** The in-app window's open request (ISSUES 8), or null. */
  window: { seq: number; req: ConflictRequest; answer: (r: ConflictResolution | null) => void } | null = null;
  private windowSeq = 0;
  version = 0;
  private listeners = new Set<() => void>();
  /** Conflicts already asked about (by note and server revision). */
  private asked = new Set<string>();
  private queue: { library: string; path: string }[] = [];
  private busy = false;
  private off: (() => void) | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private started = false;

  constructor(private platform: Platform, private ws: Workspace) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    let first: SyncSnapshot | null;
    try {
      first = await this.platform.sync.state();
    } catch {
      first = null;
    }
    if (!first) return;
    this.off = this.platform.sync.onChange((s) => this.apply(s));
    this.apply(first);
    // A missed event never leaves the page behind for long (A: the main process sends every change).
    this.poll = setInterval(() => {
      this.platform.sync.state().then((s) => s && this.apply(s), () => undefined);
    }, 3000);
  }
  private poll: ReturnType<typeof setInterval> | undefined;
  stop() {
    this.off?.();
    if (this.poll) clearInterval(this.poll);
  }

  hasConflict(library: string | null, path: string | null): boolean {
    return !!library && !!path && !!this.snapshot?.conflicts.some((c) => c.library === library && c.path === path);
  }
  conflictOf(library: string | null, path: string | null): ConflictInfo | null {
    return this.snapshot?.conflicts.find((c) => c.library === library && c.path === path) ?? null;
  }

  private apply(s: SyncSnapshot) {
    const had = this.snapshot;
    this.snapshot = s;
    this.ws.syncOn = true;
    const now = new Set(s.conflicts.map((c) => keyOf(c.library, c.path)));
    for (const k of [...this.asked]) if (!now.has(k.split("\n").slice(0, 2).join("\n"))) this.asked.delete(k);
    for (const c of s.conflicts) {
      const k = `${keyOf(c.library, c.path)}\n${c.theirsRev}`;
      if (this.asked.has(k)) continue;
      this.asked.add(k);
      this.ask(c.library, c.path);
    }
    // The host came or went: the libraries (and the sidebar's offline flags) follow at once, not at the next poll.
    if (had && (had.state === "offline") !== (s.state === "offline")) void this.ws.refreshLibraries();
    if (JSON.stringify(had) !== JSON.stringify(s)) {
      this.ws.touch();
      this.emit();
    }
  }

  /** The tab's Conflict badge (and the banner's button): the window again for that conflict. */
  reopen(library: string, path: string) {
    if (!this.hasConflict(library, path)) return;
    this.ask(library, path);
  }

  private ask(library: string, path: string) {
    if (this.queue.some((q) => q.library === library && q.path === path)) return;
    if (this.window && this.window.req.library === library && this.window.req.path === path) return;
    this.queue.push({ library, path });
    void this.next();
  }

  private async next(): Promise<void> {
    if (this.busy) return;
    const item = this.queue.shift();
    if (!item) return;
    this.busy = true;
    try {
      if (!this.hasConflict(item.library, item.path)) return;
      const req = await this.platform.sync.conflict(item.library, item.path);
      if (!req) return;
      const answer = await this.platform.jolt.resolveConflict(req);
      if (!answer) return; // closed: the conflict stays open, nothing is written
      const r = await this.platform.sync.resolve(item.library, item.path, answer);
      if (!r.ok) {
        this.say(`“${stemOf(item.path)}” changed again on the Netting host meanwhile: nothing was written. Choose again.`);
        return;
      }
      // A page write that landed during the resolution keeps the conflict open (engine, must-fix 1): it is asked again.
      for (const k of [...this.asked]) if (k.startsWith(keyOf(item.library, item.path) + "\n")) this.asked.delete(k);
      await this.ws.reloadNote(item.library, item.path);
      if (answer.choice === "copy") this.say(`Your version is saved as “${stemOf(r.copyPath ?? answer.copyPath)}”; the Netting version stays as “${stemOf(item.path)}”.`);
      else if (answer.choice === "overwrite") this.say(`Overwritten with this PC's version. The replaced version is in the trash (.distill/trash/).`);
      else this.say(`Merged: “${stemOf(item.path)}” now has both versions' changes.`);
      // The app made the copy (or a trash file): the sidebar lists it (the watcher does not report own writes).
      if (answer.choice === "copy") this.ws.listener?.changed(item.library, [r.copyPath ?? answer.copyPath]);
      void this.ws.refreshLibraries();
    } catch (e) {
      this.say(`The conflict on “${stemOf(item.path)}” is still open: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy = false;
      this.emit();
      void this.next();
    }
  }

  private say(text: string) {
    this.notice = text;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.notice = null;
      this.emit();
    }, 10_000);
    this.emit();
  }

  /** The in-app window (registered with src/platform/jolt.ts by the shell). */
  openWindow = (req: ConflictRequest): Promise<ConflictResolution | null> =>
    new Promise((resolve) => {
      this.window = {
        seq: ++this.windowSeq,
        req,
        answer: (r) => {
          this.window = null;
          this.emit();
          resolve(r);
        },
      };
      this.emit();
    });
}
