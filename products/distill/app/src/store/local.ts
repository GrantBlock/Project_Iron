// SPDX-License-Identifier: AGPL-3.0-only
// Local library adapter: Node fs passed in, atomic writes (temp + rename), fs.watch with a debounce.
import { createHash, randomBytes } from "node:crypto";
import { join, sep } from "node:path";
import { assetsOf, dateStamp, isHiddenName, isHiddenPath, isUnsupportedName, normPath, numberedName, parentOf, renameTarget, TRASH, trashOriginal, trashParts, writable } from "./paths";
import { StoreError, type Entry, type Store, type TrashEntry, type WatchEvent, type WriteResult } from "./types";

type Fs = typeof import("node:fs");
const TMP_RE = /\.distill-tmp-[0-9a-f]+$/;
/**
 * T4 (A): the original path of each numbered trash copy of one day ("Idea 2.md" was "Idea.md"), in
 * `.distill/trash/<date>/.distill-originals.json`. A copy that is not in it was deleted from the path it names.
 */
const ORIGINALS = ".distill-originals.json";
const hash = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex").slice(0, 32);

export function createLocalStore(deps: { library: { id: string; root: string }; fs: Fs; now?: () => Date; debounceMs?: number }): Store {
  const { fs } = deps;
  const root = deps.library.root;
  const now = deps.now ?? (() => new Date());
  const debounceMs = deps.debounceMs ?? 100;
  const abs = (rel: string) => (rel ? join(root, ...rel.split("/")) : root);
  /** What Distill itself last left at a path: content hash, or null = removed. Used to skip echoes. */
  const own = new Map<string, string | null>();
  const watchers = new Set<{ close(): void }>();

  /**
   * Symlink guard, run on every path before it is read, created, written, moved or deleted: no part of `rel` below the
   * root may be a symlink (dangling ones included), and the deepest part that exists must resolve under realpath(root).
   */
  const guard = (rel: string): string => {
    let realRoot: string;
    try {
      realRoot = fs.realpathSync(root);
    } catch {
      throw new StoreError("not-found", "library folder is missing");
    }
    let deepest = root;
    let cur = root;
    for (const part of rel ? rel.split("/") : []) {
      cur = join(cur, part);
      let st: import("node:fs").Stats;
      try {
        st = fs.lstatSync(cur);
      } catch {
        break; // this part does not exist, so nothing below it does
      }
      if (st.isSymbolicLink()) throw new StoreError("bad-path", "symlink in path");
      deepest = cur;
      if (!st.isDirectory()) break;
    }
    let real: string;
    try {
      real = fs.realpathSync(deepest);
    } catch {
      throw new StoreError("bad-path");
    }
    if (real !== realRoot && !real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)) throw new StoreError("bad-path", "outside the library");
    return rel;
  };
  const safe = (p: string, allowRoot = false) => guard(normPath(p, allowRoot));
  const safeW = (p: string) => guard(writable(p));

  const exists = (rel: string) => fs.existsSync(abs(rel));
  const isFile = (rel: string) => {
    try {
      return fs.lstatSync(abs(rel)).isFile(); // a symlink is neither a file nor a folder here
    } catch {
      return false;
    }
  };
  const isDir = (rel: string) => {
    try {
      return fs.lstatSync(abs(rel)).isDirectory();
    } catch {
      return false;
    }
  };
  const markTree = (rel: string, removed: boolean) => {
    const walk = (r: string) => {
      if (isDir(r)) {
        // A folder Distill moves or deletes (a note's .assets/) is reported by the OS as removed; mark it as ours.
        if (removed) own.set(r, null);
        else own.delete(r);
        for (const n of fs.readdirSync(abs(r))) walk(`${r}/${n}`);
      } else if (isFile(r)) own.set(r, removed ? null : hash(fs.readFileSync(abs(r))));
    };
    walk(rel);
  };
  const atomicWrite = (rel: string, bytes: Uint8Array) => {
    const dir = parentOf(rel);
    if (dir) fs.mkdirSync(abs(dir), { recursive: true });
    const tmp = abs(rel) + `.distill-tmp-${randomBytes(6).toString("hex")}`;
    try {
      fs.writeFileSync(tmp, bytes);
      own.set(rel, hash(bytes));
      fs.renameSync(tmp, abs(rel));
    } catch (e) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* nothing left to clean */
      }
      throw e;
    }
  };
  /** Move a file or folder; records both ends as Distill's own. */
  const moveTree = (from: string, to: string) => {
    const dir = parentOf(to);
    if (dir) fs.mkdirSync(abs(dir), { recursive: true });
    markTree(from, true);
    fs.renameSync(abs(from), abs(to));
    markTree(to, false);
  };

  const originalsFile = (date: string) => `${TRASH}/${date}/${ORIGINALS}`;
  const readOriginals = (date: string): Record<string, string> => {
    const f = guard(originalsFile(date));
    if (!isFile(f)) return {};
    try {
      const o = JSON.parse(fs.readFileSync(abs(f), "utf8")) as unknown;
      if (!o || typeof o !== "object") return {};
      return Object.fromEntries(Object.entries(o as Record<string, unknown>).filter((kv): kv is [string, string] => typeof kv[1] === "string"));
    } catch {
      return {};
    }
  };
  const writeOriginals = (date: string, map: Record<string, string>) => {
    const f = guard(originalsFile(date));
    if (!Object.keys(map).length) {
      if (isFile(f)) {
        own.set(f, null);
        fs.rmSync(abs(f), { force: true });
      }
      return;
    }
    atomicWrite(f, new TextEncoder().encode(JSON.stringify(map, null, 2) + "\n"));
  };
  /** The path a trash copy came from: its numbered-copy record, else the path it names. */
  const originalOf = (t: string): string => {
    const { date, rest } = trashParts(t);
    return readOriginals(date)[rest] ?? trashOriginal(t);
  };
  const forget = (t: string) => {
    if (!/^\.distill\/trash\/\d{4}-\d{2}-\d{2}\/./.test(t)) return;
    const { date, rest } = trashParts(t);
    const map = readOriginals(date);
    if (rest in map) {
      delete map[rest];
      writeOriginals(date, map);
    }
  };

  const store: Store = {
    async list(folder, opts) {
      const f = safe(folder, true);
      if (f && !isDir(f)) {
        if (exists(f)) throw new StoreError("invalid", "not a folder");
        throw new StoreError("not-found");
      }
      const out: Entry[] = [];
      for (const d of fs.readdirSync(abs(f), { withFileTypes: true })) {
        if (isHiddenName(d.name) || TMP_RE.test(d.name)) continue;
        const rel = f ? `${f}/${d.name}` : d.name;
        if (!d.isFile() && !d.isDirectory()) {
          if (opts?.links) out.push({ name: d.name, path: rel, kind: "file", link: true });
          continue;
        }
        const e: Entry = { name: d.name, path: rel, kind: d.isDirectory() ? "dir" : "file" };
        if (isUnsupportedName(d.name)) e.unsupported = true;
        out.push(e);
      }
      return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
    async read(path) {
      const p = safe(path);
      if (!isFile(p)) throw new StoreError("not-found");
      const bytes = new Uint8Array(fs.readFileSync(abs(p)));
      return { bytes, rev: hash(bytes) };
    },
    async create(path, bytes) {
      const p = safeW(path);
      if (exists(p)) throw new StoreError("exists");
      atomicWrite(p, bytes);
      return { rev: hash(bytes) };
    },
    async write(path, bytes, opts): Promise<WriteResult> {
      const p = safeW(path);
      if (!isFile(p)) throw new StoreError("not-found");
      const cur = hash(fs.readFileSync(abs(p)));
      if (cur !== opts.baseRev) return { ok: false, conflict: true, serverRev: cur };
      atomicWrite(p, bytes);
      return { ok: true, rev: hash(bytes) };
    },
    async mkdir(path) {
      const p = safeW(path);
      fs.mkdirSync(abs(p), { recursive: true });
    },
    async move(path, to) {
      const from = safeW(path);
      const dest = safeW(to);
      if (!isFile(from)) throw new StoreError("not-found");
      if (from === dest) return { path: dest };
      const fa = assetsOf(from);
      const ta = assetsOf(dest);
      guard(fa);
      guard(ta);
      const hasAssets = from.endsWith(".md") && isDir(fa);
      if (exists(dest) || (hasAssets && exists(ta))) throw new StoreError("exists");
      moveTree(from, dest);
      if (hasAssets) moveTree(fa, ta);
      return { path: dest };
    },
    async rename(path, newName) {
      return store.move(path, renameTarget(path, newName));
    },
    async delete(path) {
      const p = safeW(path);
      if (!isFile(p)) throw new StoreError("not-found");
      const date = dateStamp(now());
      // A copy of the same path already in today's trash: this one is numbered (" 2", " 3" …), never refused (T4, A).
      let rest = p;
      for (let n = 2; exists(`${TRASH}/${date}/${rest}`) || exists(assetsOf(`${TRASH}/${date}/${rest}`)); n++) {
        if (n > 999) throw new StoreError("exists", "too many copies in today's trash");
        rest = numberedName(p, n);
      }
      const trashPath = guard(`${TRASH}/${date}/${rest}`);
      const fa = guard(assetsOf(p));
      guard(assetsOf(trashPath));
      const hasAssets = p.endsWith(".md") && isDir(fa);
      moveTree(p, trashPath);
      if (hasAssets) moveTree(fa, assetsOf(trashPath));
      // Written after the move (review r1 nit): a move that throws leaves no record of a copy that is not there.
      if (rest !== p) writeOriginals(date, { ...readOriginals(date), [rest]: p });
      return { trashPath };
    },
    async restore(trashPath) {
      const t = safe(trashPath);
      if (!isFile(t)) throw new StoreError("not-found");
      const orig = guard(writable(originalOf(t)));
      const ta = guard(assetsOf(t));
      guard(assetsOf(orig));
      const hasAssets = t.endsWith(".md") && isDir(ta);
      if (exists(orig) || (hasAssets && exists(assetsOf(orig)))) throw new StoreError("exists");
      moveTree(t, orig);
      if (hasAssets) moveTree(ta, assetsOf(orig));
      forget(t);
      return { path: orig };
    },
    async listTrash() {
      const out: TrashEntry[] = [];
      guard(TRASH);
      if (!isDir(TRASH)) return out;
      for (const date of fs.readdirSync(abs(TRASH)).sort()) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const base = `${TRASH}/${date}`;
        const originals = readOriginals(date);
        const walk = (rel: string) => {
          for (const d of fs.readdirSync(abs(`${base}/${rel}`.replace(/\/$/, "")), { withFileTypes: true })) {
            const r = rel ? `${rel}/${d.name}` : d.name;
            if (d.isDirectory()) {
              if (!d.name.endsWith(".assets")) walk(r);
            } else if (d.isFile() && !TMP_RE.test(d.name) && r !== ORIGINALS) {
              out.push({ trashPath: `${base}/${r}`, originalPath: originals[r] ?? r, deletedAt: `${date}T00:00:00.000Z` });
            }
          }
        };
        walk("");
      }
      return out;
    },
    async purge(trashPath) {
      const t = safe(trashPath);
      if (!t.startsWith(`${TRASH}/`)) throw new StoreError("bad-path");
      guard(assetsOf(t));
      markTree(t, true);
      fs.rmSync(abs(t), { force: true });
      const ta = assetsOf(t);
      if (isDir(ta)) {
        markTree(ta, true);
        fs.rmSync(abs(ta), { recursive: true, force: true });
      }
      forget(t);
    },
    async status() {
      return "local";
    },
    watch(cb) {
      const pending = new Map<string, ReturnType<typeof setTimeout>>();
      /** What the watcher last saw at a path: content hash, or SEEN for a file that existed at watch() start (not hashed). */
      const known = new Map<string, string>();
      const SEEN = "";
      const seed = (rel: string, depth: number) => {
        if (depth > 64) return;
        let ents: import("node:fs").Dirent[];
        try {
          ents = fs.readdirSync(abs(rel), { withFileTypes: true });
        } catch {
          return;
        }
        for (const d of ents) {
          if (isHiddenName(d.name) || TMP_RE.test(d.name)) continue;
          const r = rel ? `${rel}/${d.name}` : d.name;
          if (d.isDirectory()) seed(r, depth + 1);
          else if (d.isFile()) known.set(r, SEEN);
        }
      };
      seed("", 0);
      let closed = false;
      const settle = (rel: string) => {
        pending.delete(rel);
        if (closed) return;
        let e: WatchEvent | null = null;
        if (isFile(rel)) {
          const h = hash(fs.readFileSync(abs(rel)));
          const prev = known.get(rel);
          known.set(rel, h);
          if (own.get(rel) === h) return;
          own.delete(rel);
          if (prev === h) return;
          e = { type: prev === undefined ? "create" : "change", path: rel };
        } else if (!exists(rel)) {
          known.delete(rel);
          if (own.has(rel) && own.get(rel) === null) return;
          own.delete(rel);
          e = { type: "delete", path: rel };
        }
        if (e) cb(e);
      };
      let w: import("node:fs").FSWatcher | null = null;
      try {
        w = fs.watch(root, { recursive: true }, (_ev, name) => {
          if (closed || !name) return;
          const rel = String(name).split(/[\\/]/).join("/");
          if (isHiddenPath(rel) || TMP_RE.test(rel)) return;
          if (isDir(rel)) return;
          const t = pending.get(rel);
          if (t) clearTimeout(t);
          pending.set(rel, setTimeout(() => settle(rel), debounceMs));
        });
        w.on("error", () => undefined);
      } catch {
        w = null;
      }
      const handle = {
        close() {
          closed = true;
          for (const t of pending.values()) clearTimeout(t);
          pending.clear();
          w?.close();
          watchers.delete(handle);
        },
      };
      watchers.add(handle);
      return { ready: new Promise<void>((r) => setTimeout(r, 50)), close: handle.close };
    },
    async close() {
      for (const w of [...watchers]) w.close();
    },
  };
  return store;
}
