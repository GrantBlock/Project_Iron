// T6: the inbox router (D27, R10b). Each PC has an inbox folder (`%USERPROFILE%\Shatter\inbox\`, SPEC
// "Architecture"); Claude Code's session-end hook and the `shatter` command drop `.md` files and images there, and
// the router hands each one to the right session:
//   *.md → a summary (or a markdown clip when its front-matter says `type: clip`); *.png → an image clip;
//   *.jpg/.jpeg/.gif/.webp → a file clip; anything else is left where it is.
//   The session: front-matter `session:`, else the file name prefix `<session>__name.md`; no match → Unsorted.
// Handled files move to done/, unmatched ones to unsorted/, flagged ones (safety filter) to refused/. A file is read
// only once its size and mtime have held still for the debounce; a rescan catches what fs.watch missed and retries
// a delivery that failed. `fs`, `path` and the timers are passed in (an in-memory fs and fake timers in the tests).
import type nodePath from "node:path";
import { classify } from "../safety";
import { slugify } from "../session";
import { SUMMARY_SOURCES, type SummarySource } from "../summary";

export const INBOX_DEBOUNCE_MS = 500;
export const INBOX_RESCAN_MS = 2000;
export const DONE_DIR = "done";
export const UNSORTED_DIR = "unsorted";
export const REFUSED_DIR = "refused";
/** Review round 1 (A): a file the host refuses for good (a 4xx answer other than 401, 408 or 429) is tried this many
 *  times, then moved to refused/. Any other failure (host offline, 5xx) is retried with a back-off. */
export const INBOX_MAX_TRIES = 5;
/** The longest wait between two tries of one file (A). */
export const INBOX_MAX_BACKOFF_MS = 5 * 60_000;

/** A refusal that will not change by trying again: a 4xx status on the error, except 401, 408 and 429. */
export function isPermanentFailure(e: unknown): boolean {
  const status = e && typeof e === "object" ? (e as { status?: unknown }).status : undefined;
  return typeof status === "number" && status >= 400 && status < 500 && ![401, 408, 429].includes(status);
}

export type SessionRef = { id: string; name: string; slug: string };

export type InboxItem =
  | { kind: "summary"; file: string; name: string; session: string | null; sessionId: string; source: SummarySource; body: string }
  | { kind: "clip"; file: string; name: string; session: string | null; sessionId: string; type: "markdown" | "image" | "file"; data: Uint8Array };

export type UnsortedItem = { file: string; name: string; kind: "summary" | "clip"; session: string | null };
export type FlaggedItem = { file: string; name: string; reasons: string[]; masked: string };
/** A file the host kept refusing, moved to refused/ (review round 1). */
export type FailedItem = { file: string; name: string; error: string; tries: number };

type Dirent = { name: string; isDirectory(): boolean; isFile(): boolean };
type Stat = { size: number; mtimeMs: number; isFile(): boolean; isDirectory(): boolean };

export interface InboxFs {
  existsSync(p: string): boolean;
  readdirSync(p: string, options: { withFileTypes: true }): Dirent[];
  statSync(p: string): Stat;
  /** Review round 1: used when present, so a symbolic link in the inbox is never followed. */
  lstatSync?(p: string): Stat & { isSymbolicLink?(): boolean };
  readFileSync(p: string): Uint8Array;
  readFileSync(p: string, encoding: "utf8"): string;
  mkdirSync(p: string, options: { recursive: true }): unknown;
  renameSync(from: string, to: string): void;
  watch(dir: string, options: object, listener: (event: string, filename: string | Buffer | null) => void): { close(): void; on?(event: "error", fn: (e: unknown) => void): unknown };
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface InboxRouterDeps {
  fs: InboxFs;
  path: Pick<typeof nodePath, "join" | "extname" | "basename">;
  inbox: string;
  sessions(): SessionRef[] | Promise<SessionRef[]>;
  activeSession?(): string | null;
  deliver(item: InboxItem): Promise<void> | void;
  onUnsorted?(item: UnsortedItem): void;
  onFlagged?(f: FlaggedItem): void;
  onFailed?(f: FailedItem): void;
  timers?: Timers;
  debounceMs?: number;
  rescanMs?: number;
}

export interface InboxRouter {
  start(): void;
  stop(): void;
  unsorted(): UnsortedItem[];
}

/** A leading front-matter block: "---", "key: value" lines, "---". No block (or an unclosed one): data {}. */
export function parseFrontMatter(text: string): { data: Record<string, string>; body: string } {
  const none = { data: {}, body: text };
  const open = /^---\r?\n/.exec(text);
  if (!open) return none;
  let pos = open[0].length;
  const data: Record<string, string> = {};
  for (;;) {
    if (pos >= text.length) return none;
    const nl = text.indexOf("\n", pos);
    const end = nl === -1 ? text.length : nl + 1;
    const line = text.slice(pos, nl === -1 ? text.length : nl).replace(/\r$/, "");
    pos = end;
    if (line === "---") return { data, body: text.slice(pos) };
    if (nl === -1) return none;
    const m = /^\s*([A-Za-z0-9_-]+)\s*:\s?(.*)$/.exec(line);
    if (!m) continue;
    data[m[1].toLowerCase()] = unquote(m[2].trim());
  }
}

function unquote(v: string): string {
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      const s: unknown = JSON.parse(v);
      if (typeof s === "string") return s;
    } catch {
      /* not a JSON string: keep the inside */
    }
    return v.slice(1, -1);
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

/** An exact id; an exact slug; the name (any case, spaces around ignored); the slugified name. */
export function matchSession(requested: string, sessions: SessionRef[]): SessionRef | null {
  if (typeof requested !== "string") return null;
  const want = requested.trim();
  if (!want) return null;
  return (
    sessions.find((s) => s.id === want) ??
    sessions.find((s) => s.slug === want) ??
    sessions.find((s) => s.name.trim().toLowerCase() === want.toLowerCase()) ??
    sessions.find((s) => s.slug === slugify(want)) ??
    null
  );
}

type Kind = { kind: "md" } | { kind: "image" } | { kind: "file" };

/** What a file name is to the router (null: ignored). */
export function kindOf(name: string): Kind | null {
  if (!name || name.startsWith(".") || /(\.tmp|\.part|\.crdownload|~)$/i.test(name)) return null;
  if (/\.md$/i.test(name)) return { kind: "md" };
  if (/\.png$/i.test(name)) return { kind: "image" };
  if (/\.(jpe?g|gif|webp)$/i.test(name)) return { kind: "file" };
  return null;
}

/** "<session>__rest" → { prefix: session, rest }; no prefix → { prefix: null, rest: name }. */
export function splitPrefix(name: string): { prefix: string | null; rest: string } {
  const i = name.indexOf("__");
  if (i <= 0 || i + 2 >= name.length) return { prefix: null, rest: name };
  return { prefix: name.slice(0, i), rest: name.slice(i + 2) };
}

const textOf = (d: Uint8Array) => new TextDecoder().decode(d);

export function createInboxRouter(deps: InboxRouterDeps): InboxRouter {
  const { fs, path, inbox } = deps;
  const timers: Timers = deps.timers ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const debounceMs = deps.debounceMs ?? INBOX_DEBOUNCE_MS;
  const rescanMs = deps.rescanMs ?? INBOX_RESCAN_MS;
  const dir = (sub: string) => path.join(inbox, sub);

  type Pending = { size: number; mtimeMs: number; timer: unknown };
  const pending = new Map<string, Pending>();
  const busy = new Set<string>();
  // Review round 1: delivered files whose move to done/ failed (never delivered again while unchanged), and the
  // failed tries of a file with the time before which it is not tried again.
  const delivered = new Map<string, { size: number; mtimeMs: number }>();
  const failures = new Map<string, { tries: number; permanent: number; notBefore: number; size: number; mtimeMs: number }>();
  const now = () => Date.now();
  let watcher: { close(): void } | null = null;
  let rescanTimer: unknown = null;
  let running = false;

  const statOf = (name: string): Stat | null => {
    try {
      const p = path.join(inbox, name);
      const s: Stat & { isSymbolicLink?(): boolean } = fs.lstatSync ? fs.lstatSync(p) : fs.statSync(p);
      if (s.isSymbolicLink?.()) return null;
      return s.isFile() ? s : null;
    } catch {
      return null;
    }
  };

  const forget = (name: string) => {
    const p = pending.get(name);
    if (p) timers.clearTimeout(p.timer);
    pending.delete(name);
  };

  const arm = (name: string, st: Stat) => {
    forget(name);
    pending.set(name, { size: st.size, mtimeMs: st.mtimeMs, timer: timers.setTimeout(() => settled(name), debounceMs) });
  };

  /** A watch event or a rescan saw `name`: (re)start its quiet wait when it changed. */
  const consider = (name: string) => {
    if (!running || busy.has(name) || !kindOf(name)) return;
    const st = statOf(name);
    if (!st) {
      delivered.delete(name);
      failures.delete(name);
      return forget(name);
    }
    const same = (x: { size: number; mtimeMs: number } | undefined) => !!x && x.size === st.size && x.mtimeMs === st.mtimeMs;
    const d = delivered.get(name);
    if (d) {
      if (same(d)) return retryMove(name);
      delivered.delete(name);
    }
    const f = failures.get(name);
    if (f) {
      if (!same(f)) failures.delete(name);
      else if (now() < f.notBefore) return;
    }
    const p = pending.get(name);
    if (p && p.size === st.size && p.mtimeMs === st.mtimeMs) return;
    arm(name, st);
  };

  const settled = (name: string) => {
    const p = pending.get(name);
    pending.delete(name);
    if (!running || !p || busy.has(name)) return;
    const st = statOf(name);
    if (!st) return;
    if (st.size !== p.size || st.mtimeMs !== p.mtimeMs) return arm(name, st);
    busy.add(name);
    void handle(name)
      .then(
        () => failures.delete(name),
        (e: unknown) => failed(name, st, e),
      )
      .finally(() => busy.delete(name));
  };

  /** A try failed: wait longer each time; a file the host refuses for good goes to refused/ after INBOX_MAX_TRIES. */
  const failed = (name: string, st: Stat, e: unknown) => {
    if (!running) return;
    const prev = failures.get(name);
    const f = prev && prev.size === st.size && prev.mtimeMs === st.mtimeMs ? prev : { tries: 0, permanent: 0, notBefore: 0, size: st.size, mtimeMs: st.mtimeMs };
    f.tries += 1;
    if (isPermanentFailure(e)) f.permanent += 1;
    f.notBefore = now() + Math.min(INBOX_MAX_BACKOFF_MS, rescanMs * 2 ** (f.tries - 1)) - rescanMs / 2;
    failures.set(name, f);
    if (f.permanent < INBOX_MAX_TRIES) return;
    failures.delete(name);
    try {
      const to = moveTo(REFUSED_DIR, name);
      deps.onFailed?.({ file: to, name: splitPrefix(name).rest, error: e instanceof Error ? e.message : String(e), tries: f.tries });
    } catch {
      /* the next rescan tries again */
    }
  };

  /** A delivered file whose move to done/ failed: only the move is tried again. */
  const retryMove = (name: string) => {
    try {
      moveTo(DONE_DIR, name);
      delivered.delete(name);
    } catch {
      /* still not movable: never delivered twice, tried again on the next rescan */
    }
  };

  /** A free name in `sub` for `name` (same name, else <stem>-<n><ext>). */
  const freeIn = (sub: string, name: string): string => {
    const target = dir(sub);
    fs.mkdirSync(target, { recursive: true });
    if (!fs.existsSync(path.join(target, name))) return path.join(target, name);
    const ext = path.extname(name);
    const stem = name.slice(0, name.length - ext.length);
    for (let n = 2; ; n++) {
      const candidate = path.join(target, `${stem}-${n}${ext}`);
      if (!fs.existsSync(candidate)) return candidate;
    }
  };
  const moveTo = (sub: string, name: string): string => {
    const to = freeIn(sub, name);
    fs.renameSync(path.join(inbox, name), to);
    return to;
  };

  const handle = async (name: string): Promise<void> => {
    const k = kindOf(name);
    if (!k) return;
    const file = path.join(inbox, name);
    const raw = fs.readFileSync(file);
    const { prefix, rest } = splitPrefix(name);
    let requested: string | null = prefix;
    let kind: "summary" | "clip" = "clip";
    let item: Omit<Extract<InboxItem, { kind: "summary" }>, "sessionId"> | Omit<Extract<InboxItem, { kind: "clip" }>, "sessionId">;
    if (k.kind === "md") {
      const fm = parseFrontMatter(textOf(raw));
      if (fm.data.session !== undefined) requested = fm.data.session;
      const verdict = classify(fm.body);
      if (verdict.flagged) {
        const to = moveTo(REFUSED_DIR, name);
        deps.onFlagged?.({ file: to, name: rest, reasons: verdict.reasons, masked: verdict.masked });
        return;
      }
      if (fm.data.type?.toLowerCase() === "clip") {
        item = { kind: "clip", file, name: rest, session: requested, type: "markdown", data: new TextEncoder().encode(fm.body) };
      } else {
        kind = "summary";
        const source = (SUMMARY_SOURCES as readonly string[]).includes(fm.data.source ?? "") ? (fm.data.source as SummarySource) : "hook";
        item = { kind: "summary", file, name: rest, session: requested, source, body: fm.body };
      }
    } else {
      item = { kind: "clip", file, name: rest, session: requested, type: k.kind === "image" ? "image" : "file", data: raw };
    }

    let sessionId: string | null = null;
    if (requested !== null) sessionId = matchSession(requested, await deps.sessions())?.id ?? null;
    else if (kind === "clip") sessionId = deps.activeSession?.() ?? null;
    if (!running) return;
    if (!sessionId) {
      const to = moveTo(UNSORTED_DIR, name);
      deps.onUnsorted?.({ file: to, name: rest, kind, session: requested });
      return;
    }
    const st = statOf(name);
    await deps.deliver({ ...item, sessionId } as InboxItem);
    if (!fs.existsSync(file)) return;
    try {
      moveTo(DONE_DIR, name);
    } catch {
      // Delivered: remember it, so a rescan only retries the move (review round 1).
      if (st) delivered.set(name, { size: st.size, mtimeMs: st.mtimeMs });
    }
  };

  const scan = () => {
    let entries: Dirent[];
    try {
      entries = fs.readdirSync(inbox, { withFileTypes: true });
    } catch {
      return;
    }
    const names = new Set<string>();
    for (const d of entries) {
      if (!d.isFile()) continue;
      names.add(d.name);
      consider(d.name);
    }
    for (const n of [...pending.keys()]) if (!names.has(n)) forget(n);
    for (const m of [delivered, failures]) for (const n of [...m.keys()]) if (!names.has(n)) m.delete(n);
  };

  const loop = () => {
    rescanTimer = timers.setTimeout(() => {
      if (!running) return;
      scan();
      loop();
    }, rescanMs);
  };

  return {
    start() {
      if (running) return;
      running = true;
      fs.mkdirSync(inbox, { recursive: true });
      try {
        fs.mkdirSync(dir(DONE_DIR), { recursive: true });
      } catch {
        /* done/ is not a folder: files are delivered once and stay in the inbox (review round 1) */
      }
      try {
        const w = fs.watch(inbox, {}, (_event, filename) => {
          if (filename) consider(String(filename));
        });
        w.on?.("error", () => {
          /* the rescan keeps going */
        });
        watcher = w;
      } catch {
        watcher = null;
      }
      scan();
      loop();
    },
    stop() {
      running = false;
      watcher?.close();
      watcher = null;
      if (rescanTimer !== null) timers.clearTimeout(rescanTimer);
      rescanTimer = null;
      for (const n of [...pending.keys()]) forget(n);
    },
    unsorted() {
      const target = dir(UNSORTED_DIR);
      if (!fs.existsSync(target)) return [];
      const out: UnsortedItem[] = [];
      let entries: Dirent[];
      try {
        entries = fs.readdirSync(target, { withFileTypes: true });
      } catch {
        return [];
      }
      for (const d of entries) {
        const k = d.isFile() ? kindOf(d.name) : null;
        if (!k) continue;
        const file = path.join(target, d.name);
        const { prefix, rest } = splitPrefix(d.name);
        let session = prefix;
        let kind: UnsortedItem["kind"] = "clip";
        if (k.kind === "md") {
          kind = "summary";
          try {
            const fm = parseFrontMatter(fs.readFileSync(file, "utf8"));
            if (fm.data.session !== undefined) session = fm.data.session;
            if (fm.data.type?.toLowerCase() === "clip") kind = "clip";
          } catch {
            /* unreadable: listed by its name */
          }
        }
        out.push({ file, name: rest, kind, session });
      }
      return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
    },
  };
}
