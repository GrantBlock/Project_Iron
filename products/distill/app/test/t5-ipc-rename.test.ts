// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T5 round 2 (Lydia), review r1 should-fix 6: the main-process IPC `rename` of a note only accepts a `.md` target.
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const rename = (from: string, to: string) => handlers.get("distill:store:rename")!({ senderFrame: { url: APP }, sender }, "l1", from, to);

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "distill-ipc-r2-"));
  root = join(home, "Lib");
  mkdirSync(join(root, "A.assets"), { recursive: true });
  writeFileSync(join(root, "A.md"), "# A\n");
  writeFileSync(join(root, "A.assets", "pic.png"), "x");
  writeFileSync(join(home, "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: "l1", name: "Lib", root, scope: "local", isObsidianVault: false }] }));
  handlers = new Map();
  closeAll = registerIpc({ ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never, fs, settingsDir: home, version: "0.1.0", isAppUrl: (u) => u.startsWith(APP) }).closeAll;
});
afterEach(() => {
  closeAll();
  rmSync(home, { recursive: true, force: true });
});

describe("T5 IPC rename target extension (review r1 item 6)", () => {
  it.each(["B.txt", "B", "B.md.txt", "B.png", "B.md ", "run.sh", ".md.exe"])("refuses %j with bad-path and changes nothing", async (name) => {
    const r = await rename("A.md", name);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^bad-path: /);
    expect(existsSync(join(root, "A.md"))).toBe(true);
    expect(existsSync(join(root, "A.assets", "pic.png"))).toBe(true);
    expect(existsSync(join(root, name))).toBe(false);
  });

  it.each(["B.md", "B.MD", "Pump skid notes.md"])("still renames to %j, taking the .assets folder along", async (name) => {
    const r = await rename("A.md", name);
    expect(r).toEqual({ ok: true, value: { path: name } });
    expect(existsSync(join(root, name))).toBe(true);
    expect(existsSync(join(root, name.replace(/\.md$/i, ".assets"), "pic.png"))).toBe(true);
  });
});
