// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { desktop } from "../src/platform/desktop";
import { web } from "../src/platform/web";
import { CHANGED, DEFAULTS, FAKE_CLAUDE_KEY, clone } from "./t14-fixtures";

// T14 acceptance (Lydia, before the code): settings, library admin and the credential bridge are reached only through `platform` (SPEC "Tech stack";
// ISSUES 21: "credentials through `platform`"), checked with zod on the way in and out. Contract: test/T14-CONTRACT.md "Platform and bridge".
// The page never holds a secret except for the moment of one Save: `settings.save({ settings, claudeKey })` sends the key out; nothing ever sends one back.
type Bridge = Record<string, unknown>;
const set = (b: Bridge | undefined) => Object.defineProperty(window, "distill", { value: b, configurable: true, writable: true });
afterEach(() => set(undefined));
const lib = { id: "lib-1", name: "Shop", root: "/tmp/shop", scope: "local", isObsidianVault: false };

describe("platform.settings", () => {
  // A missing member would make every "rejects" test below pass for the wrong reason: the members must exist first.
  beforeEach(() => {
    expect(typeof desktop.settings?.load).toBe("function");
    expect(typeof desktop.settings?.save).toBe("function");
  });

  it("load() returns the bridge's answer, checked: { settings, notice, claudeKeySet }", async () => {
    const answer = { settings: clone(CHANGED), notice: "x settings.bad.json y", claudeKeySet: true };
    set({ settings: { load: async () => answer, save: async () => undefined } });
    expect(await desktop.settings.load()).toEqual(answer);
    expect(await desktop.settings.load()).not.toBe(answer);
  });

  it("a bridge with no settings member (the web build, the browser tests' older fake bridges) gives load() null", async () => {
    set({});
    expect(await desktop.settings.load()).toBeNull();
  });

  it("load() refuses a reply that is not the shape: settings out of range, an unknown field, a key field, a missing notice", async () => {
    const good = { settings: clone(DEFAULTS), notice: null, claudeKeySet: false };
    const bad = [
      { ...good, settings: { ...DEFAULTS, editor: { ...DEFAULTS.editor, fontSize: 99 } } },
      { ...good, extra: 1 },
      { ...good, claudeKey: FAKE_CLAUDE_KEY },
      { settings: good.settings, claudeKeySet: false },
      { ...good, claudeKeySet: "yes" },
      null,
    ];
    for (const b of bad) {
      set({ settings: { load: async () => b, save: async () => undefined } });
      await expect((async () => desktop.settings.load())(), JSON.stringify(b)).rejects.toThrow();
    }
  });

  it("save() sends { settings, claudeKey } to the bridge and returns its ok answer", async () => {
    const seen: unknown[] = [];
    set({ settings: { load: async () => null, save: async (x: unknown) => (seen.push(x), { ok: true, settings: clone(CHANGED), claudeKeySet: true }) } });
    const r = await desktop.settings.save({ settings: clone(CHANGED) as never, claudeKey: FAKE_CLAUDE_KEY });
    expect(r).toEqual({ ok: true, settings: CHANGED, claudeKeySet: true });
    expect(seen).toEqual([{ settings: CHANGED, claudeKey: FAKE_CLAUDE_KEY }]);
  });

  it("save() with no key sends no claudeKey property (keep); with null sends null (remove)", async () => {
    const seen: unknown[] = [];
    set({ settings: { load: async () => null, save: async (x: unknown) => (seen.push(x), { ok: true, settings: clone(CHANGED), claudeKeySet: false }) } });
    await desktop.settings.save({ settings: clone(CHANGED) as never });
    await desktop.settings.save({ settings: clone(CHANGED) as never, claudeKey: null });
    expect(seen).toEqual([{ settings: CHANGED }, { settings: CHANGED, claudeKey: null }]);
    expect("claudeKey" in (seen[0] as object)).toBe(false);
  });

  it("save() passes a refusal through: { ok: false, errors: [{ field, message }] }", async () => {
    const refusal = { ok: false, errors: [{ field: "editor.fontSize", message: "Font size is 12 to 24." }, { field: "claudeKey", message: "The key was not stored." }] };
    set({ settings: { load: async () => null, save: async () => refusal } });
    expect(await desktop.settings.save({ settings: clone(CHANGED) as never })).toEqual(refusal);
  });

  it("save() refuses a malformed input before the bridge is called (no settings, a key that is not a string or null, an extra property)", async () => {
    let calls = 0;
    set({ settings: { load: async () => null, save: async () => (calls++, { ok: true, settings: clone(CHANGED), claudeKeySet: false }) } });
    for (const x of [{}, { settings: clone(CHANGED), claudeKey: 5 }, { settings: clone(CHANGED), extra: 1 }, null, "x"]) await expect((async () => desktop.settings.save(x as never))(), JSON.stringify(x)).rejects.toThrow();
    expect(calls).toBe(0);
  });

  it("save() refuses a reply that carries a key back: nothing in the page may receive a secret", async () => {
    set({ settings: { load: async () => null, save: async () => ({ ok: true, settings: clone(CHANGED), claudeKeySet: true, claudeKey: FAKE_CLAUDE_KEY }) } });
    await expect((async () => desktop.settings.save({ settings: clone(CHANGED) as never, claudeKey: FAKE_CLAUDE_KEY }))()).rejects.toThrow();
    set({ settings: { load: async () => null, save: async () => ({ ok: false, errors: [{ field: "claudeKey", message: "no", claudeKey: FAKE_CLAUDE_KEY }] }) } });
    await expect((async () => desktop.settings.save({ settings: clone(CHANGED) as never, claudeKey: FAKE_CLAUDE_KEY }))()).rejects.toThrow();
  });

  it("save() with no settings member in the bridge rejects (there is nowhere to store anything)", async () => {
    set({});
    await expect((async () => desktop.settings.save({ settings: clone(CHANGED) as never }))()).rejects.toThrow();
  });

  it("a bridge error is not turned into the key: the thrown message never contains it", async () => {
    set({ settings: { load: async () => null, save: async () => Promise.reject(new Error("invalid: bad arguments")) } });
    const err = await (async () => desktop.settings.save({ settings: clone(CHANGED) as never, claudeKey: FAKE_CLAUDE_KEY }))().catch((e: Error) => e);
    expect(String((err as Error).message)).not.toContain(FAKE_CLAUDE_KEY);
  });
});

describe("platform.libraryAdmin", () => {
  beforeEach(() => {
    for (const m of ["list", "add", "remove", "rename", "pick"] as const) expect(typeof desktop.libraryAdmin?.[m], m).toBe("function");
  });

  it("list, add, rename and remove call the bridge and check its answers; pick answers a path or null", async () => {
    const calls: unknown[][] = [];
    set({
      libraryAdmin: {
        list: async () => (calls.push(["list"]), [lib]),
        add: async (i: unknown) => (calls.push(["add", i]), lib),
        rename: async (id: string, n: string) => (calls.push(["rename", id, n]), { ...lib, name: n }),
        remove: async (id: string) => void calls.push(["remove", id]),
        pick: async () => "/tmp/picked",
      },
    });
    expect(await desktop.libraryAdmin.list()).toEqual([lib]);
    expect(await desktop.libraryAdmin.add({ name: "Shop", root: "/tmp/shop", scope: "local" })).toEqual(lib);
    expect(await desktop.libraryAdmin.rename("lib-1", "New")).toEqual({ ...lib, name: "New" });
    await desktop.libraryAdmin.remove("lib-1");
    expect(await desktop.libraryAdmin.pick()).toBe("/tmp/picked");
    expect(calls).toEqual([["list"], ["add", { name: "Shop", root: "/tmp/shop", scope: "local" }], ["rename", "lib-1", "New"], ["remove", "lib-1"]]);
  });

  it("refuses a malformed library from the bridge and a malformed input before the call", async () => {
    let calls = 0;
    set({ libraryAdmin: { list: async () => [{ id: 1 }], add: async () => (calls++, lib), rename: async () => (calls++, lib), remove: async () => void calls++, pick: async () => 5 } });
    await expect((async () => desktop.libraryAdmin.list())()).rejects.toThrow();
    await expect((async () => desktop.libraryAdmin.pick())()).rejects.toThrow();
    for (const i of [{ name: "", root: "/x", scope: "local" }, { name: "x", root: "/x", scope: "both" }, { name: "x", scope: "local" }]) await expect((async () => desktop.libraryAdmin.add(i as never))()).rejects.toThrow();
    await expect((async () => desktop.libraryAdmin.rename("", "x"))()).rejects.toThrow();
    await expect((async () => desktop.libraryAdmin.rename("lib-1", ""))()).rejects.toThrow();
    await expect((async () => desktop.libraryAdmin.remove(""))()).rejects.toThrow();
    expect(calls).toBe(0);
  });

  it("with no libraryAdmin member the calls reject", async () => {
    set({});
    await expect((async () => desktop.libraryAdmin.list())()).rejects.toThrow();
    await expect((async () => desktop.libraryAdmin.add({ name: "x", root: "/x", scope: "local" }))()).rejects.toThrow();
  });
});

describe("the web build", () => {
  beforeEach(() => {
    expect(typeof web.settings?.load).toBe("function");
    expect(typeof web.libraryAdmin?.list).toBe("function");
  });

  it("has no settings file: settings.load() answers null, and every other settings and library-admin member throws 'not available on web'", async () => {
    expect(await web.settings.load()).toBeNull();
    for (const f of [() => web.settings.save({ settings: clone(DEFAULTS) as never }), () => web.libraryAdmin.list(), () => web.libraryAdmin.add({ name: "x", root: "/x", scope: "local" }), () => web.libraryAdmin.remove("x"), () => web.libraryAdmin.rename("x", "y"), () => web.libraryAdmin.pick()]) {
      await expect((async () => f())()).rejects.toThrow(/not available on web/);
    }
  });
});
