// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T7 acceptance (Lydia, before the code): where the index cache lives and how it is reached. The renderer builds and uses the index (in a worker, A);
// the main process only keeps the text in `<userData>/search-index/index.json` (ISSUES 7: per PC, never in a library, never synced) and hands it back.
// Whether a cache is usable (version, damage) is `loadSearchIndex`'s job (test/t7-search.test.ts); the files-equal-cache story is the Electron e2e.
// Contract: test/T7-CONTRACT.md "The cache". The platform half is test/t7-platform.test.ts.
import * as fs from "node:fs";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerIpc } from "../src/native/ipc";

type Handler = (event: unknown, ...args: unknown[]) => Promise<{ ok: boolean; value?: unknown; error?: string }>;
const APP = "distill://app/";
let home: string;
let root: string;
let handlers: Map<string, Handler>;
let closeAll: () => void;
const sender = { isDestroyed: () => false, send: () => undefined, once: () => undefined };
const ok = { senderFrame: { url: APP }, sender };
const foreign = { senderFrame: { url: "https://example.invalid/" }, sender };
const call = (channel: string, ev: unknown, ...args: unknown[]) => handlers.get(channel)!(ev, ...args);
const cacheDir = () => join(home, "search-index");

function hashTree(dir: string): string {
  const h = createHash("sha256");
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(d, e.name), r);
      else h.update(`F:${r}\n`).update(readFileSync(join(d, e.name)));
    }
  };
  walk(dir, "");
  return h.digest("hex");
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "distill-t7-cache-"));
  root = join(home, "Lib");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "A.md"), "# A\n\nzebra\n");
  writeFileSync(join(home, "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: "l1", name: "Lib", root, scope: "local", isObsidianVault: false }] }));
  handlers = new Map();
  closeAll = registerIpc({ ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never, fs, settingsDir: home, version: "0.1.0", isAppUrl: (u) => u.startsWith(APP) }).closeAll;
});
afterEach(() => {
  closeAll();
  rmSync(home, { recursive: true, force: true });
});

describe("main process: distill:search-cache:load / :save", () => {
  it("both channels exist", () => {
    expect(handlers.has("distill:search-cache:load")).toBe(true);
    expect(handlers.has("distill:search-cache:save")).toBe(true);
  });
  it("load with no cache answers null (not an error), and makes nothing on disk", async () => {
    expect(await call("distill:search-cache:load", ok)).toEqual({ ok: true, value: null });
    expect(existsSync(cacheDir())).toBe(false);
  });
  it("save writes `<userData>/search-index/index.json` with exactly the text; load gives it back, byte for byte", async () => {
    const text = JSON.stringify({ version: 1, note: "Überlast ✓ \u0000 end" });
    expect(await call("distill:search-cache:save", ok, text)).toEqual({ ok: true, value: null });
    expect(readFileSync(join(cacheDir(), "index.json"), "utf8")).toBe(text);
    expect(await call("distill:search-cache:load", ok)).toEqual({ ok: true, value: text });
  });
  it("a second save replaces the first; the folder holds the one file and no temp file (atomic: temp name, then rename)", async () => {
    await call("distill:search-cache:save", ok, "first");
    await call("distill:search-cache:save", ok, "second, longer than the first");
    expect(readdirSync(cacheDir())).toEqual(["index.json"]);
    expect(readFileSync(join(cacheDir(), "index.json"), "utf8")).toBe("second, longer than the first");
  });
  it("a large text (6 MB) goes through", async () => {
    const big = "x".repeat(6 * 1024 * 1024);
    expect((await call("distill:search-cache:save", ok, big)).ok).toBe(true);
    expect((await call("distill:search-cache:load", ok)).value).toBe(big);
  });
  it("whatever is in the file is handed back as it is (the renderer decides it is damaged); a deleted file reads as null again", async () => {
    mkdirSync(cacheDir(), { recursive: true });
    writeFileSync(join(cacheDir(), "index.json"), "{ not json");
    expect(await call("distill:search-cache:load", ok)).toEqual({ ok: true, value: "{ not json" });
    rmSync(join(cacheDir(), "index.json"));
    expect(await call("distill:search-cache:load", ok)).toEqual({ ok: true, value: null });
  });
  it("only the app's own page may call it; a text that is not a string is refused and nothing is written", async () => {
    expect((await call("distill:search-cache:save", foreign, "x")).ok).toBe(false);
    expect((await call("distill:search-cache:load", foreign)).ok).toBe(false);
    for (const bad of [undefined, null, 42, { a: 1 }, ["x"], new Uint8Array([1])]) expect((await call("distill:search-cache:save", ok, bad)).ok, String(bad)).toBe(false);
    expect(existsSync(join(cacheDir(), "index.json"))).toBe(false);
  });
  it("never writes into a library: a library folder is byte-identical after any number of saves and loads", async () => {
    const before = hashTree(root);
    for (let i = 0; i < 3; i++) {
      await call("distill:search-cache:save", ok, `cache ${i}`);
      await call("distill:search-cache:load", ok);
    }
    expect(hashTree(root)).toBe(before);
    expect(readdirSync(root).sort()).toEqual(["A.md"]);
  });
});
