// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { INVOKE_CHANNELS } from "./bridge";
import { createKeyfileLog } from "./keyfileLog";
import { PICKER_ONLY, UNTRUSTED_SENDER, registerBridge, type IpcEventLike } from "./ipc";

// T4 review r1, change 4 (Lydia): the two channels T4 added are a security boundary. `jolt:local-call` (This PC through the main
// process) and `jolt:keyfile-report` (the key-file log) refuse a frame that is not Jolt's own page, refuse a picker window, and the
// report refuses any entry that carries a name, a path or an extra key. Through registerBridge, as picker.test.ts does.

function setup() {
  const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
  const localCalls: unknown[][] = [];
  const keyfile = createKeyfileLog();
  registerBridge({
    ipcMain: { handle: (c, h) => void handlers.set(c, h) },
    isTrusted: (url) => url.startsWith("jolt://app/"),
    settings: { get: () => ({}), save: (v: unknown) => v } as never,
    netting: { status: () => ({ state: "connected", coreReachable: true }) },
    shared: {} as never,
    explorer: {} as never,
    files: {} as never,
    conflict: { answer: async () => undefined },
    clipboard: {} as never,
    picker: { isPickerSender: (id) => id === 7, call: async () => "ok" },
    hostApps: { registrations: async () => [], decide: async () => undefined },
    local: {
      info: async () => (localCalls.push(["info"]), { pc: "pc-1", root: "/r" }),
      list: async (...a: unknown[]) => (localCalls.push(["list", ...a]), []),
      read: async () => new Uint8Array(),
      write: async () => undefined,
      rename: async () => undefined,
      trash: async () => undefined,
    } as never,
    keyfile,
  });
  const call = (channel: keyof typeof INVOKE_CHANNELS, event: IpcEventLike, ...args: unknown[]) => handlers.get(INVOKE_CHANNELS[channel])!(event, ...args) as Promise<{ ok: boolean; error?: string; value?: unknown }>;
  return { call, localCalls, keyfile };
}

const fromMain: IpcEventLike = { senderFrame: { url: "jolt://app/" }, sender: { id: 1 } };
const fromPicker: IpcEventLike = { senderFrame: { url: "jolt://app/?picker=r-1" }, sender: { id: 7 } };
const fromWeb: IpcEventLike = { senderFrame: { url: "https://example.test/" }, sender: { id: 3 } };
const ENTRY = { at: "2026-12-12T10:00:00.000Z", pattern: ".env", action: "warned" };

describe("jolt:local-call and jolt:keyfile-report", () => {
  it("are registered", () => {
    expect(INVOKE_CHANNELS["local.call"]).toBe("jolt:local-call");
    expect(INVOKE_CHANNELS["keyfile.report"]).toBe("jolt:keyfile-report");
  });

  it("refuse a frame that is not Jolt's own page, and run nothing", async () => {
    const t = setup();
    expect(await t.call("local.call", fromWeb, "list", ["/"])).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await t.call("local.call", { sender: { id: 3 } }, "list", ["/"])).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await t.call("keyfile.report", fromWeb, ENTRY)).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(t.localCalls).toEqual([]);
    expect(t.keyfile.entries()).toEqual([]);
  });

  it("refuse a picker window (even one on a trusted page), and run nothing", async () => {
    const t = setup();
    expect(await t.call("local.call", fromPicker, "list", ["/"])).toEqual({ ok: false, error: PICKER_ONLY });
    expect(await t.call("keyfile.report", fromPicker, ENTRY)).toEqual({ ok: false, error: PICKER_ONLY });
    expect(t.localCalls).toEqual([]);
    expect(t.keyfile.entries()).toEqual([]);
  });

  it("answer Jolt's own main window", async () => {
    const t = setup();
    expect((await t.call("local.call", fromMain, "list", ["/Documents"])).ok).toBe(true);
    expect(t.localCalls).toEqual([["list", "/Documents"]]);
    expect(await t.call("keyfile.report", fromMain, ENTRY)).toEqual({ ok: true, value: true });
    expect(t.keyfile.entries()).toEqual([ENTRY]);
  });

  it("keyfile-report refuses an entry with a name, a path, a content field or any extra key, and a wrong type or value", async () => {
    const t = setup();
    const bad: unknown[] = [
      { ...ENTRY, name: ".env" },
      { ...ENTRY, path: "/home/sample/.env" },
      { ...ENTRY, content: "x" },
      { ...ENTRY, extra: 1 },
      { at: ENTRY.at, pattern: ENTRY.pattern },
      { ...ENTRY, pattern: "deploy.pem" }, // a name is not a pattern id
      { ...ENTRY, pattern: ".env.local" },
      { ...ENTRY, action: "copied" },
      { ...ENTRY, at: "not a date" },
      { ...ENTRY, at: 5 },
      [ENTRY],
      null,
      ".env",
    ];
    for (const entry of bad) {
      const r = await t.call("keyfile.report", fromMain, entry);
      expect(r.ok, JSON.stringify(entry)).toBe(false);
    }
    expect(t.keyfile.entries()).toEqual([]);
  });

  it("local-call refuses an unknown operation, a relative or Windows path, a path with .. and a protected folder", async () => {
    const t = setup();
    for (const [op, args] of [
      ["delete", ["/x"]],
      ["list", ["Documents"]],
      ["list", ["C:\\Users\\sample"]],
      ["read", ["/a/../b"]],
      ["list", ["/.ssh"]],
      ["write", ["/AppData/Roaming/Microsoft/Credentials/x", new Uint8Array(1)]],
      ["trash", ["/AppData/Local/Netting Agent"]],
    ] as [string, unknown[]][]) {
      const r = await t.call("local.call", fromMain, op, args);
      const inner = (r.value ?? {}) as { error?: unknown };
      expect(r.ok === false || inner.error !== undefined, `${op} ${JSON.stringify(args)}`).toBe(true);
    }
    expect(t.localCalls).toEqual([]);
  });
});
