// T1: electron/preload.cjs, run against a fake `electron` module. A sandboxed preload cannot import bridge.ts,
// so this test is what keeps the two in step.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BRIDGE_KEYS, EVENT_CHANNELS, INVOKE_CHANNELS, type IpcReply, type FragBridge } from "./bridge";

const source = readFileSync(resolve(process.cwd(), "electron/preload.cjs"), "utf8");

function loadPreload(answer: (channel: string, args: unknown[]) => IpcReply | undefined = () => ({ ok: true, value: undefined })) {
  const exposed: Record<string, unknown> = {};
  const invoked: [string, ...unknown[]][] = [];
  const required: string[] = [];
  const listeners = new Map<string, Set<(...a: unknown[]) => void>>();
  const electron = {
    contextBridge: { exposeInMainWorld: (key: string, api: unknown) => void (exposed[key] = api) },
    ipcRenderer: {
      invoke: async (channel: string, ...args: unknown[]) => {
        invoked.push([channel, ...args]);
        return answer(channel, args);
      },
      on: (channel: string, l: (...a: unknown[]) => void) => void (listeners.get(channel) ?? listeners.set(channel, new Set()).get(channel)!).add(l),
      removeListener: (channel: string, l: (...a: unknown[]) => void) => void listeners.get(channel)?.delete(l),
    },
  };
  const fakeRequire = (id: string) => {
    required.push(id);
    if (id !== "electron") throw new Error(`a sandboxed preload cannot require ${id}`);
    return electron;
  };
  new Function("require", source)(fakeRequire);
  const emit = (channel: string, ...a: unknown[]) => listeners.get(channel)?.forEach((l) => l({}, ...a));
  return { exposed, frag: exposed.frag as FragBridge, invoked, required, emit };
}

describe("electron/preload.cjs", () => {
  it("exposes window.frag with exactly the bridge's keys, and requires only electron", () => {
    const { exposed, frag, required } = loadPreload();
    expect(Object.keys(exposed)).toEqual(["frag"]);
    expect(Object.keys(frag).sort()).toEqual([...BRIDGE_KEYS]);
    expect([...BRIDGE_KEYS]).toEqual(["engine", "settings", "snap", "sync", "threads", "view"]); // T4, T6 (UPDATED: threads added), T7 (UPDATED by Hrongar, mechanical: sync and view, ISSUES)
    expect(Object.keys(frag.threads).sort()).toEqual(["list", "save"]); // T6
    expect(Object.keys(frag.settings).sort()).toEqual(["get", "paths", "save"]);
    expect(Object.keys(frag.engine).sort()).toEqual(["ask", "status"]); // T4
    expect(Object.keys(frag.snap).sort()).toEqual(["onTaken", "take"]);
    expect(required).toEqual(["electron"]);
  });

  it("each method calls its own channel with its arguments and resolves with the value", async () => {
    const { frag, invoked } = loadPreload((channel) => ({ ok: true, value: `value of ${channel}` }));
    expect(await frag.settings.get()).toBe(`value of ${INVOKE_CHANNELS["settings.get"]}`);
    const s = { mode: "host" as const, port: 3700, host: "", nettingHost: "", claudePath: "" };
    expect(await frag.settings.save(s)).toBe(`value of ${INVOKE_CHANNELS["settings.save"]}`);
    expect(invoked).toEqual([[INVOKE_CHANNELS["settings.get"]], [INVOKE_CHANNELS["settings.save"], s]]);
  });

  it("snap.take calls its channel; onTaken hears frag:snap-taken until it stops listening", async () => {
    const { frag, invoked, emit } = loadPreload((channel) => ({ ok: true, value: `value of ${channel}` }));
    expect(await frag.snap.take()).toBe(`value of ${INVOKE_CHANNELS["snap.take"]}`);
    expect(invoked).toEqual([[INVOKE_CHANNELS["snap.take"]]]);
    const heard: unknown[] = [];
    const stop = frag.snap.onTaken((s) => heard.push(s));
    emit(EVENT_CHANNELS["snap.taken"], { path: "a.png" });
    stop();
    emit(EVENT_CHANNELS["snap.taken"], { path: "b.png" });
    expect(heard).toEqual([{ path: "a.png" }]);
  });

  it("T4: window.frag.engine.status and .ask call frag:engine-status and frag:engine-ask with their argument", async () => {
    const { frag, invoked } = loadPreload((channel) => ({ ok: true, value: `value of ${channel}` }));
    expect(INVOKE_CHANNELS["engine.status"]).toBe("frag:engine-status");
    expect(INVOKE_CHANNELS["engine.ask"]).toBe("frag:engine-ask");
    expect(await frag.engine.status()).toBe("value of frag:engine-status");
    const req = { prompt: "What is open?", imagePath: "/ud/Local/captures/a.png" };
    expect(await frag.engine.ask(req)).toBe("value of frag:engine-ask");
    expect(invoked).toEqual([["frag:engine-status"], ["frag:engine-ask", req]]);
  });

  it("T4: an engine failure rejects with its message", async () => {
    const { frag } = loadPreload((channel) => (channel === "frag:engine-ask" ? { ok: false, error: "Claude is over the limit for now." } : { ok: true, value: undefined }));
    await expect(frag.engine.ask({ prompt: "q" })).rejects.toThrow("Claude is over the limit for now.");
  });

  it("a failure rejects with the main process's message, or a fix when there is no answer", async () => {
    await expect(loadPreload(() => ({ ok: false, error: "cause and fix" })).frag.settings.get()).rejects.toThrow("cause and fix");
    await expect(loadPreload(() => undefined).frag.settings.get()).rejects.toThrow(/Restart Frag/);
  });

  it("T6: window.frag.threads.save and .list call frag:threads-save (with the thread) and frag:threads-list", async () => {
    const { frag, invoked } = loadPreload((channel) => ({ ok: true, value: `value of ${channel}` }));
    expect(INVOKE_CHANNELS["threads.save"]).toBe("frag:threads-save");
    expect(INVOKE_CHANNELS["threads.list"]).toBe("frag:threads-list");
    const thread = { id: "session-1", title: "Session 1", scope: "local" as const, ownerPc: "", updatedAt: "", current: null, shots: [], messages: [] };
    expect(await frag.threads.save(thread)).toBe("value of frag:threads-save");
    expect(await frag.threads.list()).toBe("value of frag:threads-list");
    expect(invoked).toEqual([["frag:threads-save", thread], ["frag:threads-list"]]);
  });

  it("T6: a thread save that fails rejects with the main process's message", async () => {
    const { frag } = loadPreload((channel) => (channel === "frag:threads-save" ? { ok: false, error: "could not save thread.json" } : { ok: true, value: undefined }));
    await expect(frag.threads.save({ id: "a" } as never)).rejects.toThrow("could not save thread.json");
  });
});
