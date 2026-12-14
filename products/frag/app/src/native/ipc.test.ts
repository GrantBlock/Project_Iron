// T1: the IPC table with a fake ipcMain.
import { describe, expect, it } from "vitest";
import { INVOKE_CHANNELS } from "./bridge";
import { registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "./ipc";
// T4 (Lydia): registerBridge takes `engine` (the Engine of engine.ts).
import type { Engine as EngineLike } from "./engine";
import { DEFAULT_SETTINGS, type SettingsStore } from "./settings";

// T6 (Lydia): registerBridge takes `threads` (a ThreadStore of threads.ts: { save(value), list() }); channels frag:threads-save and
// frag:threads-list (INVOKE_CHANNELS "threads.save" / "threads.list"). UPDATED existing test: setup() now passes `threads`.
import type { ThreadStore } from "./threads";

function setup(store?: Partial<SettingsStore>, engineOver: Partial<EngineLike> = {}, threadsOver: Partial<ThreadStore> = {}) {
  const asked: unknown[] = [];
  const savedThreads: unknown[] = [];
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
    engine: {
      status: async () => ({ route: "claude" as const, detail: "Claude Code (claude)" }),
      ask: async (req: unknown) => {
        asked.push(req);
        return { answer: "a", seen: ["s"], assumed: [] };
      },
      ...engineOver,
    },
    threads: {
      save: (v: unknown) => {
        savedThreads.push(v);
        return { id: "session-1" } as never;
      },
      list: () => [{ id: "session-1" }] as never,
      ...threadsOver,
    },
    snap: async () => ({ path: "p.png", dataUrl: "data:,", width: 1, height: 1, takenAt: "t", minimized: false }),
  });
  const call = (channel: string, url: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url } }, ...args);
  return { channels, handlers, call, saved, asked, savedThreads };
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

  it("T4: the engine channels are frag:engine-status and frag:engine-ask", () => {
    expect([INVOKE_CHANNELS["engine.status"], INVOKE_CHANNELS["engine.ask"]]).toEqual(["frag:engine-status", "frag:engine-ask"]);
    expect(setup().channels).toEqual(expect.arrayContaining(["frag:engine-status", "frag:engine-ask"]));
  });

  it("T4: engine.status answers the engine's status; engine.ask passes the page's request through and answers its result", async () => {
    const { call, asked } = setup();
    expect(await call("frag:engine-status", "frag://app/")).toEqual({ ok: true, value: { route: "claude", detail: "Claude Code (claude)" } });
    const req = { prompt: "What is open?", imagePath: "/ud/Local/captures/a.png" };
    expect(await call("frag:engine-ask", "frag://app/index.html", req)).toEqual({ ok: true, value: { answer: "a", seen: ["s"], assumed: [] } });
    expect(asked).toEqual([req]);
  });

  it("T4: an engine failure reaches the page as its plain message; another sender is refused before the engine is touched", async () => {
    const { call, asked } = setup(undefined, {
      ask: async () => {
        throw new Error("Claude is over the limit for now.");
      },
    });
    expect(await call("frag:engine-ask", "frag://app/", { prompt: "q" })).toEqual({ ok: false, error: "Claude is over the limit for now." });
    expect(await call("frag:engine-ask", "https://example.com/", { prompt: "q" })).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await call("frag:engine-status", "https://example.com/")).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(asked).toEqual([]);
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

  it("T6: the thread channels are frag:threads-save and frag:threads-list and are registered", () => {
    expect([INVOKE_CHANNELS["threads.save"], INVOKE_CHANNELS["threads.list"]]).toEqual(["frag:threads-save", "frag:threads-list"]);
    expect(setup().channels).toEqual(expect.arrayContaining(["frag:threads-save", "frag:threads-list"]));
  });

  it("T6: threads.save passes the page's value to the store and answers its result; threads.list answers the list", async () => {
    const { call, savedThreads } = setup();
    const thread = { id: "session-1", title: "Session 1", messages: [] };
    expect(await call("frag:threads-save", "frag://app/index.html", thread)).toEqual({ ok: true, value: { id: "session-1" } });
    expect(savedThreads).toEqual([thread]);
    expect(await call("frag:threads-list", "frag://app/")).toEqual({ ok: true, value: [{ id: "session-1" }] });
  });

  it("T6: a store failure reaches the page as its message; another sender is refused before the store is touched", async () => {
    const { call } = setup(undefined, {}, {
      save: () => {
        throw new Error("Frag could not save thread.json (EACCES). Check the folder and save again.");
      },
    });
    expect(await call("frag:threads-save", "frag://app/", { id: "a" })).toEqual({ ok: false, error: "Frag could not save thread.json (EACCES). Check the folder and save again." });
    const other = setup();
    expect(await other.call("frag:threads-save", "https://example.com/", { id: "a" })).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await other.call("frag:threads-list", "https://example.com/")).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(other.savedThreads).toEqual([]);
  });
});
