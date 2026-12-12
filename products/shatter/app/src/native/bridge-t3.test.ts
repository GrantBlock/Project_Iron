// T3 (Hrongar): the window.shatter.vpn channels, through the real preload and the IPC table with fakes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EVENT_CHANNELS, INVOKE_CHANNELS, type ShatterBridge, type VpnSnapshot } from "./bridge";
import { NOT_READY, registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "./ipc";
import { DEFAULT_SETTINGS } from "./settings";

const source = readFileSync(resolve(process.cwd(), "electron/preload.cjs"), "utf8");
const SNAP: VpnSnapshot = { state: "connected", self: null, nodes: [] };

describe("T3 bridge", () => {
  it("the preload calls the vpn channels and passes vpn events on without the IPC event", async () => {
    const invoked: unknown[][] = [];
    const listeners = new Map<string, (event: unknown, ...args: unknown[]) => void>();
    let exposed: ShatterBridge | null = null;
    const electron = {
      contextBridge: { exposeInMainWorld: (_k: string, api: unknown) => void (exposed = api as ShatterBridge) },
      ipcRenderer: {
        invoke: async (channel: string, ...args: unknown[]) => (invoked.push([channel, ...args]), { ok: true, value: channel }),
        on: (c: string, l: (event: unknown, ...args: unknown[]) => void) => void listeners.set(c, l),
        removeListener: (c: string) => void listeners.delete(c),
      },
    };
    new Function("require", source)(() => electron);
    const sh = exposed!;
    await sh.vpn.status();
    await sh.vpn.connect();
    await sh.vpn.disconnect();
    expect(invoked).toEqual([[INVOKE_CHANNELS["vpn.status"]], [INVOKE_CHANNELS["vpn.connect"]], [INVOKE_CHANNELS["vpn.disconnect"]]]);
    const got: unknown[] = [];
    const stop = sh.vpn.onChange((s) => got.push(s));
    listeners.get(EVENT_CHANNELS.vpn)!({ sender: "secret" }, SNAP);
    expect(got).toEqual([SNAP]);
    stop();
    expect(listeners.size).toBe(0);
  });

  it("the IPC table runs the VPN service, refuses other pages, and says not ready without it", async () => {
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const calls: string[] = [];
    const vpn = {
      current: () => SNAP,
      connect: async () => (calls.push("up"), SNAP),
      disconnect: async () => (calls.push("down"), { ...SNAP, state: "off" as const }),
    };
    registerBridge({ ipcMain: { handle: (c, l) => void handlers.set(c, l) }, isTrusted: (u) => u === "shatter://app/", settings: { get: () => ({ ...DEFAULT_SETTINGS }), save: (v) => v as never }, vpn });
    const call = (m: keyof typeof INVOKE_CHANNELS, url = "shatter://app/") => handlers.get(INVOKE_CHANNELS[m])!({ senderFrame: { url } });
    expect(await call("vpn.status")).toEqual({ ok: true, value: SNAP });
    expect(await call("vpn.connect")).toEqual({ ok: true, value: SNAP });
    expect(await call("vpn.disconnect")).toMatchObject({ ok: true, value: { state: "off" } });
    expect(await call("vpn.connect", "https://evil.example/")).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(calls).toEqual(["up", "down"]);

    const bare = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    registerBridge({ ipcMain: { handle: (c, l) => void bare.set(c, l) }, isTrusted: () => true, settings: { get: () => ({ ...DEFAULT_SETTINGS }), save: (v) => v as never } });
    expect(await bare.get(INVOKE_CHANNELS["vpn.status"])!({ senderFrame: { url: "shatter://app/" } })).toEqual({ ok: false, error: NOT_READY });
  });
});
