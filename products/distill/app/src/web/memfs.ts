// SPDX-License-Identifier: AGPL-3.0-only
// T13 (A): the small synchronous file system the web build gives the desktop's sync layer (src/sync/engine.ts, queue.ts) and its
// libraries file, kept in memory and written through to IndexedDB `distill` (object store `files`), so the Shared cache, the offline
// queue and the last library listing survive a reload. Only the calls those modules make are here. Paths are absolute, "/"-separated.
// Hoard's rules: the database is named `distill`, nothing else is opened; no token is ever written here (the modules never get one).

type Data = Uint8Array;
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { ignoreBOM: true });

class FsError extends Error {
  code: string;
  constructor(code: string, op: string, path: string) {
    super(`${code}: ${op} '${path}'`);
    this.code = code;
  }
}

const norm = (p: string): string => {
  const out: string[] = [];
  for (const s of String(p).split("/")) {
    if (!s || s === ".") continue;
    if (s === "..") out.pop();
    else out.push(s);
  }
  return "/" + out.join("/");
};
const parent = (p: string) => (p === "/" ? "/" : norm(p.slice(0, p.lastIndexOf("/")) || "/"));

export const DB_NAME = "distill";
const STORE = "files";

export interface MemFs {
  /** The object handed to the modules as `fs` (typed loosely: only the members they call). */
  fs: typeof import("node:fs");
  /** Resolves when every write so far is in IndexedDB. */
  flush(): Promise<void>;
  /** Resolves when the pending writes are in and the database is closed. */
  close(): Promise<void>;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Loads what IndexedDB holds, then answers synchronously from memory and writes every change through, in order. */
export async function createMemFs(): Promise<MemFs> {
  const files = new Map<string, Data>();
  const dirs = new Set<string>(["/"]);
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return resolve();
          const k = String(c.key);
          const v = c.value as unknown;
          if (v instanceof Uint8Array) files.set(k, v);
          else if (v instanceof ArrayBuffer) files.set(k, new Uint8Array(v));
          c.continue();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  for (const k of files.keys()) for (let d = parent(k); ; d = parent(d)) {
    dirs.add(d);
    if (d === "/") break;
  }

  // Write-through, one transaction per change, in order.
  let chain: Promise<void> = Promise.resolve();
  let closed = false;
  const persist = (puts: [string, Data][], dels: string[]) => {
    if (!db || closed) return;
    chain = chain.then(
      () =>
        new Promise<void>((resolve) => {
          try {
            const tx = db.transaction(STORE, "readwrite");
            const st = tx.objectStore(STORE);
            for (const k of dels) st.delete(k);
            for (const [k, v] of puts) st.put(v, k);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
          } catch {
            resolve();
          }
        }),
    );
  };

  const fds = new Map<number, string>();
  let nextFd = 3;
  const pathOf = (p: string | number) => (typeof p === "number" ? (fds.get(p) ?? "") : norm(p));
  const toData = (d: unknown): Data => (typeof d === "string" ? enc.encode(d) : d instanceof Uint8Array ? new Uint8Array(d) : enc.encode(String(d)));
  const isDir = (p: string) => dirs.has(p);
  const mkdirp = (p: string) => {
    for (let d = p; !dirs.has(d); d = parent(d)) dirs.add(d);
  };
  const statOf = (p: string) => {
    const f = files.get(p);
    if (f) return { isDirectory: () => false, isFile: () => true, size: f.length, mtimeMs: 0 };
    if (isDir(p)) return { isDirectory: () => true, isFile: () => false, size: 0, mtimeMs: 0 };
    throw new FsError("ENOENT", "stat", p);
  };
  const readdir = (p0: string) => {
    const p = norm(p0);
    if (!isDir(p)) throw new FsError(files.has(p) ? "ENOTDIR" : "ENOENT", "scandir", p);
    const pre = p === "/" ? "/" : p + "/";
    const names = new Set<string>();
    for (const k of files.keys()) if (k.startsWith(pre)) names.add(k.slice(pre.length).split("/")[0]!);
    for (const d of dirs) if (d.startsWith(pre) && d.length > pre.length) names.add(d.slice(pre.length).split("/")[0]!);
    return [...names].sort();
  };
  const readFile = (p0: string | number, o?: unknown) => {
    const p = pathOf(p0);
    const f = files.get(p);
    if (!f) throw new FsError(isDir(p) ? "EISDIR" : "ENOENT", "open", p);
    const encoding = typeof o === "string" ? o : (o as { encoding?: string } | undefined)?.encoding;
    return encoding ? dec.decode(f) : new Uint8Array(f);
  };
  const writeFile = (p0: string | number, data: unknown) => {
    const p = pathOf(p0);
    if (isDir(p)) throw new FsError("EISDIR", "open", p);
    mkdirp(parent(p));
    const d = toData(data);
    files.set(p, d);
    persist([[p, d]], []);
  };
  const rename = (a0: string, b0: string) => {
    const a = norm(a0);
    const b = norm(b0);
    const f = files.get(a);
    if (!f) {
      if (isDir(a)) {
        const moves: [string, Data][] = [];
        const dels: string[] = [];
        for (const [k, v] of [...files]) if (k.startsWith(a + "/")) {
          const nk = b + k.slice(a.length);
          files.delete(k);
          files.set(nk, v);
          dels.push(k);
          moves.push([nk, v]);
        }
        for (const d of [...dirs]) if (d === a || d.startsWith(a + "/")) {
          dirs.delete(d);
          dirs.add(b + d.slice(a.length));
        }
        mkdirp(parent(b));
        persist(moves, dels);
        return;
      }
      throw new FsError("ENOENT", "rename", a);
    }
    mkdirp(parent(b));
    files.delete(a);
    files.set(b, f);
    persist([[b, f]], [a]);
  };
  const unlink = (p0: string) => {
    const p = norm(p0);
    if (!files.delete(p)) throw new FsError("ENOENT", "unlink", p);
    persist([], [p]);
  };
  const rm = (p0: string, o?: { force?: boolean; recursive?: boolean }) => {
    const p = norm(p0);
    if (files.has(p)) return unlink(p);
    if (isDir(p)) {
      const dels: string[] = [];
      for (const k of [...files.keys()]) if (k.startsWith(p + "/")) {
        files.delete(k);
        dels.push(k);
      }
      for (const d of [...dirs]) if (d === p || d.startsWith(p + "/")) dirs.delete(d);
      if (p === "/") dirs.add("/");
      persist([], dels);
      return;
    }
    if (!o?.force) throw new FsError("ENOENT", "rm", p);
  };

  const fs = {
    existsSync: (p: string) => files.has(norm(p)) || isDir(norm(p)),
    statSync: (p: string) => statOf(norm(p)),
    readFileSync: readFile,
    writeFileSync: writeFile,
    mkdirSync: (p: string) => void mkdirp(norm(p)),
    readdirSync: (p: string) => readdir(p),
    renameSync: rename,
    unlinkSync: unlink,
    rmSync: rm,
    openSync: (p: string, flags?: string) => {
      const n = norm(p);
      if (flags === "w") writeFile(n, new Uint8Array());
      else if (!files.has(n) && !isDir(n)) throw new FsError("ENOENT", "open", n);
      const fd = nextFd++;
      fds.set(fd, n);
      return fd;
    },
    writeSync: (fd: number, data: unknown) => {
      const p = fds.get(fd);
      if (!p) throw new FsError("EBADF", "write", String(fd));
      const prev = files.get(p) ?? new Uint8Array();
      const add = toData(data);
      const next = new Uint8Array(prev.length + add.length);
      next.set(prev);
      next.set(add, prev.length);
      writeFile(p, next);
      return add.length;
    },
    fsyncSync: () => undefined,
    closeSync: (fd: number) => void fds.delete(fd),
    promises: {
      readdir: async (p: string) => readdir(p),
      readFile: async (p: string, o?: unknown) => readFile(p, o),
      writeFile: async (p: string, d: unknown) => writeFile(p, d),
      rename: async (a: string, b: string) => rename(a, b),
      rm: async (p: string, o?: { force?: boolean }) => rm(p, o),
      mkdir: async (p: string) => void mkdirp(norm(p)),
    },
  };
  return {
    fs: fs as unknown as typeof import("node:fs"),
    flush: () => chain,
    close() {
      const done = chain.then(() => db?.close());
      closed = true;
      return done;
    },
  };
}
