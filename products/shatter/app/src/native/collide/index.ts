// T4: the Collide folder watcher (main process). Watches each Collide folder (Settings → Collide folders) read only,
// with fs.watch, a debounce and a periodic rescan, and hands every new or changed item to `send`:
//   - a markup folder, as Collide's Save writes it today (products/collide/app/src/native/markups.ts):
//     <folder>/<markup>/{source.png, annotations.json, export.png} → a "snip" item (image + callouts JSON);
//   - a "*.md" file directly in the folder → a "markdown" item.
// An item is sent once its files have stopped changing for the debounce and it is complete (annotations.json parses).
// What was sent is kept in a seen-index (JSON in Shatter's user-data folder, never in a Collide folder), so a restart
// never sends an item again; on the first start of each folder what is already there is the baseline, not sent (A).
// A file over the 100 MB pin limit (D20) is never read: the item is sent as pull-only. A .md the safety filter flags is
// never sent. Node pieces (fs, path, timers) are passed in, so the tests run with an in-memory fs and fake timers.
import type { Clip, NewClip } from "../clip";
import { PIN_LIMIT_BYTES } from "../clip";
import { classify } from "../safety";

export { PIN_LIMIT_BYTES } from "../clip";
export { collideFolderDefault, readFolderList, writeFolderList, COLLIDE_FOLDERS_FILE, type CollideFoldersDeps, type CollideFoldersState } from "./folders";

/** An item is sent only once its files have not changed for this long (A). */
export const DEBOUNCE_MS = 500;
/** A full rescan this often, for changes fs.watch missed (A). */
export const RESCAN_MS = 2000;
export const SEEN_FILE = "collide-seen.json";
/**
 * A snip without export.png waits this many quiet debounces before it is sent without it (A). Collide's Save writes
 * source.png, annotations.json and export.png in that order every time (products/collide/app/src/native/markups.ts),
 * but a markup folder from an older Collide or a copy may have no export.png, so the wait is bounded, not forever.
 */
export const EXPORT_WAIT_DEBOUNCES = 2;
/** The host refused the clip for good (bad fields 400, too large 413, the safety filter 422): never retried as is (A). */
export const PERMANENT_STATUSES: readonly number[] = [400, 413, 422];
/** A send that failed for any other reason waits rescanMs, then twice as long each time, up to this (A). */
export const RETRY_MAX_MS = 5 * 60_000;

const SOURCE = "source.png";
const ANNOTATIONS = "annotations.json";
const EXPORT = "export.png";

export interface CollideFs {
  existsSync(p: string): boolean;
  readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean; isFile(): boolean }[];
  statSync(p: string): { size: number; mtimeMs: number; isDirectory(): boolean; isFile(): boolean };
  /** Used when present (node:fs): a symbolic link in a Collide folder is skipped, never followed. */
  lstatSync?(p: string): { size: number; mtimeMs: number; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean };
  readFileSync(p: string): Uint8Array;
  readFileSync(p: string, encoding: "utf8"): string;
  writeFileSync(p: string, data: string, encoding: "utf8"): void;
  mkdirSync(p: string, o: { recursive: true }): unknown;
  renameSync(from: string, to: string): void;
  watch(dir: string, o: { recursive?: boolean }, listener: (event: string, filename: string | null) => void): { close(): void };
}

export interface CollidePath {
  join(...parts: string[]): string;
  dirname(p: string): string;
  basename(p: string): string;
}

export interface CollideItem {
  kind: "snip" | "markdown";
  /** The markup folder's name, or the .md file's name. */
  name: string;
  /** The markup folder, or the .md file. */
  path: string;
  /** The watched Collide folder it is in. */
  folder: string;
  files: { name: string; path: string; size: number }[];
  size: number;
  /** A file is larger than PIN_LIMIT_BYTES: no file content was read. */
  pullOnly: boolean;
  annotations?: unknown;
  text?: string;
}

export interface FlaggedItem {
  kind: "markdown";
  name: string;
  path: string;
  reasons: string[];
  masked: string;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface CollideWatcherDeps {
  fs: CollideFs;
  path: CollidePath;
  folders: string[];
  seenFile: string;
  send(item: CollideItem): Promise<void> | void;
  onFlagged?(item: FlaggedItem): void;
  timers?: Timers;
  debounceMs?: number;
  rescanMs?: number;
}

export interface CollideWatcher {
  start(): void;
  stop(): void;
}

interface SeenIndex {
  version: 1;
  /** Folders whose first-start baseline was taken. */
  folders: string[];
  /** item path → signature (each file's name, size and mtime) of the version last sent (or baselined, or flagged). */
  items: Record<string, string>;
  /** item path → signature of a version the host refused for good (PERMANENT_STATUSES): not sent again until it changes. */
  failed: Record<string, string>;
}

interface Candidate {
  kind: "snip" | "markdown";
  name: string;
  path: string;
  folder: string;
  files: { name: string; path: string; size: number; mtimeMs: number }[];
  sig: string;
}

const globalTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function createCollideWatcher(deps: CollideWatcherDeps): CollideWatcher {
  const { fs, path } = deps;
  const timers = deps.timers ?? globalTimers;
  const debounceMs = deps.debounceMs ?? DEBOUNCE_MS;
  const rescanMs = deps.rescanMs ?? RESCAN_MS;
  const folders = [...new Set(deps.folders.filter((f) => typeof f === "string" && f))];

  let running = false;
  let seen: SeenIndex = { version: 1, folders: [], items: {}, failed: {} };
  const watchers = new Map<string, { close(): void }>();
  /** An item waiting to be stable; `quiet` counts the debounces it has looked the same (a snip without export.png waits longer). */
  const pending = new Map<string, { sig: string; timer: unknown; quiet: number }>();
  const inflight = new Set<string>();
  /** A transient send failure: that version waits out its backoff before it is tried again. */
  const backoff = new Map<string, { sig: string; attempts: number; timer: unknown }>();
  const clearBackoff = (key: string) => {
    const b = backoff.get(key);
    if (b?.timer != null) timers.clearTimeout(b.timer);
    backoff.delete(key);
  };
  let rescanTimer: unknown = null;

  /** A file or folder, never through a symbolic link (one would send files from outside the Collide folder). */
  const stat = (p: string) => {
    try {
      if (!fs.lstatSync) return fs.statSync(p);
      const st = fs.lstatSync(p);
      return st.isSymbolicLink() ? null : st;
    } catch {
      return null;
    }
  };

  /** What sits at `full` (a direct child of `folder`), if it is a snip folder or a .md file. */
  const candidate = (folder: string, name: string): Candidate | null => {
    const full = path.join(folder, name);
    const st = stat(full);
    if (!st) return null;
    let files: Candidate["files"];
    let kind: Candidate["kind"];
    if (st.isDirectory()) {
      files = [];
      for (const f of [SOURCE, ANNOTATIONS, EXPORT]) {
        const p = path.join(full, f);
        const s = stat(p);
        if (s?.isFile()) files.push({ name: f, path: p, size: s.size, mtimeMs: s.mtimeMs });
      }
      if (!files.some((f) => f.name === SOURCE) || !files.some((f) => f.name === ANNOTATIONS)) return null;
      kind = "snip";
    } else if (st.isFile() && /\.md$/i.test(name) && !name.startsWith(".")) {
      files = [{ name, path: full, size: st.size, mtimeMs: st.mtimeMs }];
      kind = "markdown";
    } else return null;
    return { kind, name, path: full, folder, files, sig: files.map((f) => `${f.name}:${f.size}:${f.mtimeMs}`).join("|") };
  };

  /** This version needs nothing: sent (or baselined, flagged), refused for good, or waiting out a backoff. */
  const settled = (key: string, sig: string) => seen.items[key] === sig || seen.failed[key] === sig || (backoff.get(key)?.sig === sig && backoff.get(key)?.timer != null);

  /** A snip still without export.png (Collide writes it last). */
  const noExport = (c: Candidate) => c.kind === "snip" && !c.files.some((f) => f.name === EXPORT);

  const children = (folder: string): string[] => {
    try {
      return fs.readdirSync(folder, { withFileTypes: true }).map((d) => d.name);
    } catch {
      return [];
    }
  };

  const strings = (o: unknown): Record<string, string> =>
    o && typeof o === "object" ? Object.fromEntries(Object.entries(o).filter(([, s]) => typeof s === "string")) : {};

  const loadSeen = (): SeenIndex | null => {
    try {
      if (!fs.existsSync(deps.seenFile)) return null;
      const v = JSON.parse(fs.readFileSync(deps.seenFile, "utf8")) as Partial<SeenIndex>;
      return {
        version: 1,
        folders: Array.isArray(v.folders) ? v.folders.filter((f): f is string => typeof f === "string") : [],
        items: strings(v.items),
        failed: strings(v.failed),
      };
    } catch {
      // An unreadable index: start a fresh baseline rather than resend everything (A).
      return { version: 1, folders: [], items: {}, failed: {} };
    }
  };

  const saveSeen = () => {
    // A stopped watcher (Settings changed the folders, so a new one runs) never writes: the new one owns the index.
    if (!running) return;
    try {
      fs.mkdirSync(path.dirname(deps.seenFile), { recursive: true });
      const tmp = `${deps.seenFile}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(seen)}\n`, "utf8");
      fs.renameSync(tmp, deps.seenFile);
    } catch {
      /* the user-data folder cannot be written: the in-memory index still stops repeats while running */
    }
  };

  const clearPending = (key: string) => {
    const p = pending.get(key);
    if (p) timers.clearTimeout(p.timer);
    pending.delete(key);
  };

  /** Read the item's content (nothing when a file is over the pin limit); null when incomplete. */
  const build = (c: Candidate): CollideItem | null => {
    const pullOnly = c.files.some((f) => f.size > PIN_LIMIT_BYTES);
    const item: CollideItem = {
      kind: c.kind,
      name: c.name,
      path: c.path,
      folder: c.folder,
      files: c.files.map((f) => ({ name: f.name, path: f.path, size: f.size })),
      size: c.files.reduce((n, f) => n + f.size, 0),
      pullOnly,
    };
    if (pullOnly) return item;
    try {
      if (c.kind === "snip") item.annotations = JSON.parse(fs.readFileSync(c.files.find((f) => f.name === ANNOTATIONS)!.path, "utf8"));
      else item.text = fs.readFileSync(c.path, "utf8");
    } catch {
      return null;
    }
    return item;
  };

  const deliver = (c: Candidate) => {
    const item = build(c);
    if (!item) return;
    if (item.kind === "markdown" && item.text !== undefined) {
      const r = classify(item.text);
      if (r.flagged) {
        // Never sent; recorded so it is reported once per version.
        seen.items[c.path] = c.sig;
        saveSeen();
        try {
          deps.onFlagged?.({ kind: "markdown", name: item.name, path: item.path, reasons: r.reasons, masked: r.masked });
        } catch {
          /* a broken listener never stops the watcher */
        }
        return;
      }
    }
    // Recorded before sending, so a restart during the send never sends it twice; taken back if the send fails.
    const before = seen.items[c.path];
    seen.items[c.path] = c.sig;
    saveSeen();
    inflight.add(c.path);
    let result: Promise<void> | void;
    try {
      result = deps.send(item);
    } catch (e) {
      result = Promise.reject(e);
    }
    Promise.resolve(result).then(
      () => {
        inflight.delete(c.path);
        clearBackoff(c.path);
        if (seen.failed[c.path] !== undefined) {
          delete seen.failed[c.path];
          saveSeen();
        }
      },
      (e: unknown) => {
        inflight.delete(c.path);
        if (!running) return; // stopped meanwhile: the index belongs to the next watcher
        if (seen.items[c.path] === c.sig) {
          if (before === undefined) delete seen.items[c.path];
          else seen.items[c.path] = before;
        }
        const status = (e as { status?: unknown } | null)?.status;
        if (typeof status === "number" && PERMANENT_STATUSES.includes(status)) {
          // Refused for good: this version is never read and sent again; a changed version is.
          clearBackoff(c.path);
          seen.failed[c.path] = c.sig;
        } else {
          // Host offline, a timeout, a 5xx…: try again after rescanMs, doubling each time, up to RETRY_MAX_MS.
          const prev = backoff.get(c.path);
          const attempts = (prev?.sig === c.sig ? prev.attempts : 0) + 1;
          clearBackoff(c.path);
          const entry = { sig: c.sig, attempts, timer: null as unknown };
          entry.timer = timers.setTimeout(() => {
            entry.timer = null; // the wait is over; `attempts` is kept for the next failure of this version
            touch(c.folder, c.name);
          }, Math.min(RETRY_MAX_MS, rescanMs * 2 ** (attempts - 1)));
          backoff.set(c.path, entry);
        }
        saveSeen();
      },
    );
  };

  const check = (key: string, folder: string, name: string) => {
    if (!running) return;
    const p = pending.get(key);
    const c = candidate(folder, name);
    if (!c || settled(key, c.sig) || inflight.has(key)) return clearPending(key);
    if (!p || p.sig !== c.sig) {
      // Changed since the last look: wait for another quiet debounce.
      clearPending(key);
      pending.set(key, { sig: c.sig, timer: timers.setTimeout(() => check(key, folder, name), debounceMs), quiet: 0 });
      return;
    }
    const quiet = p.quiet + 1;
    if (noExport(c) && quiet < EXPORT_WAIT_DEBOUNCES) {
      // Collide writes export.png last: give it a little longer before sending the snip without it.
      pending.set(key, { sig: c.sig, timer: timers.setTimeout(() => check(key, folder, name), debounceMs), quiet });
      return;
    }
    pending.delete(key);
    deliver(c);
  };

  /** Something changed at `name` in `folder` (a watch event or a rescan). */
  const touch = (folder: string, name: string) => {
    if (!running) return;
    const key = path.join(folder, name);
    if (inflight.has(key)) return;
    const c = candidate(folder, name);
    if (!c || settled(key, c.sig)) return clearPending(key);
    const p = pending.get(key);
    if (p && p.sig === c.sig) return; // already waiting on this version
    clearPending(key);
    pending.set(key, { sig: c.sig, timer: timers.setTimeout(() => check(key, folder, name), debounceMs), quiet: 0 });
  };

  const scanFolder = (folder: string) => {
    for (const name of children(folder)) touch(folder, name);
  };

  const baseline = (folder: string) => {
    for (const name of children(folder)) {
      const c = candidate(folder, name);
      if (c) seen.items[c.path] = c.sig;
    }
    seen.folders.push(folder);
  };

  const watchFolder = (folder: string) => {
    if (watchers.has(folder) || !fs.existsSync(folder)) return;
    const listener = (_event: string, filename: string | null) => {
      if (!running) return;
      const first = filename ? String(filename).split(/[\\/]/).filter(Boolean)[0] : undefined;
      if (!first) return scanFolder(folder);
      touch(folder, first);
    };
    let handle: { close(): void } | null = null;
    for (const recursive of [true, false]) {
      try {
        handle = fs.watch(folder, { recursive }, listener);
        break;
      } catch {
        /* recursive watching is not supported here: try without; the rescan covers the rest */
      }
    }
    if (!handle) return;
    const h = handle as { close(): void; on?: (event: string, fn: (e: unknown) => void) => void };
    // A watch error (the folder was removed) must never crash the main process: drop it; the rescan watches again.
    h.on?.("error", () => {
      try {
        h.close();
      } catch {
        /* already closed */
      }
      if (watchers.get(folder) === h) watchers.delete(folder);
    });
    watchers.set(folder, h);
  };

  const rescan = () => {
    rescanTimer = null;
    if (!running) return;
    for (const folder of folders) {
      if (!seen.folders.includes(folder)) {
        // A folder new to the index: its first look is the baseline.
        baseline(folder);
        saveSeen();
      }
      watchFolder(folder);
      scanFolder(folder);
    }
    rescanTimer = timers.setTimeout(rescan, rescanMs);
  };

  return {
    start() {
      if (running) return;
      running = true;
      const loaded = loadSeen();
      seen = loaded ?? { version: 1, folders: [], items: {}, failed: {} };
      let changed = loaded === null;
      for (const folder of folders) {
        if (!seen.folders.includes(folder)) {
          baseline(folder);
          changed = true;
        }
      }
      if (changed) saveSeen();
      for (const folder of folders) {
        watchFolder(folder);
        scanFolder(folder);
      }
      rescanTimer = timers.setTimeout(rescan, rescanMs);
    },
    stop() {
      running = false;
      for (const h of watchers.values()) {
        try {
          h.close();
        } catch {
          /* already closed */
        }
      }
      watchers.clear();
      for (const key of [...pending.keys()]) clearPending(key);
      for (const key of [...backoff.keys()]) clearBackoff(key);
      if (rescanTimer !== null) timers.clearTimeout(rescanTimer);
      rescanTimer = null;
    },
  };
}

export interface SendToHostOptions {
  client: { addClip(sessionId: string, clip: NewClip): Promise<Clip> };
  fs: { readFileSync(p: string): Uint8Array };
  /** The active session; null → resolveSession (A: Unsorted). */
  sessionId: () => string | null;
  /** Called when there is no active session: the id of the session to use (A: Unsorted). */
  fallbackSession?: () => Promise<string>;
  /** This PC's node name. */
  sourcePC: string | (() => string);
}

const toBase64 = (bytes: Uint8Array): string => {
  const B = (globalThis as { Buffer?: { from(b: Uint8Array): { toString(e: string): string } } }).Buffer;
  if (B) return B.from(bytes).toString("base64");
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The watcher's `send`: posts an item to the host as a communal clip of the active session; rejects when refused. */
export function sendToHost(opts: SendToHostOptions): (item: CollideItem) => Promise<void> {
  return async (item) => {
    let sessionId = opts.sessionId();
    if (!sessionId) {
      if (!opts.fallbackSession) throw new Error("No session is open to receive the clip.");
      sessionId = await opts.fallbackSession();
    }
    // The whole item over the pin limit (several files near it): listed for peer pull only (A).
    const pullOnly = item.pullOnly || item.size > PIN_LIMIT_BYTES;
    const clip: NewClip = {
      type: item.kind,
      origin: "collide",
      name: item.name,
      sourcePC: typeof opts.sourcePC === "function" ? opts.sourcePC() : opts.sourcePC,
      pullOnly,
      files: item.files.map((f) => (pullOnly ? { name: f.name, size: f.size } : { name: f.name, data: toBase64(opts.fs.readFileSync(f.path)) })),
    };
    await opts.client.addClip(sessionId, clip);
  };
}
