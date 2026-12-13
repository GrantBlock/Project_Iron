// SPDX-License-Identifier: AGPL-3.0-only
// Local library adapter: Node fs passed in, atomic writes (temp + rename), fs.watch with a debounce.
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { assetsOf, dateStamp, isHiddenPath, normPath, parentOf, renameTarget, TRASH, writable } from "./paths";
import { StoreError, type Entry, type Store, type TrashEntry, type WatchEvent, type WriteResult } from "./types";

type Fs = typeof import("node:fs");
const TMP_RE = /\.distill-tmp-[0-9a-f]+$/;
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

  const exists = (rel: string) => fs.existsSync(abs(rel));
  const isFile = (rel: string) => {
    try {
      return fs.statSync(abs(rel)).isFile();
    } catch {
      return false;
    }
  };
  const isDir = (rel: string) => {
    try {
      return fs.statSync(abs(rel)).isDirectory();
    } catch {
      return false;
    }
  };
  const markTree = (rel: string, removed: boolean) => {
    const walk = (r: string) => {
      if (isDir(r)) for (const n of fs.readdirSync(abs(r))) walk(`${r}/${n}`);
      else if (isFile(r)) own.set(r, removed ? null : hash(fs.readFileSync(abs(r))));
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

  const store: Store = {
    async list(folder) {
      const f = normPath(folder, true);
      if (f && !isDir(f)) {
        if (exists(f)) throw new StoreError("invalid", "not a folder");
        throw new StoreError("not-found");
      }
      const out: Entry[] = [];
      for (const d of fs.readdirSync(abs(f), { withFileTypes: true })) {
        if (d.name === ".obsidian" || d.name === ".distill" || TMP_RE.test(d.name)) continue;
        if (!d.isFile() && !d.isDirectory()) continue;
        out.push({ name: d.name, path: f ? `${f}/${d.name}` : d.name, kind: d.isDirectory() ? "dir" : "file" });
      }
      return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
    async read(path) {
      const p = normPath(path);
      if (!isFile(p)) throw new StoreError("not-found");
      const bytes = new Uint8Array(fs.readFileSync(abs(p)));
      return { bytes, rev: hash(bytes) };
    },
    async create(path, bytes) {
      const p = writable(path);
      if (exists(p)) throw new StoreError("exists");
      atomicWrite(p, bytes);
      return { rev: hash(bytes) };
    },
    async write(path, bytes, opts): Promise<WriteResult> {
      const p = writable(path);
      if (!isFile(p)) throw new StoreError("not-found");
      const cur = hash(fs.readFileSync(abs(p)));
      if (cur !== opts.baseRev) return { ok: false, conflict: true, serverRev: cur };
      atomicWrite(p, bytes);
      return { ok: true, rev: hash(bytes) };
    },
    async mkdir(path) {
      const p = writable(path);
      fs.mkdirSync(abs(p), { recursive: true });
    },
    async move(path, to) {
      const from = writable(path);
      const dest = writable(to);
      if (!isFile(from)) throw new StoreError("not-found");
      if (from === dest) return { path: dest };
      const fa = assetsOf(from);
      const ta = assetsOf(dest);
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
      const p = writable(path);
      if (!isFile(p)) throw new StoreError("not-found");
      const trashPath = `${TRASH}/${dateStamp(now())}/${p}`;
      if (exists(trashPath)) throw new StoreError("exists", "already in today's trash");
      const fa = assetsOf(p);
      const hasAssets = p.endsWith(".md") && isDir(fa);
      moveTree(p, trashPath);
      if (hasAssets) moveTree(fa, assetsOf(trashPath));
      return { trashPath };
    },
    async restore(trashPath) {
      const t = normPath(trashPath);
      const m = /^\.distill\/trash\/\d{4}-\d{2}-\d{2}\/(.+)$/.exec(t);
      if (!m) throw new StoreError("bad-path");
      const orig = writable(m[1]);
      if (!isFile(t)) throw new StoreError("not-found");
      const ta = assetsOf(t);
      const hasAssets = t.endsWith(".md") && isDir(ta);
      if (exists(orig) || (hasAssets && exists(assetsOf(orig)))) throw new StoreError("exists");
      moveTree(t, orig);
      if (hasAssets) moveTree(ta, assetsOf(orig));
      return { path: orig };
    },
    async listTrash() {
      const out: TrashEntry[] = [];
      if (!isDir(TRASH)) return out;
      for (const date of fs.readdirSync(abs(TRASH)).sort()) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const base = `${TRASH}/${date}`;
        const walk = (rel: string) => {
          for (const d of fs.readdirSync(abs(`${base}/${rel}`.replace(/\/$/, "")), { withFileTypes: true })) {
            const r = rel ? `${rel}/${d.name}` : d.name;
            if (d.isDirectory()) {
              if (!d.name.endsWith(".assets")) walk(r);
            } else if (d.isFile() && !TMP_RE.test(d.name)) {
              out.push({ trashPath: `${base}/${r}`, originalPath: r, deletedAt: `${date}T00:00:00.000Z` });
            }
          }
        };
        walk("");
      }
      return out;
    },
    async purge(trashPath) {
      const t = normPath(trashPath);
      if (!t.startsWith(`${TRASH}/`)) throw new StoreError("bad-path");
      markTree(t, true);
      fs.rmSync(abs(t), { force: true });
      const ta = assetsOf(t);
      if (isDir(ta)) {
        markTree(ta, true);
        fs.rmSync(abs(ta), { recursive: true, force: true });
      }
    },
    async status() {
      return "local";
    },
    watch(cb) {
      const pending = new Map<string, ReturnType<typeof setTimeout>>();
      const known = new Map<string, string>();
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
          e = { type: prev === undefined && !wasSeen.has(rel) ? "create" : "change", path: rel };
          wasSeen.add(rel);
        } else if (!exists(rel)) {
          known.delete(rel);
          if (own.has(rel) && own.get(rel) === null) return;
          own.delete(rel);
          e = { type: "delete", path: rel };
        }
        if (e) cb(e);
      };
      const wasSeen = new Set<string>();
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
