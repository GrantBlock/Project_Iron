// T6: the threads (SPEC "Local and Shared", ticket T6 item 3). Each session is a thread, saved by the main process to
// `<user data>/Local/threads/<id>/thread.json` (all scopes in Run 1: Shared on the host is T7). Shots are referenced by
// their capture path and never copied into the file: list() puts the pictures back for the page (readDataUrl).
// A closed session tab ends its session (Grant 2026-12-11): its thread is kept on disk with `closed: true` and list()
// leaves it out (A, ISSUES); a new session that reuses its id keeps the closed one beside it as thread-closed-<time>.json.
// A Shared "Text only" thread keeps its own shot references for this PC in `localShots` and messages' `localImagePath`
// (never queued for the host), so Make local after a restart brings the shots back. save() refuses oversized values
// (LIMITS). Nothing here imports Node or Electron: fs, path and the rest are passed in.

export type ThreadScope = "local" | "shared";

export interface ThreadShot {
  id: string;
  name: string;
  /** The capture file (Local/captures). */
  path: string;
  takenAt: string;
  /** Only in list(): the picture for the page. Never written. */
  dataUrl?: string;
  /** T9: kept from retention (saved only when true). */
  pinned?: true;
  /** T9, only in list(): the file could not be read (retention removed it, A). Never written. */
  missing?: true;
}

export interface ThreadMessage {
  id: string;
  role: "grant" | "frag";
  text: string;
  at: number;
  error?: true;
  note?: string;
  imageName?: string;
  imagePath?: string;
  seen?: string[];
  assumed?: string[];
  characterId?: string;
  subjectId?: string;
  /** A Shared text-only thread: the shot this PC keeps (not for the host). */
  localImagePath?: string;
  /** Only in list(): the picture of imagePath (or localImagePath) for the page. Never written. */
  image?: string;
}

export interface Thread {
  id: string;
  title: string;
  scope: ThreadScope;
  ownerPc: string;
  updatedAt: string;
  current: string | null;
  shots: ThreadShot[];
  messages: ThreadMessage[];
  /** A Shared text-only thread: its shots, kept for this PC only (not for the host). */
  localShots?: ThreadShot[];
  /** The session tab was closed: kept on disk, not listed (A). */
  closed?: true;
  /** T7 review round 1: the thread's id on the Frag host, unique across PCs ("shared-<time36><random6>"), given at Share. */
  sharedId?: string;
  /** T9: the document the thread belongs to (D7): "file:<name>:<size>" or "page:<href>" (A). */
  documentRef?: string;
}

/** T9: a documentRef is 1-1024 characters. */
export const MAX_DOCUMENT_REF = 1024;

/** A Shared id: "shared-" and 6-40 of a-z 0-9. */
export const SHARED_ID = /^shared-[a-z0-9]{6,40}$/;

export interface ThreadsFs {
  existsSync(p: string): boolean;
  mkdirSync(p: string, options: { recursive: true }): unknown;
  writeFileSync(p: string, data: string, encoding: "utf8"): void;
  readFileSync(p: string, encoding: "utf8"): string;
  readdirSync(p: string): string[];
}

export interface ThreadsDeps {
  fs: ThreadsFs;
  path: { join(...parts: string[]): string };
  /** Electron's user-data folder. */
  userData: () => string;
  /** This PC's name (main.cjs: os.hostname()). */
  ownerPc: () => string;
  now: () => Date;
  /** A capture file as a data: URL, or null when it cannot be read. */
  readDataUrl: (file: string) => string | null;
  /** Review round 1 (4b): true only when the file is gone (ENOENT). Given, a shot is `missing` only then and a shot whose
   *  file exists but cannot be read is left out of the list (T6); not given (tests' fakes), every unreadable shot is `missing`. */
  fileGone?: (file: string) => boolean;
}

export interface ThreadStore {
  save(value: unknown): Thread;
  list(): Thread[];
}

/** createThreads' store: T9 adds the pinned shots for retention (main.cjs; the IPC table needs only save and list). */
export interface ThreadFiles extends ThreadStore {
  /** Every pinned shot path of every thread file (closed ones too), once each. */
  pinnedPaths(): string[];
  /** Review round 1: what retention keeps: pinnedPaths() plus every shot of a Shared thread (shots, localShots, messages'
   *  imagePath and localImagePath), pinned or not, closed copies included. */
  keptPaths(): string[];
}

export const THREAD_FILE = "thread.json";
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";
const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Windows device names cannot be folder names (any case). */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const validId = (id: unknown): id is string => typeof id === "string" && ID.test(id) && !RESERVED.test(id);

/** What one thread may hold (review round 1). */
export const LIMITS = { json: 5_000_000, messages: 5000, shots: 500, text: 200_000, title: 200, listItems: 200, path: 1024, ownerPc: 255 } as const;

/** Why a value from the page is too big to save, in plain words; null when it fits. */
export function overLimit(v: unknown): string | null {
  let size: number;
  try {
    size = JSON.stringify(v)?.length ?? 0;
  } catch {
    return "it could not be read";
  }
  if (size > LIMITS.json) return `it is larger than ${LIMITS.json / 1_000_000} MB`;
  if (!isObj(v)) return null;
  const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  if (str(v.title) && v.title.length > LIMITS.title) return `its title is longer than ${LIMITS.title} characters`;
  if (arr(v.messages).length > LIMITS.messages) return `it has more than ${LIMITS.messages} messages`;
  for (const k of ["shots", "localShots"]) {
    const list = arr(v[k]);
    if (list.length > LIMITS.shots) return `it has more than ${LIMITS.shots} shots`;
    if (list.some((x) => isObj(x) && str(x.path) && x.path.length > LIMITS.path)) return `a shot's file path is longer than ${LIMITS.path} characters`;
  }
  for (const m of arr(v.messages)) {
    if (!isObj(m)) continue;
    if (str(m.text) && m.text.length > LIMITS.text) return `a message is longer than ${LIMITS.text} characters`;
    if (arr(m.seen).length > LIMITS.listItems || arr(m.assumed).length > LIMITS.listItems) return `an answer lists more than ${LIMITS.listItems} items`;
    if ((str(m.imagePath) && m.imagePath.length > LIMITS.path) || (str(m.localImagePath) && m.localImagePath.length > LIMITS.path)) return `a shot's file path is longer than ${LIMITS.path} characters`;
  }
  return null;
}

const strList = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter(str) : undefined);

function readShot(v: unknown): ThreadShot | null {
  if (!isObj(v) || !str(v.id) || !str(v.path) || !v.path) return null;
  const s: ThreadShot = { id: v.id, name: str(v.name) ? v.name : "", path: v.path, takenAt: str(v.takenAt) ? v.takenAt : "" };
  if (v.pinned === true) s.pinned = true;
  return s;
}

function readMessage(v: unknown): ThreadMessage | null {
  if (!isObj(v) || !str(v.id) || (v.role !== "grant" && v.role !== "frag")) return null;
  const m: ThreadMessage = { id: v.id, role: v.role, text: str(v.text) ? v.text : "", at: typeof v.at === "number" && Number.isFinite(v.at) ? v.at : 0 };
  if (v.error === true) m.error = true;
  if (str(v.note)) m.note = v.note;
  if (str(v.imageName)) m.imageName = v.imageName;
  if (str(v.imagePath)) m.imagePath = v.imagePath;
  if (str(v.localImagePath)) m.localImagePath = v.localImagePath;
  const seen = strList(v.seen);
  if (seen) m.seen = seen;
  const assumed = strList(v.assumed);
  if (assumed) m.assumed = assumed;
  if (str(v.characterId)) m.characterId = v.characterId;
  if (str(v.subjectId)) m.subjectId = v.subjectId;
  return m;
}

/** A thread from anything, without pictures and unknown fields; null when it is not one (no object, no valid id). */
export function readThread(v: unknown): Omit<Thread, "ownerPc" | "updatedAt"> & { ownerPc?: string; updatedAt?: string } | null {
  if (!isObj(v) || !validId(v.id)) return null;
  // The shell never hands over a pending message; a `pending` field is dropped like any unknown field.
  const messages = (Array.isArray(v.messages) ? v.messages : []).map(readMessage).filter((m): m is ThreadMessage => m !== null);
  const shots = (Array.isArray(v.shots) ? v.shots : []).map(readShot).filter((s): s is ThreadShot => s !== null);
  const current = str(v.current) && shots.some((s) => s.id === v.current) ? v.current : null;
  const t: Omit<Thread, "ownerPc" | "updatedAt"> & { ownerPc?: string; updatedAt?: string } = {
    id: v.id,
    title: str(v.title) ? v.title : v.id,
    scope: v.scope === "shared" ? "shared" : "local",
    current,
    shots,
    messages,
  };
  if (t.scope === "shared" && Array.isArray(v.localShots)) t.localShots = v.localShots.map(readShot).filter((s): s is ThreadShot => s !== null);
  // A plain one-line PC name only (threads.test.ts keeps a name the thread already has; ISSUES 10).
  if (str(v.ownerPc) && v.ownerPc && v.ownerPc.length <= LIMITS.ownerPc && ![...v.ownerPc].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) t.ownerPc = v.ownerPc;
  if (str(v.updatedAt)) t.updatedAt = v.updatedAt;
  if (v.closed === true) t.closed = true;
  if (typeof v.sharedId === "string" && SHARED_ID.test(v.sharedId)) t.sharedId = v.sharedId;
  if (str(v.documentRef) && v.documentRef.length >= 1 && v.documentRef.length <= MAX_DOCUMENT_REF) t.documentRef = v.documentRef;
  return t;
}

export function createThreads(deps: ThreadsDeps): ThreadFiles {
  const dir = () => deps.path.join(deps.userData(), "Local", "threads");
  const file = (id: string) => deps.path.join(dir(), id, THREAD_FILE);
  /** A new session can reuse the number of a closed one (closed threads are not listed): the closed thread is kept beside it. */
  const keepClosed = (t: Thread) => {
    if (t.closed || !deps.fs.existsSync(file(t.id))) return;
    let old: string;
    try {
      old = deps.fs.readFileSync(file(t.id), "utf8");
      if (readThread(JSON.parse(old))?.closed !== true) return;
    } catch {
      return;
    }
    deps.fs.writeFileSync(deps.path.join(dir(), t.id, `thread-closed-${t.updatedAt.replace(/[^0-9]/g, "")}.json`), old, "utf8");
  };
  return {
    save(value) {
      const big = overLimit(value);
      if (big) throw new Error(`Frag could not save the thread: ${big}. Start a new session and ask again.`);
      const r = readThread(value);
      if (!r) throw new Error("Frag could not save the thread: it was not readable (a thread needs an id of letters, digits, - or _, not a Windows device name such as CON). Ask again to save it.");
      const t: Thread = {
        id: r.id,
        title: r.title,
        scope: r.scope,
        ownerPc: r.ownerPc ?? deps.ownerPc(),
        updatedAt: deps.now().toISOString(),
        current: r.current,
        shots: r.shots,
        messages: r.messages,
        ...(r.localShots ? { localShots: r.localShots } : {}),
        ...(r.closed ? { closed: true as const } : {}),
        ...(r.sharedId ? { sharedId: r.sharedId } : {}),
        ...(r.documentRef ? { documentRef: r.documentRef } : {}),
      };
      let failure: unknown = null;
      try {
        deps.fs.mkdirSync(deps.path.join(dir(), t.id), { recursive: true });
        keepClosed(t);
        deps.fs.writeFileSync(file(t.id), `${JSON.stringify(t, null, 2)}\n`, "utf8");
      } catch (e) {
        failure = e ?? "unknown error";
      }
      if (failure !== null) {
        const why = failure instanceof Error ? failure.message : String(failure);
        throw new Error(`Frag could not write ${THREAD_FILE} (${why}) in ${deps.path.join(dir(), t.id)}. Check that the user-data folder can be written, then ask again.`);
      }
      return t;
    },
    list() {
      let ids: string[];
      try {
        if (!deps.fs.existsSync(dir())) return [];
        ids = deps.fs.readdirSync(dir());
      } catch {
        return [];
      }
      const out: Thread[] = [];
      for (const id of ids) {
        if (!validId(id)) continue;
        let raw: unknown;
        try {
          if (!deps.fs.existsSync(file(id))) continue;
          raw = JSON.parse(deps.fs.readFileSync(file(id), "utf8"));
        } catch {
          continue;
        }
        if (overLimit(raw)) continue;
        const r = readThread(raw);
        if (!r || r.id !== id || r.closed) continue;
        const pictures = new Map<string, string | null>();
        const picture = (p: string) => {
          if (!pictures.has(p)) {
            let d: string | null;
            try {
              d = deps.readDataUrl(p);
            } catch {
              d = null;
            }
            pictures.set(p, d);
          }
          return pictures.get(p) ?? null;
        };
        // T9: a shot whose file is gone (retention) stays, marked missing, so the thread keeps it and the page shows a placeholder.
        const gone = (p: string) => {
          if (!deps.fileGone) return true;
          try {
            return deps.fileGone(p);
          } catch {
            return false;
          }
        };
        const withPicture = (s: ThreadShot): ThreadShot[] => {
          const d = picture(s.path);
          if (d) return [{ ...s, dataUrl: d }];
          return gone(s.path) ? [{ ...s, missing: true }] : [];
        };
        const shots = r.shots.flatMap(withPicture);
        const localShots = r.localShots?.flatMap(withPicture);
        const messages = r.messages.map((m) => {
          const p = m.imagePath ?? m.localImagePath;
          const d = p ? picture(p) : null;
          return d ? { ...m, image: d } : m;
        });
        out.push({
          id: r.id,
          title: r.title,
          scope: r.scope,
          ownerPc: r.ownerPc ?? "",
          updatedAt: r.updatedAt ?? "",
          current: r.current && shots.some((s) => s.id === r.current) ? r.current : null,
          shots,
          messages,
          ...(localShots ? { localShots } : {}),
          ...(r.sharedId ? { sharedId: r.sharedId } : {}),
          ...(r.documentRef ? { documentRef: r.documentRef } : {}),
        });
      }
      return out.sort((a, b) => (a.updatedAt < b.updatedAt ? -1 : a.updatedAt > b.updatedAt ? 1 : 0));
    },
    pinnedPaths() {
      return collect(false);
    },
    keptPaths() {
      return collect(true);
    },
  };
  /** The pinned shot paths of every thread file; with sharedToo, every shot of a Shared one as well. */
  function collect(sharedToo: boolean): string[] {
    const out = new Set<string>();
    let ids: string[];
    try {
      if (!deps.fs.existsSync(dir())) return [];
      ids = deps.fs.readdirSync(dir());
    } catch {
      return [];
    }
    for (const id of ids) {
      if (!validId(id)) continue;
      let names: string[];
      try {
        names = deps.fs.readdirSync(deps.path.join(dir(), id));
      } catch {
        continue;
      }
      for (const name of names) {
        if (name !== THREAD_FILE && !/^thread-closed-[0-9]*\.json$/.test(name)) continue;
        try {
          const raw: unknown = JSON.parse(deps.fs.readFileSync(deps.path.join(dir(), id, name), "utf8"));
          if (!isObj(raw)) continue;
          const shared = sharedToo && raw.scope === "shared";
          for (const k of ["shots", "localShots"]) {
            const list = raw[k];
            if (!Array.isArray(list)) continue;
            for (const s of list) if (isObj(s) && (shared || s.pinned === true) && str(s.path) && s.path) out.add(s.path);
          }
          if (shared && Array.isArray(raw.messages)) {
            for (const m of raw.messages) {
              if (!isObj(m)) continue;
              for (const k of ["imagePath", "localImagePath"]) if (str(m[k]) && m[k]) out.add(m[k] as string);
            }
          }
        } catch {
          /* an unreadable file is skipped */
        }
      }
    }
    return [...out];
  }
}
