// T1: the IPC table with a fake ipcMain.
import { describe, expect, it } from "vitest";
import { INVOKE_CHANNELS } from "./bridge";
import { registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "./ipc";
import { DEFAULT_SETTINGS, type SettingsStore } from "./settings";

function setup(store?: Partial<SettingsStore>) {
  const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
  const saved: unknown[] = [];
  const settings: SettingsStore = {
    get: () => ({ ...DEFAULT_SETTINGS }),
    save: (v) => {
      saved.push(v);
      return { ...DEFAULT_SETTINGS, port: 3700 };
    },
    ...store,
  };
  const channels = registerBridge({
    ipcMain: { handle: (channel, listener) => void handlers.set(channel, listener) },
    isTrusted: (url) => url.startsWith("frag://app/"),
    settings,
    snap: async () => ({ path: "p.png", dataUrl: "data:,", width: 1, height: 1, takenAt: "t", minimized: false }),
  });
  const call = (channel: string, url: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url } }, ...args);
  return { channels, handlers, call, saved };
}

describe("registerBridge", () => {
  it("registers every invoke channel of bridge.ts", () => {
    const { channels, handlers } = setup();
    expect(channels.sort()).toEqual(Object.values(INVOKE_CHANNELS).sort());
    expect([...handlers.keys()].sort()).toEqual(Object.values(INVOKE_CHANNELS).sort());
  });

  it("settings.get and settings.save answer the app's own page", async () => {
    const { call, saved } = setup();
    expect(await call("frag:settings-get", "frag://app/")).toEqual({ ok: true, value: DEFAULT_SETTINGS });
    expect(await call("frag:settings-save", "frag://app/index.html", { port: 3700 })).toEqual({ ok: true, value: { ...DEFAULT_SETTINGS, port: 3700 } });
    expect(saved).toEqual([{ port: 3700 }]);
  });

  it("snap.take answers with the snapshot", async () => {
    const { call } = setup();
    expect(await call("frag:snap-take", "frag://app/#overlay")).toMatchObject({ ok: true, value: { path: "p.png" } });
  });

  it("refuses any other sender, and turns a failure into its message", async () => {
    const { call } = setup({
      get: () => {
        throw new Error("cause and fix");
      },
    });
    expect(await call("frag:settings-get", "https://example.com/")).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await call("frag:settings-get", "frag://app/")).toEqual({ ok: false, error: "cause and fix" });
  });
});
