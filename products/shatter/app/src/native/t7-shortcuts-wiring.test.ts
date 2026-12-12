// @vitest-environment node
// T7 (Hrongar): the wiring around the acceptance contracts: the hub pushes session-changed when shortcuts are saved,
// the IPC table opens a shortcut by id from the saved list (never a target sent by the page), and the browser
// sessions backend keeps shortcuts inside the session.
import { mkdtempSync, rmSync } from "node:fs";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INVOKE_CHANNELS } from "./bridge";
import { createHub } from "./host/hub";
import { createStorage } from "./host/storage";
import { registerBridge, type IpcEventLike } from "./ipc";
import type { Runtime } from "./runtime";
import { DEFAULT_SETTINGS } from "./settings";
import type { Shortcut } from "./shortcut";
import { isWebUrl } from "./shortcuts/paths";
import { memoryBackend } from "../shell/sessions";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
const web: Shortcut = { id: "w1", label: "HMI", type: "web", target: "http://pc-2:8080/", opensIn: "viewing-area" };
const folder: Shortcut = { id: "f1", label: "Docs", type: "folder", target: "/home/grant/docs", opensIn: "external" };

describe("hub", () => {
  it("saving shortcuts pushes session-changed with the new lastActivity", () => {
    const root = mkdtempSync(path.join(tmpdir(), "shatter-t7w-"));
    dirs.push(root);
    let t = Date.UTC(2026, 11, 12);
    const hub = createHub(createStorage({ fs, path, root, now: () => (t += 1000) }));
    const s = hub.create({ name: "A" });
    const events: unknown[] = [];
    hub.subscribe((e) => events.push(e));
    expect(hub.saveShortcuts(s.id, [web])).toEqual([web]);
    expect(events).toEqual([{ type: "session-changed", session: hub.get(s.id) }]);
    expect(hub.getShortcuts(s.id)).toEqual([web]);
    expect(hub.saveShortcuts("nope", [])).toBeNull();
  });
});

describe("IPC shortcuts", () => {
  function setup(list: Shortcut[]) {
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const openShortcut = vi.fn(async (sc: Shortcut) => (sc.type === "folder" ? ({ ok: true, opensIn: "external", path: sc.target } as const) : ({ ok: false, error: "nope" } as const)));
    const openWebWindow = vi.fn();
    const runtime = { shortcuts: { list: async () => list, save: async (_id: string, l: unknown) => l as Shortcut[] } } as unknown as Runtime;
    registerBridge({
      ipcMain: { handle: (c, l) => void handlers.set(c, l) },
      isTrusted: () => true,
      settings: { get: () => DEFAULT_SETTINGS, save: () => DEFAULT_SETTINGS },
      runtime,
      openShortcut,
      openWebWindow,
      trust: { read: () => ({ f1: { type: "folder", target: "/home/grant/docs" } }), write: () => undefined },
    });
    const call = (m: keyof typeof INVOKE_CHANNELS, ...args: unknown[]) => handlers.get(INVOKE_CHANNELS[m])!({ senderFrame: { url: "shatter://app/" } }, ...args);
    return { call, openShortcut, openWebWindow };
  }

  it("opens the saved shortcut by id and passes a refusal on as the error", async () => {
    const { call, openShortcut } = setup([web, folder]);
    expect(await call("shortcuts.open", "s1", "f1")).toEqual({ ok: true, value: { ok: true, opensIn: "external", path: "/home/grant/docs" } });
    expect(openShortcut).toHaveBeenCalledWith(folder);
    expect(await call("shortcuts.open", "s1", "w1")).toEqual({ ok: false, error: "nope" });
    expect(await call("shortcuts.open", "s1", "gone")).toMatchObject({ ok: false });
  });

  it("only a saved web shortcut opens in a window of its own", async () => {
    const { call, openWebWindow } = setup([web, folder]);
    expect(await call("shortcuts.openWindow", "s1", "w1")).toEqual({ ok: true, value: undefined });
    expect(openWebWindow).toHaveBeenCalledWith("http://pc-2:8080/");
    expect(await call("shortcuts.openWindow", "s1", "f1")).toMatchObject({ ok: false });
    expect(openWebWindow).toHaveBeenCalledTimes(1);
  });

  it("isWebUrl accepts http(s) only (the will-attach-webview check)", () => {
    expect(isWebUrl("http://pc-2/")).toBe(true);
    expect(isWebUrl("https://x.test/a")).toBe(true);
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "shatter://app/", "http://u:p@x/", "", null]) expect(isWebUrl(bad)).toBe(false);
  });
});

describe("browser sessions backend", () => {
  it("keeps shortcuts inside the session, refuses bad lists and moves lastActivity", async () => {
    let t = Date.UTC(2026, 11, 12);
    const b = memoryBackend("sample", () => [], () => undefined, () => (t += 1000));
    const s = await b.create({ name: "A" });
    expect(await b.shortcuts(s.id)).toEqual([]);
    const r = await b.saveShortcuts(s.id, [web, folder]);
    expect(r.list).toEqual([web, folder]);
    expect(Date.parse(r.session!.lastActivity)).toBeGreaterThan(Date.parse(s.lastActivity));
    expect(await b.shortcuts(s.id)).toEqual([web, folder]);
    await expect(b.saveShortcuts(s.id, [web, { ...folder, id: "w1" }])).rejects.toThrow(/id/);
    await expect(b.saveShortcuts(s.id, [{ ...web, type: "ftp" } as never])).rejects.toThrow();
  });
});
