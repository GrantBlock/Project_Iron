// T2 (Hrongar): the new window.shatter channels, through the real preload and the IPC table with fakes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EVENT_CHANNELS, INVOKE_CHANNELS, type ShatterBridge } from "./bridge";
import { NOT_READY, registerBridge, type IpcEventLike } from "./ipc";
import type { Runtime } from "./runtime";
import { DEFAULT_SETTINGS } from "./settings";

const source = readFileSync(resolve(process.cwd(), "electron/preload.cjs"), "utf8");

describe("T2 bridge", () => {
  it("the preload calls each new channel and passes session events on without the IPC event", async () => {
    const invoked: unknown[][] = [];
    const listeners = new Map<string, (event: unknown, ...args: unknown[]) => void>();
    const electron = {
      contextBridge: { exposeInMainWorld: (_k: string, api: unknown) => void (exposed = api as ShatterBridge) },
      ipcRenderer: {
        invoke: async (channel: string, ...args: unknown[]) => (invoked.push([channel, ...args]), { ok: true, value: channel }),
        on: (c: string, l: (event: unknown, ...args: unknown[]) => void) => void listeners.set(c, l),
        removeListener: (c: string) => void listeners.delete(c),
      },
    };
    let exposed: ShatterBridge | null = null;
    new Function("require", source)(() => electron);
    const sh = exposed!;
    await sh.sessions.list();
    await sh.sessions.create({ name: "x" });
    await sh.sessions.update("id", { pinned: true });
    await sh.sessions.remove("id");
    await sh.sessions.exportZip("id");
    await sh.host.status();
    await sh.host.setPassword("pw");
    await sh.dialog.chooseFolder("/x");
    expect(invoked).toEqual([
      [INVOKE_CHANNELS["sessions.list"]],
      [INVOKE_CHANNELS["sessions.create"], { name: "x" }],
      [INVOKE_CHANNELS["sessions.update"], "id", { pinned: true }],
      [INVOKE_CHANNELS["sessions.remove"], "id"],
      [INVOKE_CHANNELS["sessions.exportZip"], "id"],
      [INVOKE_CHANNELS["host.status"]],
      [INVOKE_CHANNELS["host.setPassword"], "pw"],
      [INVOKE_CHANNELS["dialog.chooseFolder"], "/x"],
    ]);
    const got: unknown[] = [];
    const stop = sh.sessions.onEvent((e) => got.push(e));
    listeners.get(EVENT_CHANNELS.sessions)!({ sender: "secret" }, { type: "session-removed", id: "a" });
    expect(got).toEqual([{ type: "session-removed", id: "a" }]);
    stop();
    expect(listeners.size).toBe(0);
  });

  it("the IPC table goes to the runtime, re-applies after a settings save, and checks ids", async () => {
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const calls: string[] = [];
    const runtime = {
      sessions: {
        list: async () => [{ id: "a", slug: "a-slug" }],
        create: async (i: unknown) => i,
        update: async (id: string) => id,
        remove: async () => undefined,
        exportZip: async () => new Uint8Array([1]),
      },
      status: () => ({ server: "off" }),
      apply: async () => void calls.push("apply"),
      setPassword: async (pw: string) => (calls.push(`pw:${pw}`), { server: "listening" }),
      close: async () => undefined,
    } as unknown as Runtime;
    const saved: [string, Uint8Array][] = [];
    registerBridge({
      ipcMain: { handle: (c, l) => void handlers.set(c, l) },
      isTrusted: () => true,
      settings: { get: () => ({ ...DEFAULT_SETTINGS }), save: (v) => v as never },
      runtime,
      saveFile: async (name, data) => (saved.push([name, data]), `/dl/${name}`),
    });
    const call = (m: keyof typeof INVOKE_CHANNELS, ...args: unknown[]) => handlers.get(INVOKE_CHANNELS[m])!({ senderFrame: { url: "shatter://app/" } }, ...args);
    expect(await call("settings.save", { ...DEFAULT_SETTINGS })).toEqual({ ok: true, value: DEFAULT_SETTINGS });
    expect(calls).toEqual(["apply"]);
    expect(await call("sessions.update", 5, {})).toMatchObject({ ok: false });
    expect(await call("sessions.exportZip", "a")).toEqual({ ok: true, value: "/dl/a-slug.zip" });
    expect(await call("host.setPassword", "pw")).toEqual({ ok: true, value: { server: "listening" } });
    expect(await call("dialog.chooseFolder")).toEqual({ ok: false, error: NOT_READY });
  });
});
