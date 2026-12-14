// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T7 round 2 (Lydia), review r1 should-fix 4: the cache's save is atomic for ONE write, but (a) two saves in flight must land in the order they were
// asked (the last state wins on disk) and (b) a `.index-*.tmp` left by a crash between the write and the rename is never loaded and is removed.
// Contract: test/T7-CONTRACT.md "Round 2". Same harness as test/t7-cache.test.ts.
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerIpc } from "../src/native/ipc";

type Handler = (event: unknown, ...args: unknown[]) => Promise<{ ok: boolean; value?: unknown; error?: string }>;
const APP = "distill://app/";
let home: string;
let handlers: Map<string, Handler>;
let closeAll: () => void;
const sender = { isDestroyed: () => false, send: () => undefined, once: () => undefined };
const ok = { senderFrame: { url: APP }, sender };
const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(ok, ...args);
const cacheDir = () => join(home, "search-index");
const tmpFiles = () => (existsSync(cacheDir()) ? readdirSync(cacheDir()).filter((n) => /^\.index-.*\.tmp$/.test(n)) : []);

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "distill-t7-cache2-"));
  const root = join(home, "Lib");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(home, "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: "l1", name: "Lib", root, scope: "local", isObsidianVault: false }] }));
  handlers = new Map();
  closeAll = registerIpc({ ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never, fs, settingsDir: home, version: "0.1.0", isAppUrl: (u) => u.startsWith(APP) }).closeAll;
});
afterEach(() => {
  closeAll();
  rmSync(home, { recursive: true, force: true });
});

describe("T7 round 2: overlapping cache saves land in the order they were asked", () => {
  // A big first save takes longest to write, so with unchained saves it renames last and an OLDER state wins. Several rounds make a lucky order unlikely.
  it.each([1, 2, 3, 4, 5])("round %i: a big save, then a small one, without waiting: the small (last) one is on disk, and no temp file is left", async (round) => {
    const big = JSON.stringify({ version: 1, round, pad: "x".repeat(48 * 1024 * 1024) });
    const last = JSON.stringify({ version: 1, round, last: true });
    const a = call("distill:search-cache:save", big);
    const b = call("distill:search-cache:save", last);
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.ok).toBe(true);
    expect(rb.ok).toBe(true);
    expect(readFileSync(join(cacheDir(), "index.json"), "utf8")).toBe(last);
    expect(tmpFiles()).toEqual([]);
    expect(readdirSync(cacheDir())).toEqual(["index.json"]);
  });

  it("three saves in a row, the middle one the biggest: the third wins, and load answers it", async () => {
    const one = JSON.stringify({ n: 1, pad: "a".repeat(20 * 1024 * 1024) });
    const two = JSON.stringify({ n: 2, pad: "b".repeat(60 * 1024 * 1024) });
    const three = JSON.stringify({ n: 3 });
    const all = await Promise.all([call("distill:search-cache:save", one), call("distill:search-cache:save", two), call("distill:search-cache:save", three)]);
    expect(all.every((r) => r.ok)).toBe(true);
    expect(await call("distill:search-cache:load")).toEqual({ ok: true, value: three });
  });

  it("a save that fails (too big for the channel) does not stop the saves after it", async () => {
    const bad = await call("distill:search-cache:save", 12345 as never);
    expect(bad.ok).toBe(false);
    const good = JSON.stringify({ n: 1 });
    expect((await call("distill:search-cache:save", good)).ok).toBe(true);
    expect(await call("distill:search-cache:load")).toEqual({ ok: true, value: good });
  });
});

describe("T7 round 2: a temp file left by a crash", () => {
  const LEFT = ".index-4242-7.tmp";
  it("with no index.json, a leftover .index-*.tmp is not loaded: load answers null, and the temp file is removed", async () => {
    mkdirSync(cacheDir(), { recursive: true });
    writeFileSync(join(cacheDir(), LEFT), JSON.stringify({ version: 1, notes: ["half written"] }));
    expect(await call("distill:search-cache:load")).toEqual({ ok: true, value: null });
    expect(tmpFiles()).toEqual([]);
    expect(existsSync(join(cacheDir(), "index.json"))).toBe(false);
  });
  it("with an index.json, load answers the index.json text (never the temp file's), and the leftover temp files are removed", async () => {
    const good = JSON.stringify({ version: 1, notes: [], fine: true });
    mkdirSync(cacheDir(), { recursive: true });
    writeFileSync(join(cacheDir(), "index.json"), good);
    writeFileSync(join(cacheDir(), LEFT), "NEWER BUT UNFINISHED");
    writeFileSync(join(cacheDir(), ".index-4242-8.tmp"), "");
    expect(await call("distill:search-cache:load")).toEqual({ ok: true, value: good });
    expect(tmpFiles()).toEqual([]);
    expect(readFileSync(join(cacheDir(), "index.json"), "utf8")).toBe(good);
  });
  it("only .index-*.tmp is removed: another file in the folder stays", async () => {
    mkdirSync(cacheDir(), { recursive: true });
    writeFileSync(join(cacheDir(), "index.json"), "{}");
    writeFileSync(join(cacheDir(), "notes.txt"), "mine");
    writeFileSync(join(cacheDir(), LEFT), "x");
    await call("distill:search-cache:load");
    expect(readdirSync(cacheDir()).sort()).toEqual(["index.json", "notes.txt"]);
  });
  it("after a save, the next load still answers that save", async () => {
    mkdirSync(cacheDir(), { recursive: true });
    writeFileSync(join(cacheDir(), LEFT), "x");
    const text = JSON.stringify({ version: 1, saved: true });
    expect((await call("distill:search-cache:save", text)).ok).toBe(true);
    expect(await call("distill:search-cache:load")).toEqual({ ok: true, value: text });
    expect(tmpFiles()).toEqual([]);
  });
});
