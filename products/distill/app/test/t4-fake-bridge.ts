// SPDX-License-Identifier: AGPL-3.0-only
// The in-memory `window.distill` bridge of the T4 tests (Lydia): several libraries (Local and Shared), a host that can go
// offline, the T4 store members (mkdir, move, delete, restore, listTrash, purge, transfer) and a trash. Same shape as the T5
// bridge (test/t5-fake-bridge.ts, which the T5 tests keep) plus test/T4-CONTRACT.md "The bridge". Node side: `installFakeBridge4`
// is serialised by `page.addInitScript(installFakeBridge4, seed)`, so its body uses nothing from this file; `fake4(page)` is the
// test's handle on it. The real Shared host cannot be run in a browser: Electron e2e uses the fake Netting server instead.
import type { Page } from "@playwright/test";

export type HostMode = "online" | "offline" | "no-host" | "unauthorized";

export interface T4Seed {
  libraries: { id: string; name: string; scope: "local" | "shared"; files: Record<string, string | { base64: string }> }[];
  /** Applies to every Shared library. */
  host: HostMode;
  /** Round 2 (T6): `<library id>:<path>` of notes whose `read` waits until `releaseReads()` (a slow disk or host). */
  holdReads?: string[];
}

export interface Op {
  op: "create" | "write" | "rename" | "move" | "delete" | "restore" | "mkdir" | "purge" | "transfer";
  library: string;
  path: string;
  /** rename / move / transfer: the new path; restore: the restored path; delete: the trash path */
  to?: string;
  /** transfer: the target library */
  toLibrary?: string;
  t: number;
}

/** Runs in the page (before the app's scripts). Self-contained. */
export function installFakeBridge4(seed: T4Seed): void {
  type Entry = { bytes: Uint8Array; rev: string };
  type Evt = { type: "create" | "change" | "delete"; path: string };
  interface Lib {
    meta: T4Seed["libraries"][number];
    files: Map<string, Entry>;
    dirs: Set<string>;
    trash: Map<string, string>; // trashPath -> original path
    trashAt: Map<string, string>; // trashPath -> ISO time
  }
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  let counter = 0;
  const newRev = () => `rev-${++counter}`;
  let host: T4Seed["host"] = seed.host;
  let hold = false;
  let release: () => void = () => undefined;
  // Round 2 (T6): slow reads, a failing libraries() list, and failing writes (counted from arming).
  const held = new Set(seed.holdReads ?? []);
  let releaseReads: () => void = () => undefined;
  const readsGate = new Promise<void>((r) => (releaseReads = r));
  let librariesDown = false;
  let librariesCalls = 0;
  let writeFail: { from: number; count: number; seen: number } | null = null;
  const ops: Op[] = [];
  const listCalls: { library: string; folder: string }[] = [];
  const watchers = new Map<string, Set<(e: Evt) => void>>();
  const libs = new Map<string, Lib>();
  const hidden = (p: string) => p.split("/").some((s) => s === ".obsidian" || s === ".distill");
  const isAssets = (p: string) => p.split("/").some((s) => s.endsWith(".assets"));
  const isNote = (p: string) => /\.md$/i.test(p) && !hidden(p) && !isAssets(p);
  const unsupported = (name: string) => /[. ]$/.test(name) || name.includes(":");
  const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  const assetsOf = (p: string) => p.replace(/\.md$/i, "") + ".assets";
  const fail = (code: string, p: string): never => {
    throw new Error(`${code}: ${p}`);
  };
  const addDirs = (l: Lib, path: string) => {
    for (let d = parentOf(path); d; d = parentOf(d)) l.dirs.add(d);
  };
  for (const meta of seed.libraries) {
    const l: Lib = { meta, files: new Map(), dirs: new Set(), trash: new Map(), trashAt: new Map() };
    for (const [p, v] of Object.entries(meta.files)) {
      l.files.set(p, { bytes: typeof v === "string" ? enc.encode(v) : fromB64(v.base64), rev: newRev() });
      addDirs(l, p);
    }
    libs.set(meta.id, l);
  }
  const get = (id: string): Lib => libs.get(id) ?? fail("not-found", id);
  const gate = (id: string): Lib => {
    const l = get(id);
    if (l.meta.scope === "shared" && host !== "online") fail(host === "offline" ? "offline" : host, id);
    return l;
  };
  const emit = (id: string, e: Evt) => setTimeout(() => watchers.get(id)?.forEach((w) => w(e)), 40);
  const log = (o: Omit<Op, "t">) => ops.push({ ...o, t: Date.now() });
  const today = () => new Date().toISOString().slice(0, 10);
  const checkName = (p: string) => {
    if (p.split("/").some((s) => !s || s === ".." || unsupported(s))) fail("bad-path", p);
  };
  /** Move every file at `from` (and, for a note, `<note>.assets/…`) to `to`; the files of both stay in place on `exists`. */
  const moveNote = (l: Lib, from: string, to: string, target: Lib = l) => {
    if (!l.files.has(from)) fail("not-found", from);
    const fa = assetsOf(from) + "/";
    const ta = assetsOf(to) + "/";
    const group = [...l.files.keys()].filter((p) => p === from || p.startsWith(fa));
    for (const p of group) {
      const dest = p === from ? to : ta + p.slice(fa.length);
      if (target.files.has(dest)) fail("exists", dest);
    }
    for (const p of group) {
      const dest = p === from ? to : ta + p.slice(fa.length);
      target.files.set(dest, { bytes: l.files.get(p)!.bytes, rev: newRev() });
      l.files.delete(p);
      addDirs(target, dest);
    }
  };
  const trashPathFor = (l: Lib, path: string) => {
    const dir = `.distill/trash/${today()}`;
    let candidate = `${dir}/${path}`;
    for (let n = 2; l.files.has(candidate) || l.trash.has(candidate); n++) candidate = `${dir}/${path.replace(/\.md$/i, "")} ${n}.md`;
    return candidate;
  };

  const store = {
    async list(lib: string, folder: string) {
      const l = gate(lib);
      listCalls.push({ library: lib, folder });
      const prefix = folder ? `${folder}/` : "";
      if (folder && ![...l.files.keys()].some((p) => p.startsWith(prefix)) && !l.dirs.has(folder)) fail("not-found", folder);
      const seen = new Map<string, { name: string; path: string; kind: "file" | "dir"; rev?: string; unsupported?: true }>();
      const add = (name: string, kind: "file" | "dir", rev?: string) => {
        const e: { name: string; path: string; kind: "file" | "dir"; rev?: string; unsupported?: true } = { name, path: prefix + name, kind };
        if (rev) e.rev = rev;
        if (unsupported(name)) e.unsupported = true;
        seen.set(name, e);
      };
      for (const [p, f] of l.files) {
        if (!p.startsWith(prefix) || hidden(p)) continue;
        const rest = p.slice(prefix.length);
        const i = rest.indexOf("/");
        if (i < 0) add(rest, "file", f.rev);
        else add(rest.slice(0, i), "dir");
      }
      for (const d of l.dirs) if (d.startsWith(prefix) && !hidden(d) && !d.slice(prefix.length).includes("/") && d.length > prefix.length) add(d.slice(prefix.length), "dir");
      return [...seen.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
    },
    async read(lib: string, path: string) {
      if (held.has(`${lib}:${path}`)) await readsGate;
      const f = gate(lib).files.get(path);
      if (!f) return fail("not-found", path);
      return { bytes: f.bytes.slice(), rev: f.rev };
    },
    async create(lib: string, path: string, bytes: Uint8Array) {
      const l = gate(lib);
      checkName(path);
      log({ op: "create", library: lib, path });
      if (l.files.has(path)) fail("exists", path);
      const rev = newRev();
      l.files.set(path, { bytes: bytes.slice(), rev });
      addDirs(l, path);
      return { rev };
    },
    async write(lib: string, path: string, bytes: Uint8Array, opts: { baseRev: string }) {
      const l = gate(lib);
      log({ op: "write", library: lib, path });
      if (writeFail) {
        const n = ++writeFail.seen;
        if (n >= writeFail.from && n < writeFail.from + writeFail.count) fail("io", path);
      }
      const f = l.files.get(path);
      if (!f) return fail("not-found", path);
      if (opts.baseRev !== f.rev) return { ok: false as const, conflict: true as const, serverRev: f.rev };
      const rev = newRev();
      l.files.set(path, { bytes: bytes.slice(), rev });
      return { ok: true as const, rev };
    },
    async rename(lib: string, path: string, newName: string) {
      const l = gate(lib);
      if (!/\.md$/i.test(newName)) fail("bad-path", newName);
      const to = parentOf(path) ? `${parentOf(path)}/${newName}` : newName;
      checkName(to);
      log({ op: "rename", library: lib, path, to });
      moveNote(l, path, to);
      return { path: to };
    },
    async mkdir(lib: string, path: string) {
      const l = gate(lib);
      checkName(path);
      log({ op: "mkdir", library: lib, path });
      l.dirs.add(path);
      addDirs(l, path);
    },
    async move(lib: string, path: string, to: string) {
      const l = gate(lib);
      checkName(to);
      log({ op: "move", library: lib, path, to });
      if (path !== to) moveNote(l, path, to);
      return { path: to };
    },
    async delete(lib: string, path: string) {
      const l = gate(lib);
      if (!l.files.has(path)) fail("not-found", path);
      const trashPath = trashPathFor(l, path);
      log({ op: "delete", library: lib, path, to: trashPath });
      const fa = assetsOf(path) + "/";
      const ta = assetsOf(trashPath) + "/";
      for (const p of [...l.files.keys()]) {
        if (p !== path && !p.startsWith(fa)) continue;
        l.files.set(p === path ? trashPath : ta + p.slice(fa.length), { bytes: l.files.get(p)!.bytes, rev: newRev() });
        l.files.delete(p);
      }
      l.trash.set(trashPath, path);
      l.trashAt.set(trashPath, new Date().toISOString());
      return { trashPath };
    },
    async restore(lib: string, trashPath: string) {
      const l = gate(lib);
      const orig = l.trash.get(trashPath);
      if (!orig) return fail("not-found", trashPath);
      const fa = assetsOf(trashPath) + "/";
      const ta = assetsOf(orig) + "/";
      const group = [...l.files.keys()].filter((p) => p === trashPath || p.startsWith(fa));
      for (const p of group) if (l.files.has(p === trashPath ? orig : ta + p.slice(fa.length))) fail("exists", orig);
      for (const p of group) {
        const dest = p === trashPath ? orig : ta + p.slice(fa.length);
        l.files.set(dest, { bytes: l.files.get(p)!.bytes, rev: newRev() });
        l.files.delete(p);
        addDirs(l, dest);
      }
      l.trash.delete(trashPath);
      l.trashAt.delete(trashPath);
      log({ op: "restore", library: lib, path: trashPath, to: orig });
      return { path: orig };
    },
    async listTrash(lib: string) {
      const l = gate(lib);
      return [...l.trash].map(([trashPath, originalPath]) => ({ trashPath, originalPath, deletedAt: l.trashAt.get(trashPath)! }));
    },
    async purge(lib: string, trashPath: string) {
      const l = gate(lib);
      if (!l.trash.has(trashPath)) fail("not-found", trashPath);
      log({ op: "purge", library: lib, path: trashPath });
      const fa = assetsOf(trashPath) + "/";
      for (const p of [...l.files.keys()]) if (p === trashPath || p.startsWith(fa)) l.files.delete(p);
      l.trash.delete(trashPath);
      l.trashAt.delete(trashPath);
    },
    async transfer(fromLib: string, path: string, toLib: string, toPath: string) {
      const a = gate(fromLib);
      const b = gate(toLib);
      checkName(toPath);
      log({ op: "transfer", library: fromLib, path, to: toPath, toLibrary: toLib });
      if (hold) {
        // Round 2: a slow copy. The source's revision is taken now; if the note changed by the time the copy is "done", the
        // transfer stops with `invalid` and changes nothing (test/T4-CONTRACT.md "Round 2", rule 1).
        const rev0 = a.files.get(path)?.rev;
        await new Promise<void>((r) => (release = r));
        if (a.files.get(path)?.rev !== rev0) fail("invalid", "the note changed while it was being copied");
      }
      moveNote(a, path, toPath, b);
      emit(toLib, { type: "create", path: toPath });
      return { path: toPath };
    },
  };

  const bridge = {
    async info() {
      return { kind: "desktop", version: "0.1.0" };
    },
    async libraries() {
      librariesCalls++;
      if (librariesDown) fail("io", "libraries");
      return [...libs.values()].map((l) => {
        const shared = l.meta.scope === "shared";
        const reachable = !shared || host === "online";
        return {
          id: l.meta.id,
          name: l.meta.name,
          scope: l.meta.scope,
          isObsidianVault: false,
          reachable,
          status: shared ? host : "local",
          notes: reachable ? [...l.files.keys()].filter(isNote).sort() : [],
        };
      });
    },
    store,
    watch(lib: string, cb: (e: Evt) => void) {
      if (!watchers.has(lib)) watchers.set(lib, new Set());
      watchers.get(lib)!.add(cb);
      return () => void watchers.get(lib)?.delete(cb);
    },
  };
  Object.defineProperty(window, "distill", { value: bridge, configurable: true });

  const api = {
    ops: () => ops.map((o) => ({ ...o })),
    clearOps: () => void (ops.length = 0),
    listCalls: () => listCalls.map((c) => ({ ...c })),
    clearListCalls: () => void (listCalls.length = 0),
    has: (lib: string, p: string) => get(lib).files.has(p),
    paths: (lib: string) => [...get(lib).files.keys()].sort(),
    text: (lib: string, p: string) => (get(lib).files.has(p) ? dec.decode(get(lib).files.get(p)!.bytes) : null),
    base64: (lib: string, p: string) => {
      const f = get(lib).files.get(p);
      if (!f) return null;
      let s = "";
      for (const b of f.bytes) s += String.fromCharCode(b);
      return btoa(s);
    },
    setHost: (m: T4Seed["host"]) => void (host = m),
    releaseReads: () => releaseReads(),
    setLibrariesDown: (b: boolean) => void (librariesDown = b),
    librariesCalls: () => librariesCalls,
    failWrites: (from: number, count: number) => void (writeFail = { from, count, seen: 0 }),
    clearFailWrites: () => void (writeFail = null),
    holdTransfers: () => void (hold = true),
    releaseTransfer: () => {
      hold = false;
      release();
    },
    external: (lib: string, p: string, text: string) => {
      const l = get(lib);
      const had = l.files.has(p);
      l.files.set(p, { bytes: enc.encode(text), rev: newRev() });
      addDirs(l, p);
      emit(lib, { type: had ? "change" : "create", path: p });
    },
    externalDelete: (lib: string, p: string) => {
      get(lib).files.delete(p);
      emit(lib, { type: "delete", path: p });
    },
  };
  Object.defineProperty(window, "__fake4", { value: Object.freeze(api), configurable: true });
}

interface Api {
  ops(): Op[];
  clearOps(): void;
  listCalls(): { library: string; folder: string }[];
  clearListCalls(): void;
  has(lib: string, p: string): boolean;
  paths(lib: string): string[];
  text(lib: string, p: string): string | null;
  base64(lib: string, p: string): string | null;
  setHost(m: HostMode): void;
  releaseReads(): void;
  setLibrariesDown(b: boolean): void;
  librariesCalls(): number;
  failWrites(from: number, count: number): void;
  clearFailWrites(): void;
  holdTransfers(): void;
  releaseTransfer(): void;
  external(lib: string, p: string, text: string): void;
  externalDelete(lib: string, p: string): void;
}
type Fake4 = { __fake4: Api };

/** The test's handle on window.__fake4. */
export function fake4(page: Page) {
  return {
    ops: () => page.evaluate(() => (window as unknown as Fake4).__fake4.ops()),
    clearOps: () => page.evaluate(() => (window as unknown as Fake4).__fake4.clearOps()),
    listCalls: () => page.evaluate(() => (window as unknown as Fake4).__fake4.listCalls()),
    clearListCalls: () => page.evaluate(() => (window as unknown as Fake4).__fake4.clearListCalls()),
    has: (lib: string, p: string) => page.evaluate((a) => (window as unknown as Fake4).__fake4.has(a.lib, a.p), { lib, p }),
    paths: (lib: string) => page.evaluate((l) => (window as unknown as Fake4).__fake4.paths(l), lib),
    text: (lib: string, p: string) => page.evaluate((a) => (window as unknown as Fake4).__fake4.text(a.lib, a.p), { lib, p }),
    base64: (lib: string, p: string) => page.evaluate((a) => (window as unknown as Fake4).__fake4.base64(a.lib, a.p), { lib, p }),
    /** Round 2: the next `transfer` waits (a slow host) until `releaseTransfer`; it then stops with `invalid` if the source changed meanwhile. */
    holdTransfers: () => page.evaluate(() => (window as unknown as Fake4).__fake4.holdTransfers()),
    releaseTransfer: () => page.evaluate(() => (window as unknown as Fake4).__fake4.releaseTransfer()),
    /** Round 2 (T6): let the reads held by the seed's `holdReads` go on. */
    releaseReads: () => page.evaluate(() => (window as unknown as Fake4).__fake4.releaseReads()),
    /** Round 2 (T6): `libraries()` throws until set back (the app's list failed). */
    setLibrariesDown: (b: boolean) => page.evaluate((x) => (window as unknown as Fake4).__fake4.setLibrariesDown(x), b),
    librariesCalls: () => page.evaluate(() => (window as unknown as Fake4).__fake4.librariesCalls()),
    /** Round 2 (T6): from now on, the `from`-th write call (1 = the next one) and the `count - 1` after it throw `io`; nothing is stored. */
    failWrites: (from: number, count = 1) => page.evaluate((a) => (window as unknown as Fake4).__fake4.failWrites(a.from, a.count), { from, count }),
    clearFailWrites: () => page.evaluate(() => (window as unknown as Fake4).__fake4.clearFailWrites()),
    setHost: (m: HostMode) => page.evaluate((x) => (window as unknown as Fake4).__fake4.setHost(x), m),
    external: (lib: string, p: string, text: string) => page.evaluate((a) => (window as unknown as Fake4).__fake4.external(a.lib, a.p, a.text), { lib, p, text }),
    externalDelete: (lib: string, p: string) => page.evaluate((a) => (window as unknown as Fake4).__fake4.externalDelete(a.lib, a.p), { lib, p }),
    /** Library-relative paths of the notes (outside `.assets/` and hidden folders). */
    async notes(lib: string) {
      return (await page.evaluate((l) => (window as unknown as Fake4).__fake4.paths(l), lib)).filter((p) => /\.md$/i.test(p) && !p.split("/").some((s) => s.endsWith(".assets") || s === ".distill" || s === ".obsidian"));
    },
    /** Library-relative paths of the trash copies of notes (`.distill/trash/…`, outside `.assets/`). */
    async trash(lib: string) {
      return (await page.evaluate((l) => (window as unknown as Fake4).__fake4.paths(l), lib)).filter((p) => p.startsWith(".distill/trash/") && /\.md$/i.test(p) && !p.split("/").some((s) => s.endsWith(".assets")));
    },
    /** Every file of a note's `.assets/` folder, library-relative. */
    async assets(lib: string, note: string) {
      const prefix = note.replace(/\.md$/i, "") + ".assets/";
      return (await page.evaluate((l) => (window as unknown as Fake4).__fake4.paths(l), lib)).filter((p) => p.startsWith(prefix));
    },
  };
}
