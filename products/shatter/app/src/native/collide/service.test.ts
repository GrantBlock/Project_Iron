// @vitest-environment node
// T4 (Hrongar): Settings → Collide folders (folders.ts), the main-process service (service.ts) and the bridge's
// clips/collide channels, with temp folders and fakes.
import * as fs from "node:fs";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Clip, NewClip } from "../clip";
import { EVENT_CHANNELS, INVOKE_CHANNELS } from "../bridge";
import { registerBridge, type IpcEventLike } from "../ipc";
import { DEFAULT_SETTINGS } from "../settings";
import { collideFolderDefault, readFolderList, writeFolderList, COLLIDE_FOLDERS_FILE } from "./folders";
import { createCollideService } from "./service";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const temp = () => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t4-svc-")));
  dirs.push(d);
  return d;
};
const layout = () => {
  const root = temp();
  const p = { userData: path.join(root, "userData"), documents: path.join(root, "Documents"), appData: path.join(root, "AppData") };
  return { root, ...p, deps: { fs, path, userData: () => p.userData, documents: () => p.documents, appData: () => p.appData } };
};

describe("T4 Collide folders setting", () => {
  it("defaults to Documents/Collide/Markups, or the folder Collide's settings name", () => {
    const l = layout();
    expect(collideFolderDefault(l.deps)).toBe(path.join(l.documents, "Collide", "Markups"));
    const custom = path.join(l.root, "Elsewhere");
    fs.mkdirSync(path.join(l.appData, "Collide"), { recursive: true });
    fs.writeFileSync(path.join(l.appData, "Collide", "settings.json"), JSON.stringify({ hotkey: "Ctrl+Alt+S", markupsFolder: custom }));
    expect(collideFolderDefault(l.deps)).toBe(custom);
    expect(readFolderList(l.deps)).toEqual({ folders: [custom], custom: [], defaultFolder: custom, defaultFound: true });
    fs.writeFileSync(path.join(l.appData, "Collide", "settings.json"), "{broken");
    expect(collideFolderDefault(l.deps)).toBe(path.join(l.documents, "Collide", "Markups"));
  });

  it("saves the list in its own file; empty means the default; relative paths are refused", () => {
    const l = layout();
    const def = path.join(l.documents, "Collide", "Markups");
    expect(readFolderList(l.deps)).toEqual({ folders: [def], custom: [], defaultFolder: def, defaultFound: false });
    const a = path.join(l.root, "A");
    expect(writeFolderList(l.deps, [` ${a} `, a, ""])).toEqual({ folders: [a], custom: [a], defaultFolder: def, defaultFound: false });
    expect(JSON.parse(fs.readFileSync(path.join(l.userData, COLLIDE_FOLDERS_FILE), "utf8"))).toEqual({ folders: [a] });
    expect(() => writeFolderList(l.deps, ["relative/x"])).toThrow(/full path/);
    expect(() => writeFolderList(l.deps, "nope")).toThrow(/could not read/);
    expect(writeFolderList(l.deps, []).folders).toEqual([def]);
  });
});

describe("T4 Collide service", () => {
  it("sends a new .md to the active session, else to Unsorted, stamped with this PC; folders can change", async () => {
    const l = layout();
    const watched = path.join(l.root, "W");
    fs.mkdirSync(watched, { recursive: true });
    writeFolderList(l.deps, [watched]);
    const added: { sessionId: string; clip: NewClip }[] = [];
    let unsortedCalls = 0;
    const svc = createCollideService({
      ...l.deps,
      clips: {
        add: async (sessionId, clip) => (added.push({ sessionId, clip }), { id: "x" } as Clip),
        unsorted: async () => (unsortedCalls++, "unsorted-id"),
      },
      sourcePC: () => "pc-2",
    });
    svc.start();
    try {
      fs.writeFileSync(path.join(watched, "first.md"), "# one");
      await expect.poll(() => added.length, { timeout: 4000 }).toBe(1);
      expect(added[0]).toMatchObject({ sessionId: "unsorted-id", clip: { type: "markdown", origin: "collide", name: "first.md", sourcePC: "pc-2", pullOnly: false } });
      expect(unsortedCalls).toBe(1);
      svc.setActive("s-1");
      fs.writeFileSync(path.join(watched, "second.md"), "# two");
      await expect.poll(() => added.length, { timeout: 4000 }).toBe(2);
      expect(added[1].sessionId).toBe("s-1");
      const other = path.join(l.root, "Other");
      fs.mkdirSync(other);
      expect(svc.setFolders([other]).folders).toEqual([other]);
      fs.writeFileSync(path.join(other, "third.md"), "# three");
      await expect.poll(() => added.map((a) => a.clip.name), { timeout: 4000 }).toContain("third.md");
      expect(fs.readdirSync(watched).sort()).toEqual(["first.md", "second.md"]);
    } finally {
      svc.stop();
    }
  });
});

describe("T4 bridge: clips and collide channels", () => {
  it("lists clips, sets the active session and the folders through the IPC table", async () => {
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const calls: unknown[] = [];
    const state = { folders: ["/a"], custom: ["/a"], defaultFolder: "/d", defaultFound: false };
    registerBridge({
      ipcMain: { handle: (c, h) => void handlers.set(c, h) },
      isTrusted: (u) => u === "shatter://app/",
      settings: { get: () => ({ ...DEFAULT_SETTINGS }), save: (v) => v as never },
      runtime: { clips: { list: async (id: string) => (calls.push(["list", id]), []) } } as never,
      collide: { folders: () => state, setFolders: (l) => (calls.push(["set", l]), state), setActive: (id) => void calls.push(["active", id]) },
    });
    const call = (m: keyof typeof INVOKE_CHANNELS, ...args: unknown[]) => handlers.get(INVOKE_CHANNELS[m])!({ senderFrame: { url: "shatter://app/" } }, ...args);
    expect(await call("clips.list", "s1")).toEqual({ ok: true, value: [] });
    expect(await call("clips.setActive", "s1")).toEqual({ ok: true, value: undefined });
    expect(await call("clips.setActive", 5)).toEqual({ ok: true, value: undefined });
    expect(await call("collide.folders")).toEqual({ ok: true, value: state });
    expect(await call("collide.saveFolders", ["/b"])).toEqual({ ok: true, value: state });
    expect(await call("clips.list", 3)).toMatchObject({ ok: false });
    expect(calls).toEqual([["list", "s1"], ["active", "s1"], ["active", null], ["set", ["/b"]]]);
    expect(EVENT_CHANNELS.clips).toBe("shatter:clip-added");
  });
});
