// SPDX-License-Identifier: AGPL-3.0-only
// The in-memory `window.distill` bridge the browser tests inject before the app starts (Lydia, T5). With it the browser
// build runs as the desktop platform (src/main.tsx picks the desktop platform when `window.distill` is an object) against a
// fake Local library, and the test can read every write with its time. The shape is the T5 bridge in test/T5-CONTRACT.md.
// Node side: `installFakeBridge` is serialised by `page.addInitScript(installFakeBridge, seed)`, so its body uses nothing
// from this file; `fake(page)` is the test's handle on it.
import type { Page } from "@playwright/test";
import { SEED_BINARY, SEED_TEXT } from "./t5-fixtures";

export interface FakeSeed {
  library: { id: string; name: string };
  /** library-relative path -> text, or { base64 } for a binary file */
  files: Record<string, string | { base64: string }>;
}

export interface LogEntry {
  op: "create" | "write" | "rename";
  path: string;
  /** rename: the new path */
  to?: string;
  /** Date.now() in the page when the call reached the bridge */
  t: number;
  size: number;
}

export const defaultSeed = (extra: Record<string, string | { base64: string }> = {}): FakeSeed => ({
  library: { id: "lib-local", name: "Plant Notes" },
  files: {
    ...SEED_TEXT,
    ...Object.fromEntries(Object.entries(SEED_BINARY).map(([p, b]) => [p, { base64: b.toString("base64") }])),
    ...extra,
  },
});

/** Runs in the page (before the app's scripts). Self-contained. */
export function installFakeBridge(seed: FakeSeed): void {
  type Entry = { bytes: Uint8Array; rev: string };
  type Evt = { type: "create" | "change" | "delete"; path: string };
  const files = new Map<string, Entry>();
  const log: { op: string; path: string; to?: string; t: number; size: number }[] = [];
  const watchers = new Set<(e: Evt) => void>();
  let counter = 0;
  let held: Promise<void> | null = null;
  let failWrites = false;
  let failCreate: string | null = null;
  let release: (() => void) | null = null;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const newRev = () => `rev-${++counter}`;
  const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  for (const [p, v] of Object.entries(seed.files)) files.set(p, { bytes: typeof v === "string" ? enc.encode(v) : fromB64(v.base64), rev: newRev() });
  const hidden = (p: string) => p.split("/").some((s) => s === ".obsidian" || s === ".distill");
  const isNote = (p: string) => p.toLowerCase().endsWith(".md") && !hidden(p) && !p.split("/").some((s) => s.endsWith(".assets"));
  const fail = (code: string, p: string): never => {
    throw new Error(`${code}: ${p}`);
  };
  const waitHeld = async () => {
    while (held) await held;
  };
  const emit = (e: Evt) => setTimeout(() => watchers.forEach((w) => w(e)), 40);
  const entry = (op: string, path: string, size: number, to?: string) => log.push({ op, path, to, t: Date.now(), size });

  let lastKey = 0;
  window.addEventListener("keydown", () => (lastKey = Date.now()), true);

  const store = {
    async list(lib: string, folder: string) {
      if (lib !== seed.library.id) fail("not-found", lib);
      const prefix = folder ? `${folder}/` : "";
      const seen = new Map<string, { name: string; path: string; kind: "file" | "dir"; rev?: string }>();
      for (const [p, f] of files) {
        if (!p.startsWith(prefix) || hidden(p)) continue;
        const rest = p.slice(prefix.length);
        const i = rest.indexOf("/");
        if (i < 0) seen.set(rest, { name: rest, path: p, kind: "file", rev: f.rev });
        else seen.set(rest.slice(0, i), { name: rest.slice(0, i), path: prefix + rest.slice(0, i), kind: "dir" });
      }
      return [...seen.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
    },
    async read(lib: string, path: string) {
      if (lib !== seed.library.id) fail("not-found", lib);
      const f = files.get(path);
      if (!f) return fail("not-found", path);
      return { bytes: f.bytes.slice(), rev: f.rev };
    },
    async create(lib: string, path: string, bytes: Uint8Array) {
      if (lib !== seed.library.id) fail("not-found", lib);
      await waitHeld();
      entry("create", path, bytes.length);
      if (failWrites || (failCreate && path.includes(failCreate))) fail("io", "disk full");
      if (files.has(path)) fail("exists", path);
      const rev = newRev();
      files.set(path, { bytes: bytes.slice(), rev });
      return { rev };
    },
    async write(lib: string, path: string, bytes: Uint8Array, opts: { baseRev: string }) {
      if (lib !== seed.library.id) fail("not-found", lib);
      await waitHeld();
      entry("write", path, bytes.length);
      if (failWrites) fail("io", "disk full");
      const f = files.get(path);
      if (!f) return fail("not-found", path);
      if (opts.baseRev !== f.rev) return { ok: false as const, conflict: true as const, serverRev: f.rev };
      const rev = newRev();
      files.set(path, { bytes: bytes.slice(), rev });
      return { ok: true as const, rev };
    },
    async rename(lib: string, path: string, newName: string) {
      if (lib !== seed.library.id) fail("not-found", lib);
      await waitHeld();
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
      const to = dir + newName;
      entry("rename", path, 0, to);
      if (!files.has(path)) fail("not-found", path);
      if (files.has(to)) fail("exists", to);
      const stem = (p: string) => p.replace(/\.md$/i, "");
      const from = stem(path) + ".assets/";
      const dest = stem(to) + ".assets/";
      for (const [p, f] of [...files]) {
        if (p === path) {
          files.delete(p);
          files.set(to, f);
        } else if (p.startsWith(from)) {
          files.delete(p);
          files.set(dest + p.slice(from.length), f);
        }
      }
      return { path: to };
    },
  };

  const bridge = {
    async info() {
      return { kind: "desktop", version: "0.1.0" };
    },
    async libraries() {
      return [
        {
          id: seed.library.id,
          name: seed.library.name,
          scope: "local",
          isObsidianVault: false,
          reachable: true,
          status: "local",
          notes: [...files.keys()].filter(isNote).sort(),
        },
      ];
    },
    store,
    watch(lib: string, cb: (e: Evt) => void) {
      void lib;
      watchers.add(cb);
      return () => void watchers.delete(cb);
    },
  };
  Object.defineProperty(window, "distill", { value: bridge, configurable: true });

  const external = (path: string, bytes: Uint8Array) => {
    const had = files.has(path);
    files.set(path, { bytes, rev: newRev() });
    emit({ type: had ? "change" : "create", path });
  };
  const api = {
    log: () => log.map((l) => ({ ...l })),
    clearLog: () => void (log.length = 0),
    has: (p: string) => files.has(p),
    paths: () => [...files.keys()].sort(),
    text: (p: string) => (files.has(p) ? dec.decode(files.get(p)!.bytes) : null),
    base64: (p: string) => {
      const f = files.get(p);
      if (!f) return null;
      let s = "";
      for (const b of f.bytes) s += String.fromCharCode(b);
      return btoa(s);
    },
    external: (p: string, text: string) => external(p, enc.encode(text)),
    externalDelete: (p: string) => {
      files.delete(p);
      emit({ type: "delete", path: p });
    },
    /** While held, create/write/rename wait (the tab stays unsaved). */
    hold: (on: boolean) => {
      if (on && !held) held = new Promise<void>((r) => (release = r));
      if (!on && held) {
        const r = release;
        held = null;
        release = null;
        r?.();
      }
    },
    lastKey: () => lastKey,
    /** While on, every create/write rejects "io: disk full" (round 2, review r1). */
    failWrites: (on: boolean) => void (failWrites = on),
    /** While set, a create whose path contains `part` rejects "io: disk full"; null clears it. */
    failCreate: (part: string | null) => void (failCreate = part),
  };
  Object.defineProperty(window, "__fake", { value: Object.freeze(api), configurable: true });
}

interface Api {
  log(): LogEntry[];
  clearLog(): void;
  has(p: string): boolean;
  paths(): string[];
  text(p: string): string | null;
  base64(p: string): string | null;
  external(p: string, text: string): void;
  externalDelete(p: string): void;
  hold(on: boolean): void;
  lastKey(): number;
  failWrites(on: boolean): void;
  failCreate(part: string | null): void;
}
type Fake = { __fake: Api };

/** The test's handle on window.__fake. */
export function fake(page: Page) {
  return {
    log: () => page.evaluate(() => (window as unknown as Fake).__fake.log()),
    writes: async () => (await page.evaluate(() => (window as unknown as Fake).__fake.log())).filter((l) => l.op !== "rename"),
    clearLog: () => page.evaluate(() => (window as unknown as Fake).__fake.clearLog()),
    has: (p: string) => page.evaluate((x) => (window as unknown as Fake).__fake.has(x), p),
    paths: () => page.evaluate(() => (window as unknown as Fake).__fake.paths()),
    text: (p: string) => page.evaluate((x) => (window as unknown as Fake).__fake.text(x), p),
    base64: (p: string) => page.evaluate((x) => (window as unknown as Fake).__fake.base64(x), p),
    external: (p: string, text: string) => page.evaluate((a) => (window as unknown as Fake).__fake.external(a.p, a.text), { p, text }),
    externalDelete: (p: string) => page.evaluate((x) => (window as unknown as Fake).__fake.externalDelete(x), p),
    hold: (on: boolean) => page.evaluate((x) => (window as unknown as Fake).__fake.hold(x), on),
    lastKey: () => page.evaluate(() => (window as unknown as Fake).__fake.lastKey()),
    failWrites: (on: boolean) => page.evaluate((x) => (window as unknown as Fake).__fake.failWrites(x), on),
    failCreate: (part: string | null) => page.evaluate((x) => (window as unknown as Fake).__fake.failCreate(x), part),
    /** Library-relative paths of the `.md` files outside `.assets/`. */
    async notes() {
      return (await page.evaluate(() => (window as unknown as Fake).__fake.paths())).filter((p) => /\.md$/i.test(p) && !p.split("/").some((s) => s.endsWith(".assets")));
    },
  };
}
