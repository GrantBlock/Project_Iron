// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, it } from "vitest";
import { desktop } from "../src/platform/desktop";
import { web } from "../src/platform/web";

// T10 acceptance (Lydia, before the code): AI is reached only through `platform.ai` (SPEC "Tech stack"), so Netting core and the direct Claude connection can
// change behind it with no change in the app. Replies are checked on the way in. Contract: test/T10-CONTRACT.md "Platform and bridge".
type Bridge = Record<string, unknown>;
const set = (b: Bridge | undefined) => Object.defineProperty(window, "distill", { value: b, configurable: true, writable: true });
afterEach(() => set(undefined));

const REQ = { action: "summarize", noteId: "lib-local:a.md", input: "body text" } as const;
function bridge(ai: Record<string, unknown> | undefined, extra: Bridge = {}) {
  const calls: { api: string; args: unknown[] }[] = [];
  const rec = (api: string, answer: unknown) => async (...args: unknown[]) => (calls.push({ api, args }), typeof answer === "function" ? (answer as (...a: unknown[]) => unknown)(...args) : answer);
  const wrapped = ai && Object.fromEntries(Object.entries(ai).map(([k, v]) => [k, rec(k, v)]));
  set({ ...(wrapped ? { ai: wrapped } : {}), ...extra });
  return calls;
}

describe("platform.ai exists on both platforms", () => {
  it("desktop and web have status and run", () => {
    for (const p of [desktop, web]) {
      expect(typeof p.ai?.status).toBe("function");
      expect(typeof p.ai?.run).toBe("function");
    }
  });
});

describe("status", () => {
  it("returns the bridge's { host, claude } and nothing else", async () => {
    bridge({ status: { host: true, claude: false, token: "must-not-pass" } });
    expect(await desktop.ai.status()).toEqual({ host: true, claude: false });
  });
  it("a bridge with no ai member (the web build, the browser tests' older fake bridges) is null: the shell stays as T1 built it (A)", async () => {
    set({});
    expect(await desktop.ai.status()).toBeNull();
    set(undefined);
    expect(await web.ai.status()).toBeNull();
  });
  it("never throws: a rejection or a wrong shape is { host: false, claude: false }", async () => {
    for (const bad of [async () => Promise.reject(new Error("io: gone")), async () => ({ host: "yes", claude: 1 }), async () => null, async () => ({ host: true })]) {
      bridge({ status: bad });
      expect(await desktop.ai.status()).toEqual({ host: false, claude: false });
    }
  });
});

describe("run", () => {
  it("sends exactly the request (action, noteId, input; selection only when given) and returns { service, text }", async () => {
    const calls = bridge({ run: { service: "core", text: "answer" } });
    expect(await desktop.ai.run({ ...REQ })).toEqual({ service: "core", text: "answer" });
    expect(calls.find((c) => c.api === "run")!.args).toEqual([REQ]);
    const calls2 = bridge({ run: { service: "claude", text: "tight." } });
    expect(await desktop.ai.run({ action: "distill-selection", noteId: "n", selection: "sel", input: "body" })).toEqual({ service: "claude", text: "tight." });
    expect(calls2.find((c) => c.api === "run")!.args).toEqual([{ action: "distill-selection", noteId: "n", selection: "sel", input: "body" }]);
  });
  it("extra keys the caller adds are not passed on", async () => {
    const calls = bridge({ run: { service: "core", text: "x" } });
    await desktop.ai.run({ ...REQ, token: "t", path: "/etc/x" } as never);
    expect(calls.find((c) => c.api === "run")!.args).toEqual([REQ]);
  });
  it("a bad request throws before the bridge: unknown action, empty note id, input that is not a string", async () => {
    const calls = bridge({ run: { service: "core", text: "x" } });
    await expect(desktop.ai.run({ ...REQ, action: "rm-rf" } as never)).rejects.toThrow();
    await expect(desktop.ai.run({ ...REQ, noteId: "" })).rejects.toThrow();
    await expect(desktop.ai.run({ ...REQ, input: 3 } as never)).rejects.toThrow();
    await expect(desktop.ai.run({ ...REQ, selection: 3 } as never)).rejects.toThrow();
    expect(calls.filter((c) => c.api === "run")).toEqual([]);
  });
  it("a reply that is not { service: core | claude, text } is refused", async () => {
    for (const bad of [null, "text", { text: "x" }, { service: "gpt", text: "x" }, { service: "core" }, { service: "core", text: 3 }]) {
      bridge({ run: bad });
      await expect(desktop.ai.run({ ...REQ })).rejects.toThrow();
    }
  });
  it("a rejection of the bridge is the platform's rejection with its message", async () => {
    bridge({ run: () => Promise.reject(new Error("unavailable: the Netting core did not answer")) });
    await expect(desktop.ai.run({ ...REQ })).rejects.toThrow(/unavailable: the Netting core/);
  });
  it("with no ai member it rejects 'not available'; on the web 'not available on web'", async () => {
    set({});
    await expect(desktop.ai.run({ ...REQ })).rejects.toThrow(/not available/i);
    set(undefined);
    await expect(web.ai.run({ ...REQ })).rejects.toThrow(/not available on web/i);
  });
});

describe("the store gate's option (T10-6): origin: 'ai' reaches the bridge, nothing else changes", () => {
  const store = (calls: unknown[][]) => ({
    write: async (...a: unknown[]) => (calls.push(["write", ...a]), { ok: true, rev: "r2" }),
    create: async (...a: unknown[]) => (calls.push(["create", ...a]), { rev: "r1" }),
  });
  it("write without an origin sends { baseRev } exactly as before; with it { baseRev, origin }", async () => {
    const calls: unknown[][] = [];
    set({ store: store(calls) });
    const bytes = new Uint8Array([1]);
    await desktop.store.write("lib", "a.md", bytes, { baseRev: "r1" });
    await desktop.store.write("lib", "a.assets/ai-notes.md", bytes, { baseRev: "r1", origin: "ai" });
    expect(calls).toEqual([
      ["write", "lib", "a.md", bytes, { baseRev: "r1" }],
      ["write", "lib", "a.assets/ai-notes.md", bytes, { baseRev: "r1", origin: "ai" }],
    ]);
  });
  it("create takes an optional { origin: 'ai' } as a fourth argument, sent only when given", async () => {
    const calls: unknown[][] = [];
    set({ store: store(calls) });
    const bytes = new Uint8Array([1]);
    await desktop.store.create("lib", "a.md", bytes);
    await desktop.store.create("lib", "a.assets/ai-notes.md", bytes, { origin: "ai" });
    expect(calls).toEqual([
      ["create", "lib", "a.md", bytes],
      ["create", "lib", "a.assets/ai-notes.md", bytes, { origin: "ai" }],
    ]);
  });
  it("any other origin is refused before the bridge", async () => {
    const calls: unknown[][] = [];
    set({ store: store(calls) });
    await expect(desktop.store.write("lib", "a.md", new Uint8Array(), { baseRev: "r1", origin: "bot" } as never)).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});
