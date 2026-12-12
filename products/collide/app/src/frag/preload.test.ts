// T8a (Lydia, written before the code): electron/frag-preload.cjs, run against a fake `electron` module (the way
// src/native/preload.test.ts tests electron/preload.cjs). Collide's own preload.cjs and its tests stay untouched: its test asserts
// that exactly `collide` is exposed, so the Frag bridge is a SECOND preload, registered for Collide's pages in electron/main.cjs
// with `session.defaultSession.setPreloads([path.join(__dirname, "frag-preload.cjs")])` (A) before the window opens.
//
// Contract (Hrongar): a sandboxed CommonJS preload that requires only "electron" and exposes `window.fragHost` and nothing else:
//   capture(rect) -> invoke "frag:capture"   ask(req) -> invoke "frag:ask"   status() -> invoke "frag:status"
// Each resolves with reply.value when reply.ok === true; else rejects with Error(reply.error) (a string), or with the message
// "Frag's desktop shell did not answer. Restart Collide." when there is no usable reply. The channel names are repeated in the
// preload (a sandboxed preload cannot import them); this test keeps them equal to FRAG_CHANNELS.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FRAG_CHANNELS } from "./main";

const source = readFileSync(resolve(process.cwd(), "electron/frag-preload.cjs"), "utf8");

function loadPreload(answer: (channel: string, args: unknown[]) => unknown = () => ({ ok: true, value: "v" })) {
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
  new Function("require", source)((id: string) => {
    required.push(id);
    if (id !== "electron") throw new Error(`a sandboxed preload cannot require ${id}`);
    return electron;
  });
  return { exposed, fragHost: exposed.fragHost as Record<string, (...a: unknown[]) => Promise<unknown>>, invoked, required };
}

describe("electron/frag-preload.cjs", () => {
  it("exposes window.fragHost with capture, ask and status, and nothing else", () => {
    const { exposed, fragHost, required } = loadPreload();
    expect(Object.keys(exposed)).toEqual(["fragHost"]);
    expect(Object.keys(fragHost).sort()).toEqual(["ask", "capture", "status"]);
    expect(required).toEqual(["electron"]);
  });

  it("each method calls its own channel with its arguments and resolves with the value", async () => {
    const { fragHost, invoked } = loadPreload((channel) => ({ ok: true, value: `value of ${channel}` }));
    const rect = { x: 1, y: 2, width: 3, height: 4 };
    expect(await fragHost.capture(rect)).toBe(`value of ${FRAG_CHANNELS.capture}`);
    expect(await fragHost.ask({ prompt: "Q" })).toBe(`value of ${FRAG_CHANNELS.ask}`);
    expect(await fragHost.status()).toBe(`value of ${FRAG_CHANNELS.status}`);
    expect(invoked).toEqual([[FRAG_CHANNELS.capture, rect], [FRAG_CHANNELS.ask, { prompt: "Q" }], [FRAG_CHANNELS.status]]);
  });

  it("a failure reply rejects with the main process's message; no reply rejects with a plain one", async () => {
    const failing = loadPreload(() => ({ ok: false, error: "Frag could not capture Collide's viewing area." }));
    await expect(failing.fragHost.capture({})).rejects.toThrow("Frag could not capture Collide's viewing area.");
    for (const reply of [undefined, null, "x", { ok: false }]) {
      const silent = loadPreload(() => reply);
      await expect(silent.fragHost.status()).rejects.toThrow("Frag's desktop shell did not answer. Restart Collide.");
    }
  });
});
