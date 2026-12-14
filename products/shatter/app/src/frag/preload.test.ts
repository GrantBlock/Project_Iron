// T8b (Lydia, written before the code): electron/frag-preload.cjs, run against a fake `electron` module (the way src/native/preload.test.ts
// tests electron/preload.cjs, and Collide's src/frag/preload.test.ts). Shatter's own preload.cjs and its test stay untouched: that test
// asserts exactly the BRIDGE_KEYS, so the Frag bridge is a SECOND preload, registered in electron/frag-main.cjs with
// `session.defaultSession.setPreloads([...existing, path.join(__dirname, "frag-preload.cjs")])` before the window opens.
//
// Contract (Hrongar): a sandboxed CommonJS preload that requires only "electron" and exposes `window.fragHost` and nothing else:
//   capture(rect) -> invoke "frag:capture"   ask(req) -> invoke "frag:ask"   status() -> invoke "frag:status"
//   pin(req)      -> invoke "frag:pin"       (req = { sessionId, text }: Pin to Clipboard, T8b)
// Each resolves with reply.value when reply.ok === true; else rejects with Error(reply.error) (a string), or with the message
// "Frag's desktop shell did not answer. Restart Shatter." when there is no usable reply. The channel names are repeated in the preload
// (a sandboxed preload cannot import them); this test keeps them equal to FRAG_CHANNELS (src/frag/main.ts).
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
  it("exposes window.fragHost with capture, ask, status and pin, and nothing else", () => {
    const { exposed, fragHost, required } = loadPreload();
    expect(Object.keys(exposed)).toEqual(["fragHost"]);
    expect(Object.keys(fragHost).sort()).toEqual(["ask", "capture", "pin", "status"]);
    expect(required).toEqual(["electron"]);
  });

  it("each method calls its own channel with its arguments and resolves with the value", async () => {
    const { fragHost, invoked } = loadPreload((channel) => ({ ok: true, value: `value of ${channel}` }));
    const rect = { x: 1, y: 2, width: 3, height: 4 };
    const pin = { sessionId: "s1", text: "An answer." };
    expect(await fragHost.capture(rect)).toBe(`value of ${FRAG_CHANNELS.capture}`);
    expect(await fragHost.ask({ prompt: "Q" })).toBe(`value of ${FRAG_CHANNELS.ask}`);
    expect(await fragHost.status()).toBe(`value of ${FRAG_CHANNELS.status}`);
    expect(await fragHost.pin(pin)).toBe(`value of ${FRAG_CHANNELS.pin}`);
    expect(invoked).toEqual([[FRAG_CHANNELS.capture, rect], [FRAG_CHANNELS.ask, { prompt: "Q" }], [FRAG_CHANNELS.status], [FRAG_CHANNELS.pin, pin]]);
  });

  it("a failure reply rejects with the main process's message; no reply rejects with a plain one", async () => {
    const failing = loadPreload(() => ({ ok: false, error: "Frag could not capture Shatter's viewing area." }));
    await expect(failing.fragHost.capture({})).rejects.toThrow("Frag could not capture Shatter's viewing area.");
    for (const reply of [undefined, null, "x", { ok: false }]) {
      const silent = loadPreload(() => reply);
      await expect(silent.fragHost.status()).rejects.toThrow("Frag's desktop shell did not answer. Restart Shatter.");
      await expect(silent.fragHost.pin({ sessionId: "s", text: "t" })).rejects.toThrow("Frag's desktop shell did not answer. Restart Shatter.");
    }
  });
});
