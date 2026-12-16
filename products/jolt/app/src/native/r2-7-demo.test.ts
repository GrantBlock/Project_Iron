// SPDX-License-Identifier: AGPL-3.0-only
// R2-7 (Hrongar, Coder's own): the main-process side of the "Netting offline" demo switch (test/R2-7-CONTRACT.md section 2).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEMO_CONTROL_ARG, INVOKE_CHANNELS } from "./bridge";
import { createDemoControl } from "./demo";
import { registerBridge, type BridgeDeps, type IpcEventLike } from "./ipc";

const APP = "jolt://app/";
function setup(over: Partial<BridgeDeps> = {}) {
  const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
  registerBridge({
    ipcMain: { handle: (c, l) => void handlers.set(c, l) },
    isTrusted: (url) => url.startsWith(APP),
    settings: { get: () => ({}) as never, save: () => ({}) as never },
    netting: { status: () => ({ state: "connected", coreReachable: true }) },
    shared: {} as never,
    explorer: {} as never,
    files: {} as never,
    conflict: { answer: async () => undefined },
    clipboard: {} as never,
    picker: { requests: () => [], answerPick: async () => undefined, answerSave: async () => undefined },
    ...over,
  });
  const call = (method: keyof typeof INVOKE_CHANNELS, event: IpcEventLike, ...args: unknown[]) => handlers.get(INVOKE_CHANNELS[method])!(event, ...args);
  return { call };
}
const main: IpcEventLike = { senderFrame: { url: APP }, sender: { id: 1 } };

describe("demo channels", () => {
  it("refuse without the fakes (no control)", async () => {
    const { call } = setup();
    expect(await call("demo.coreOnline", main)).toEqual({ ok: false, error: expect.stringContaining("demo") });
    expect(await call("demo.setCoreOnline", main, false)).toEqual({ ok: false, error: expect.stringContaining("demo") });
  });
  it("with the control: main window only, a boolean only", async () => {
    let on = true;
    const demo = { online: vi.fn(async () => on), setOnline: vi.fn(async (v: boolean) => ((on = v), on)) };
    const { call } = setup({ demo });
    expect(await call("demo.coreOnline", main)).toEqual({ ok: true, value: true });
    expect(await call("demo.setCoreOnline", main, false)).toEqual({ ok: true, value: false });
    expect(await call("demo.setCoreOnline", main, "no")).toEqual({ ok: false, error: expect.any(String) });
    // R2-3: no picker window exists any more; an old picker page's address is not Jolt's main page and is refused.
    expect(await call("demo.setCoreOnline", { senderFrame: { url: "https://elsewhere.example/?picker=r-1" }, sender: { id: 7 } }, true)).toEqual({ ok: false, error: expect.any(String) });
    expect(await call("demo.setCoreOnline", { senderFrame: { url: "https://elsewhere.example/" }, sender: { id: 1 } }, true)).toEqual({ ok: false, error: expect.any(String) });
    expect(demo.setOnline).toHaveBeenCalledTimes(1);
  });
});

describe("createDemoControl", () => {
  it("uses the fake Agent's route", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ online: false }), { status: 200 }));
    const c = createDemoControl({ fetch: f as unknown as typeof fetch, fakeAgentUrl: "http://127.0.0.1:5000" });
    expect(await c.setOnline(false)).toBe(false);
    expect(String((f.mock.calls[0] as unknown[])[0])).toBe("http://127.0.0.1:5000/v1/test/core-online");
  });
});

describe("preload and main.cjs", () => {
  const preload = readFileSync(new URL("../../electron/preload.cjs", import.meta.url), "utf8");
  const mainCjs = readFileSync(new URL("../../electron/main.cjs", import.meta.url), "utf8");
  it("the preload exposes demo only behind the argument", () => {
    expect(preload).toContain(`const DEMO_CONTROL_ARG = "${DEMO_CONTROL_ARG}";`);
    expect(preload).toMatch(/if \(demoControl\) \{\n {2}jolt\.demo = \{/);
  });
  it("main.cjs passes the argument to the main window only while the fakes run", () => {
    expect(mainCjs).toContain("webPreferences(fakes ? [native.DEMO_CONTROL_ARG] : [])");
    expect(mainCjs.match(/DEMO_CONTROL_ARG/g)).toHaveLength(2);
    // R2-3: no other window (the picker windows are gone), so no other webPreferences call.
    expect(mainCjs.match(/webPreferences\(/g)).toHaveLength(1);
  });
});
