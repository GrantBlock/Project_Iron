// T1: electron/preload.cjs, run against a fake `electron` module. A sandboxed preload cannot import bridge.ts,
// so this test is what keeps the two in step.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BRIDGE_KEYS, INVOKE_CHANNELS, type IpcReply, type ShatterBridge } from "./bridge";

const source = readFileSync(resolve(process.cwd(), "electron/preload.cjs"), "utf8");

function loadPreload(answer: (channel: string, args: unknown[]) => IpcReply | undefined = () => ({ ok: true, value: undefined })) {
  const exposed: Record<string, unknown> = {};
  const invoked: [string, ...unknown[]][] = [];
  const required: string[] = [];
  const electron = {
    contextBridge: { exposeInMainWorld: (key: string, api: unknown) => void (exposed[key] = api) },
    ipcRenderer: {
      invoke: async (channel: string, ...args: unknown[]) => {
        invoked.push([channel, ...args]);
        return answer(channel, args);
      },
    },
  };
  const fakeRequire = (id: string) => {
    required.push(id);
    if (id !== "electron") throw new Error(`a sandboxed preload cannot require ${id}`);
    return electron;
  };
  new Function("require", source)(fakeRequire);
  return { exposed, shatter: exposed.shatter as ShatterBridge, invoked, required };
}

describe("electron/preload.cjs", () => {
  it("exposes window.shatter with exactly the bridge's keys, and requires only electron", () => {
    const { exposed, shatter, required } = loadPreload();
    expect(Object.keys(exposed)).toEqual(["shatter"]);
    expect(Object.keys(shatter).sort()).toEqual([...BRIDGE_KEYS]);
    expect(Object.keys(shatter.settings).sort()).toEqual(["get", "save"]);
    expect(required).toEqual(["electron"]);
  });

  it("each method calls its own channel with its arguments and resolves with the value", async () => {
    const { shatter, invoked } = loadPreload((channel) => ({ ok: true, value: `value of ${channel}` }));
    expect(await shatter.settings.get()).toBe(`value of ${INVOKE_CHANNELS["settings.get"]}`);
    const s = { mode: "host" as const, port: 3600, host: "", saveLocation: "" };
    expect(await shatter.settings.save(s)).toBe(`value of ${INVOKE_CHANNELS["settings.save"]}`);
    expect(invoked).toEqual([[INVOKE_CHANNELS["settings.get"]], [INVOKE_CHANNELS["settings.save"], s]]);
  });

  it("a failure rejects with the main process's message, or a fix when there is no answer", async () => {
    await expect(loadPreload(() => ({ ok: false, error: "cause and fix" })).shatter.settings.get()).rejects.toThrow("cause and fix");
    await expect(loadPreload(() => undefined).shatter.settings.get()).rejects.toThrow(/Restart Shatter/);
  });
});
