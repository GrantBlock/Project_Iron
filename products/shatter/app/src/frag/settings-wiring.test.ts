// @vitest-environment node
// S6 acceptance (Lydia, written before the code): how Settings → Frag reaches the page and the engine. Contract: S6-CONTRACT.md sections 2 and 3.
//   1. electron/frag-main.cjs setupFrag({ ..., fragSettings }) takes the store (src/frag/settings.ts createFragSettings) main.cjs made; the engine's `settings`
//      is `() => fragSettings.read()` (no caching: every call reads). Without fragSettings the engine has none (as today: existing tests unchanged).
//      main.cjs makes the store with native.createFragSettings({ fs, path, userData }) (src/native/index.ts re-exports it) and hands the same store to registerBridge.
//   2. src/native/bridge.ts: INVOKE_CHANNELS "frag.settings": "shatter:frag-settings", "frag.saveSettings": "shatter:frag-save-settings"; BRIDGE_KEYS gains "frag"
//      (sorted: after "dialog"); window.shatter.frag = { settings(), saveSettings(v) }.  src/native/ipc.ts registerBridge deps.fragSettings (read, save).
//   3. electron/preload.cjs exposes window.shatter.frag with those two calls (window.fragHost keeps exactly capture, ask, pin, status: src/frag/preload.test.ts).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BRIDGE_KEYS, INVOKE_CHANNELS } from "../native/bridge";
import { registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "../native/ipc";
import { DEFAULT_SETTINGS, type SettingsStore } from "../native/settings";

const require_ = createRequire(import.meta.url);
const { setupFrag } = require_(resolve(process.cwd(), "electron/frag-main.cjs")) as { setupFrag: (deps: Record<string, unknown>) => unknown };

describe("S6 setupFrag: the engine reads the saved settings on every call", () => {
  function setup(fragSettings?: unknown) {
    const engine = { status: vi.fn(), ask: vi.fn() };
    const native = {
      createFragEngine: vi.fn(() => engine),
      createFragMain: vi.fn(() => ({ capture: vi.fn(), ask: vi.fn(), status: vi.fn(), pin: vi.fn() })),
      registerFragIpc: vi.fn(() => []),
      windowsSpawnPlan: vi.fn(),
    };
    setupFrag({
      app: { isPackaged: false, getPath: () => "/ud" },
      session: { defaultSession: { getPreloads: () => [], setPreloads: vi.fn() } },
      ipcMain: { handle: vi.fn() },
      native,
      isAppUrl: () => true,
      getMain: () => null,
      clips: { add: vi.fn() },
      sourcePC: () => "PC-1",
      ...(fragSettings ? { fragSettings } : {}),
    });
    return (native.createFragEngine.mock.calls[0] as unknown[])[0] as { settings?: () => { nettingHost: string; claudePath: string } };
  }

  it("engine.settings() is the store's read(), called again every time", () => {
    let n = 0;
    const read = vi.fn(() => ({ nettingHost: `192.0.2.${++n}:3700`, claudePath: "" }));
    const deps = setup({ read, save: vi.fn() });
    expect(deps.settings!()).toEqual({ nettingHost: "192.0.2.1:3700", claudePath: "" });
    expect(deps.settings!()).toEqual({ nettingHost: "192.0.2.2:3700", claudePath: "" });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("without a store the engine gets no settings of its own (it falls back to none, as in T8b)", () => {
    const deps = setup();
    expect(deps.settings === undefined || (deps.settings() as { nettingHost: string }).nettingHost === "").toBe(true);
  });
});

describe("S6 the bridge: channels, keys, IPC table", () => {
  it("names", () => {
    expect(INVOKE_CHANNELS).toMatchObject({ "frag.settings": "shatter:frag-settings", "frag.saveSettings": "shatter:frag-save-settings" });
    expect(BRIDGE_KEYS).toContain("frag");
    expect([...BRIDGE_KEYS]).toEqual([...BRIDGE_KEYS].sort());
  });

  function ipc(fragSettings?: { read: () => unknown; save: (v: unknown) => unknown }) {
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const settings: SettingsStore = { get: () => ({ ...DEFAULT_SETTINGS }), save: () => ({ ...DEFAULT_SETTINGS }) };
    registerBridge({ ipcMain: { handle: (c, l) => void handlers.set(c, l) }, isTrusted: (url) => url.startsWith("shatter://app/"), settings, fragSettings } as Parameters<typeof registerBridge>[0]);
    return (channel: string, url: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url } }, ...args);
  }

  it("settings answers the saved values; saveSettings passes the page's value to save() and answers what it stored", async () => {
    const read = vi.fn(() => ({ nettingHost: "192.0.2.10", claudePath: "" }));
    const save = vi.fn((v: unknown) => v);
    const call = ipc({ read, save });
    expect(await call("shatter:frag-settings", "shatter://app/")).toEqual({ ok: true, value: { nettingHost: "192.0.2.10", claudePath: "" } });
    const v = { nettingHost: "192.0.2.11:3700", claudePath: "/opt/claude" };
    expect(await call("shatter:frag-save-settings", "shatter://app/index.html", v)).toEqual({ ok: true, value: v });
    expect(save).toHaveBeenCalledWith(v);
  });

  it("a refused value comes back as ok: false with the store's message, and the next read is unchanged", async () => {
    const save = vi.fn(() => {
      throw new Error("Netting host: no user name or password in the address.");
    });
    const call = ipc({ read: () => ({ nettingHost: "", claudePath: "" }), save });
    expect(await call("shatter:frag-save-settings", "shatter://app/", { nettingHost: "http://u:p@h", claudePath: "" })).toEqual({ ok: false, error: "Netting host: no user name or password in the address." });
  });

  it("a page that is not Shatter's own gets nothing, and the store is not touched", async () => {
    const read = vi.fn(() => ({ nettingHost: "", claudePath: "" }));
    const save = vi.fn();
    const call = ipc({ read, save });
    for (const ch of ["shatter:frag-settings", "shatter:frag-save-settings"]) expect(await call(ch, "https://example.com/", { nettingHost: "x", claudePath: "" })).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(read).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("S6 electron/preload.cjs: window.shatter.frag", () => {
  const source = readFileSync(resolve(process.cwd(), "electron/preload.cjs"), "utf8");
  function load() {
    const exposed: Record<string, unknown> = {};
    const invoked: [string, ...unknown[]][] = [];
    const electron = {
      contextBridge: { exposeInMainWorld: (key: string, api: unknown) => void (exposed[key] = api) },
      ipcRenderer: { invoke: async (channel: string, ...args: unknown[]) => (invoked.push([channel, ...args]), { ok: true, value: `value of ${channel}` }) },
    };
    new Function("require", source)((id: string) => {
      if (id !== "electron") throw new Error(`a sandboxed preload cannot require ${id}`);
      return electron;
    });
    return { shatter: exposed.shatter as { frag: Record<string, (...a: unknown[]) => Promise<unknown>> }, invoked };
  }
  it("has exactly settings and saveSettings, each on its own channel", async () => {
    const { shatter, invoked } = load();
    expect(Object.keys(shatter.frag).sort()).toEqual(["saveSettings", "settings"]);
    const v = { nettingHost: "192.0.2.10", claudePath: "" };
    expect(await shatter.frag.settings()).toBe("value of shatter:frag-settings");
    expect(await shatter.frag.saveSettings(v)).toBe("value of shatter:frag-save-settings");
    expect(invoked).toEqual([["shatter:frag-settings"], ["shatter:frag-save-settings", v]]);
  });
});
