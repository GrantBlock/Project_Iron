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
    expect(Object.keys(frag.settings).sort()).toEqual(["get", "save"]);
    expect(Object.keys(frag.snap).sort()).toEqual(["onTaken", "take"]);
    expect(required).toEqual(["electron"]);
  });

  it("each method calls its own channel with its arguments and resolves with the value", async () => {
    const { frag, invoked } = loadPreload((channel) => ({ ok: true, value: `value of ${channel}` }));
    expect(await frag.settings.get()).toBe(`value of ${INVOKE_CHANNELS["settings.get"]}`);
    const s = { mode: "host" as const, port: 3700, host: "" };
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

  it("a failure rejects with the main process's message, or a fix when there is no answer", async () => {
    await expect(loadPreload(() => ({ ok: false, error: "cause and fix" })).frag.settings.get()).rejects.toThrow("cause and fix");
    await expect(loadPreload(() => undefined).frag.settings.get()).rejects.toThrow(/Restart Frag/);
  });
});
