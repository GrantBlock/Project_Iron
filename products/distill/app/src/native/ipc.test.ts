// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// Coder's unit tests (Hrongar, T5) for the main process's IPC over the T3 store: the sender check, argument checks,
// the store calls and the error text. The Electron side is covered by e2e-electron/t5-editor.spec.ts.
import * as fs from "node:fs";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerIpc } from "./ipc";

type Handler = (event: unknown, ...args: unknown[]) => Promise<{ ok: boolean; value?: unknown; error?: string }>;
const APP = "distill://app/";
let home: string;
let root: string;
let handlers: Map<string, Handler>;
let closeAll: () => void;
const sender = { isDestroyed: () => false, send: () => undefined, once: () => undefined };
const call = (channel: string, url: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url }, sender }, ...args);
const ok = async (channel: string, ...args: unknown[]) => {
  const r = await call(channel, APP, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "distill-ipc-"));
  root = join(home, "Lib");
  mkdirSync(join(root, "Sub"), { recursive: true });
  mkdirSync(join(root, "A.assets"), { recursive: true });
  mkdirSync(join(root, ".obsidian"), { recursive: true });
  writeFileSync(join(root, "A.md"), "# A\n");
  writeFileSync(join(root, "A.assets", "inner.md"), "x");
  writeFileSync(join(root, "Sub", "B.md"), "# B\n");
  writeFileSync(join(root, ".obsidian", "C.md"), "x");
  writeFileSync(
    join(home, "libraries.json"),
    JSON.stringify({ version: 1, libraries: [{ id: "l1", name: "Lib", root, scope: "local", isObsidianVault: false }, { id: "s1", name: "Plant", root: "Plant", scope: "shared", isObsidianVault: false }] }),
  );
  handlers = new Map();
  closeAll = registerIpc({ ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never, fs, settingsDir: home, version: "0.1.0", isAppUrl: (u) => u.startsWith(APP) }).closeAll;
});
afterEach(() => {
  closeAll();
  rmSync(home, { recursive: true, force: true });
});

describe("T5 main-process IPC", () => {
  it("refuses a caller that is not the app page, before doing anything", async () => {
    const r = await call("distill:store:create", "file:///evil.html", "l1", "X.md", new Uint8Array([1]));
    expect(r).toEqual({ ok: false, error: "invalid: not the Distill window" });
    expect(fs.existsSync(join(root, "X.md"))).toBe(false);
    expect((await call("distill:info", "https://example.invalid/")).ok).toBe(false);
  });

  it("lists libraries with their notes, without .assets and hidden folders; Shared has no host", async () => {
    expect(await ok("distill:libraries")).toEqual([
      { id: "l1", name: "Lib", scope: "local", isObsidianVault: false, reachable: true, status: "local", notes: ["A.md", "Sub/B.md"] },
      { id: "s1", name: "Plant", scope: "shared", isObsidianVault: false, reachable: false, status: "no-host", notes: [] },
    ]);
  });

  it("reads, creates, writes with baseRev, renames with the .assets folder", async () => {
    const { rev } = (await ok("distill:store:read", "l1", "A.md")) as { bytes: Uint8Array; rev: string };
    expect((await ok("distill:store:write", "l1", "A.md", new TextEncoder().encode("# A2\n"), { baseRev: "stale" })) as object).toMatchObject({ ok: false, conflict: true });
    expect((await ok("distill:store:write", "l1", "A.md", new TextEncoder().encode("# A2\n"), { baseRev: rev })) as object).toMatchObject({ ok: true });
    expect(readFileSync(join(root, "A.md"), "utf8")).toBe("# A2\n");
    await ok("distill:store:create", "l1", "New/C.md", new Uint8Array([65]));
    expect(readFileSync(join(root, "New", "C.md"), "utf8")).toBe("A");
    expect(await ok("distill:store:rename", "l1", "A.md", "Z.md")).toEqual({ path: "Z.md" });
    expect(fs.existsSync(join(root, "Z.assets", "inner.md"))).toBe(true);
  });

  it("rejects with '<code>: <path>' and refuses bad arguments", async () => {
    expect(await call("distill:store:create", APP, "l1", "Sub/B.md", new Uint8Array([1]))).toEqual({ ok: false, error: "exists: Sub/B.md" });
    expect(await call("distill:store:read", APP, "l1", "nope.md")).toEqual({ ok: false, error: "not-found: nope.md" });
    expect((await call("distill:store:read", APP, "l1", "../x.md")).error).toMatch(/^bad-path: /);
    expect((await call("distill:store:create", APP, "l1", ".obsidian/x.md", new Uint8Array([1]))).error).toMatch(/^protected: /);
    expect((await call("distill:store:create", APP, "l1", "Y.md", "not bytes")).error).toBe("invalid: bad arguments");
    expect((await call("distill:store:read", APP, "s1", "A.md")).error).toMatch(/^no-host: /);
  });

  it("binds watch ids to the sending window: another window's unwatch or same id never closes this one (review r1 item 7)", async () => {
    type Sent = [string, string, { type: string; path: string }];
    const make = (id: number) => {
      const sent: Sent[] = [];
      return { sent, s: { id, isDestroyed: () => false, send: (...a: unknown[]) => void sent.push(a as Sent), once: () => undefined } };
    };
    const a = make(1);
    const b = make(2);
    const as = (s: unknown, channel: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url: APP }, sender: s }, ...args);
    expect((await as(a.s, "distill:watch", "l1", "w1")).ok).toBe(true);
    expect((await as(b.s, "distill:watch", "l1", "w1")).ok).toBe(true);
    expect((await as(b.s, "distill:unwatch", "w1")).ok).toBe(true);
    writeFileSync(join(root, "Outside.md"), "# from another program\n");
    await expect.poll(() => a.sent.some(([, id, e]) => id === "w1" && e.path === "Outside.md"), { timeout: 5000 }).toBe(true);
    expect(b.sent.some(([, , e]) => e.path === "Outside.md")).toBe(false);
  });
});
