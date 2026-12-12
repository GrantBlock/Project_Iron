// T2: sessions on the Shatter host (D19), one folder per session under the save location:
//   <root>/<slug>/session.json   the Session object (zod-checked, src/native/session.ts)
//   <root>/<slug>/shortcuts.json []  (T7)
//   <root>/<slug>/saved-chats.json   (T10, written on the first save)
//   <root>/<slug>/summaries/     (T6)
//   <root>/<slug>/clips/         (T5)
// `fs` and `path` are passed in (real temp folders in the tests). Every path is resolved and checked inside the save
// location; a slug is [a-z0-9-] only. The folder never moves on rename (A).
import nodePath from "node:path";
import { zipSync, type Zippable } from "fflate";
import type { z } from "zod";
import { createClipStore, type ClipStore, type ClipsFs } from "./clips";
import { createSummaryStore, type SummariesFs, type SummaryStore } from "./summaries";
import { buildSession, byActivity, check, isSafeSlug, patchSession, SessionSchema, slugify, uniqueSlug, type NewSession, type Session, type SessionPatch } from "../session";
import { ShortcutsSchema, type Shortcut } from "../shortcut";
import { SavedChatsSchema, type SavedChat } from "../savedChat";

export { isSafeSlug, slugify } from "../session";
export type { NewSession, Session, SessionPatch, SessionState } from "../session";

export const SESSION_FILE = "session.json";
export const SHORTCUTS_FILE = "shortcuts.json";
export const SAVED_CHATS_FILE = "saved-chats.json";
export const SUB_FOLDERS = ["summaries", "clips"] as const;

type PathLike = Pick<typeof nodePath, "resolve" | "relative" | "isAbsolute" | "join" | "sep">;

/** resolveInside with a given path module (posix or win32). */
export function resolveInsideWith(path: PathLike, root: string, ...parts: string[]): string {
  const base = path.resolve(root);
  const full = path.resolve(base, ...parts);
  const rel = path.relative(base, full);
  if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Shatter refused the path ${JSON.stringify(parts.join("/"))}: it is not inside the save location ${base}.`);
  }
  return full;
}

/** The resolved absolute path; throws (naming the save location) when it is not strictly inside root. */
export function resolveInside(root: string, ...parts: string[]): string {
  return resolveInsideWith(nodePath, root, ...parts);
}

/** JSON.parse + zod; the error names `file`, and each bad field (or "JSON" for bad JSON). */
export function parseSession(raw: string, file: string): Session {
  let value: unknown;
  let bad: string | null = null;
  try {
    value = JSON.parse(raw);
  } catch (e) {
    bad = e instanceof Error ? e.message : String(e);
  }
  if (bad !== null) throw new Error(`${file} is not valid JSON (${bad}). Fix or remove the file.`);
  return check(SessionSchema, value, file);
}

/** The part of node:fs the storage uses. */
export interface StorageFs {
  existsSync(p: string): boolean;
  readFileSync(p: string, encoding: "utf8"): string;
  readFileSync(p: string): Uint8Array;
  writeFileSync(p: string, data: string, encoding: "utf8"): void;
  /** T4: clip files (bytes). */
  writeFileSync(p: string, data: Uint8Array): void;
  renameSync(from: string, to: string): void;
  mkdirSync(p: string, options: { recursive: true }): unknown;
  readdirSync(p: string, options: { withFileTypes: true }): { name: string; isDirectory(): boolean; isFile(): boolean }[];
  rmSync(p: string, options: { recursive: true; force: true }): void;
}

export interface StorageDeps {
  fs: StorageFs;
  path: PathLike;
  /** The save location (absolute after resolve). */
  root: string;
  /** Epoch ms for lastActivity (default Date.now). */
  now?: () => number;
}

export interface SessionStorage {
  readonly root: string;
  list(): Session[];
  get(id: string): Session | null;
  getBySlug(slug: string): Session | null;
  create(input: NewSession): Session;
  update(id: string, patch: SessionPatch): Session | null;
  remove(id: string): boolean;
  dirOf(id: string): string | null;
  exportZip(id: string): Uint8Array | null;
  /** T4: the communal clips in each session's clips/ folder. */
  readonly clips: ClipStore;
  /** T6: the summaries in each session's summaries/ folder. */
  readonly summaries: SummaryStore;
  /** T7: <slug>/shortcuts.json in saved order; null for an unknown id; throws (naming shortcuts.json) when it is bad. */
  getShortcuts(id: string): Shortcut[] | null;
  /** T7: checks and writes shortcuts.json (throws, writing nothing, when bad); moves lastActivity; null for an unknown id. */
  saveShortcuts(id: string, list: unknown): Shortcut[] | null;
  /** T10: <slug>/saved-chats.json; [] when there is none yet; null for an unknown id; throws (naming saved-chats.json)
   *  when it is bad, also for a chatRef the model refuses (a file synced from another PC). */
  getSavedChats(id: string): SavedChat[] | null;
  /** T10: checks and writes saved-chats.json (throws, writing nothing, when bad); moves lastActivity; null for an unknown id. */
  saveSavedChats(id: string, list: unknown): SavedChat[] | null;
}

export function createStorage(deps: StorageDeps): SessionStorage {
  const { fs, path } = deps;
  const root = path.resolve(deps.root);
  const now = deps.now ?? Date.now;
  const inside = (...parts: string[]) => resolveInsideWith(path, root, ...parts);
  const folder = (slug: string) => {
    if (!isSafeSlug(slug)) throw new Error(`Shatter refused the session folder ${JSON.stringify(slug)}: a folder name has only a-z, 0-9 and "-".`);
    return inside(slug);
  };

  /** Write a file whole: a temp file then a rename, so a crash never leaves half a session.json. */
  const writeJson = (file: string, value: unknown) => {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    fs.renameSync(tmp, file);
  };

  const slugs = (): string[] => {
    if (!fs.existsSync(root)) return [];
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && isSafeSlug(d.name))
      .map((d) => d.name);
  };

  const readSlug = (slug: string): Session | null => {
    const file = path.join(folder(slug), SESSION_FILE);
    if (!fs.existsSync(file)) return null;
    const s = parseSession(fs.readFileSync(file, "utf8"), file);
    // A session.json copied into another folder still belongs to the folder it is in.
    return s.slug === slug ? s : { ...s, slug, shatterFile: `${slug}/${SESSION_FILE}` };
  };

  const list = (): Session[] => {
    const out: Session[] = [];
    const seen = new Set<string>();
    for (const slug of slugs()) {
      try {
        const s = readSlug(slug);
        // Two folders with the same id: the first one read wins (A).
        if (s && !seen.has(s.id)) {
          seen.add(s.id);
          out.push(s);
        }
      } catch {
        /* a bad or unreadable session.json is skipped here; getBySlug reports it */
      }
    }
    return out.sort(byActivity);
  };

  const get = (id: string): Session | null => (typeof id === "string" && id ? (list().find((s) => s.id === id) ?? null) : null);

  const save = (s: Session) => writeJson(path.join(folder(s.slug), SESSION_FILE), s);

  const addFolder = (zip: Zippable, dir: string, prefix: string) => {
    zip[`${prefix}/`] = new Uint8Array(0);
    if (!fs.existsSync(dir)) return;
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) addFolder(zip, p, `${prefix}/${d.name}`);
      else if (d.isFile()) zip[`${prefix}/${d.name}`] = fs.readFileSync(p);
    }
  };

  /** T7/T10: a per-session JSON list file; [] when missing, null for an unknown id, throws (naming the file) when bad. */
  const readList = <T,>(id: string, name: string, schema: z.ZodType<T[]>): T[] | null => {
    const s = get(id);
    if (!s) return null;
    const file = path.join(folder(s.slug), name);
    if (!fs.existsSync(file)) return [];
    let value: unknown;
    let bad: string | null = null;
    try {
      value = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      bad = e instanceof Error ? e.message : String(e);
    }
    if (bad !== null) throw new Error(`${file} is not valid JSON (${bad}). Fix or remove the file.`);
    return check(schema, value, file);
  };
  /** Checks the whole list (ids once each), writes it, moves lastActivity. */
  const saveList = <T extends { id: string },>(id: string, name: string, schema: z.ZodType<T[]>, value: unknown, what: string): T[] | null => {
    const s = get(id);
    if (!s) return null;
    const list = check(schema, value, name);
    const ids = new Set<string>();
    for (const x of list) {
      if (ids.has(x.id)) throw new Error(`${name} is not valid: two ${what} have the id ${JSON.stringify(x.id)}.`);
      ids.add(x.id);
    }
    writeJson(path.join(folder(s.slug), name), list);
    save({ ...s, lastActivity: new Date(Math.max(now(), Date.parse(s.lastActivity) + 1)).toISOString() });
    return list;
  };

  const storage: SessionStorage = {
    root,
    get clips() {
      return clips;
    },
    get summaries() {
      return summaries;
    },
    list,
    get,
    getBySlug: (slug) => readSlug(slug),
    create(input) {
      const draft = buildSession(input, "session", now());
      const slug = uniqueSlug(slugify(draft.name), (s) => fs.existsSync(inside(s)));
      const s: Session = { ...draft, slug, shatterFile: `${slug}/${SESSION_FILE}` };
      const dir = folder(slug);
      fs.mkdirSync(dir, { recursive: true });
      for (const sub of SUB_FOLDERS) fs.mkdirSync(path.join(dir, sub), { recursive: true });
      writeJson(path.join(dir, SHORTCUTS_FILE), []);
      save(s);
      return s;
    },
    update(id, patch) {
      const s = get(id);
      if (!s) return null;
      const next = patchSession(s, patch, now());
      save(next);
      return next;
    },
    remove(id) {
      const s = get(id);
      if (!s) return false;
      fs.rmSync(folder(s.slug), { recursive: true, force: true });
      return true;
    },
    dirOf(id) {
      const s = get(id);
      return s ? folder(s.slug) : null;
    },
    getShortcuts: (id) => readList(id, SHORTCUTS_FILE, ShortcutsSchema),
    saveShortcuts: (id, value) => saveList(id, SHORTCUTS_FILE, ShortcutsSchema, value, "shortcuts"),
    getSavedChats: (id) => readList(id, SAVED_CHATS_FILE, SavedChatsSchema),
    saveSavedChats: (id, value) => saveList(id, SAVED_CHATS_FILE, SavedChatsSchema, value, "saved chats"),
    exportZip(id) {
      const s = get(id);
      if (!s) return null;
      const dir = folder(s.slug);
      const zip: Zippable = {};
      for (const f of [SESSION_FILE, SHORTCUTS_FILE]) {
        const p = path.join(dir, f);
        if (fs.existsSync(p)) zip[`${s.slug}/${f}`] = fs.readFileSync(p);
      }
      // T10 review: the zip holds the validated list only (a bad or unsafe saved-chats.json is left out).
      let chats: SavedChat[] | null;
      try {
        chats = fs.existsSync(path.join(dir, SAVED_CHATS_FILE)) ? storage.getSavedChats(id) : null;
      } catch {
        chats = null;
      }
      if (chats) zip[`${s.slug}/${SAVED_CHATS_FILE}`] = new TextEncoder().encode(`${JSON.stringify(chats, null, 2)}\n`);
      for (const sub of SUB_FOLDERS) addFolder(zip, path.join(dir, sub), `${s.slug}/${sub}`);
      return zipSync(zip);
    },
  };
  const clips: ClipStore = createClipStore({ fs: fs as unknown as ClipsFs, path, storage });
  const summaries: SummaryStore = createSummaryStore({ fs: fs as unknown as SummariesFs, path, storage });
  return storage;
}
