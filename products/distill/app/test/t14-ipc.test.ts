// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerIpc } from "../src/native/ipc";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { createFakeCredentials, type FakeCredentials } from "./fake-credentials";
import { CHANGED, CLAUDE_ACCOUNT, DEFAULTS, FAKE_CLAUDE_KEY, clone, filesHolding } from "./t14-fixtures";

// T14 acceptance (Lydia, before the code): the main process's settings and library-admin channels through `registerIpc`, with the fake OS credential
// store passed in as `deps.credentials` (the credential bridge, contract "The credential bridge"). No real keychain, no real Claude call.
// Channels: distill:settings:load | :save, distill:libraries:list | :add | :remove | :rename. Replies are { ok, value | error }.
type Reply = { ok: boolean; value?: unknown; error?: string };
type Handler = (event: unknown, ...args: unknown[]) => Promise<Reply>;
interface Boot { call: (channel: string, ...args: unknown[]) => Promise<Reply>; ok: <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>; close: () => void; handlers: Map<string, Handler> }

const APP = "distill://app/";
let home: string;
let creds: FakeCredentials;
const booted: Boot[] = [];
const roots: string[] = [];

function boot(opts: { netting?: { url: string; token: string } | null; credentials?: FakeCredentials | null } = {}): Boot {
  const handlers = new Map<string, Handler>();
  const sender = { id: 1, isDestroyed: () => false, send: () => undefined, once: () => undefined };
  const ipc = registerIpc({
    ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never,
    fs,
    settingsDir: home,
    version: "0.1.0",
    isAppUrl: (u: string) => u.startsWith(APP),
    netting: opts.netting ?? null,
    credentials: opts.credentials === undefined ? creds : opts.credentials,
    pcName: "pc-1",
    syncIntervalMs: 100,
  } as never);
  const call = (channel: string, ...args: unknown[]) => {
    const h = handlers.get(channel);
    if (!h) throw new Error(`no handler for ${channel}`);
    return h({ senderFrame: { url: APP }, sender }, ...args);
  };
  const ok = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
    const r = await call(channel, ...args);
    if (!r.ok) throw new Error(`${channel}: ${r.error}`);
    return r.value as T;
  };
  const b: Boot = { call, ok, close: () => ipc.closeAll(), handlers };
  booted.push(b);
  return b;
}
const root = (): string => {
  const d = mkdtempSync(join(tmpdir(), "distill-t14-root-"));
  roots.push(d);
  return d;
};
const settingsFile = () => join(home, "settings.json");

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "distill-t14-ipc-"));
  mkdirSync(home, { recursive: true });
  creds = createFakeCredentials();
});
afterEach(() => {
  for (const b of booted.splice(0)) b.close();
  rmSync(home, { recursive: true, force: true });
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("distill:settings:load and :save", () => {
  it("both channels exist and answer the app's own page only", async () => {
    const b = boot();
    for (const c of ["distill:settings:load", "distill:settings:save", "distill:libraries:list", "distill:libraries:add", "distill:libraries:remove", "distill:libraries:rename"]) expect(b.handlers.has(c), c).toBe(true);
    const foreign = await b.handlers.get("distill:settings:save")!({ senderFrame: { url: "https://example.invalid/" }, sender: { id: 2 } }, { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
    expect(foreign.ok).toBe(false);
    expect(foreign.error).toMatch(/not the Distill window/);
    expect(existsSync(settingsFile())).toBe(false);
    expect(creds.dump()).toEqual({});
    expect(creds.calls).toEqual([]);
    const lib = await b.handlers.get("distill:libraries:add")!({ senderFrame: { url: "https://example.invalid/" }, sender: { id: 2 } }, { name: "X", root: root(), scope: "local" });
    expect(lib.ok).toBe(false);
  });

  it("a new device loads the defaults; the notice is null; no file is made", async () => {
    const b = boot();
    expect(await b.ok("distill:settings:load")).toEqual({ settings: DEFAULTS, notice: null, claudeKeySet: false });
    expect(existsSync(settingsFile())).toBe(false);
  });

  it("a save is on disk when the reply comes, and a second app start (a new registerIpc on the same folder) loads it", async () => {
    const a = boot();
    expect(await a.ok("distill:settings:save", { settings: clone(CHANGED) })).toEqual({ ok: true, settings: CHANGED, claudeKeySet: false });
    expect(JSON.parse(readFileSync(settingsFile(), "utf8"))).toEqual(CHANGED);
    a.close();
    const b = boot();
    expect(await b.ok("distill:settings:load")).toEqual({ settings: CHANGED, notice: null, claudeKeySet: false });
  });

  it("a bad settings.json: defaults, the notice, settings.bad.json kept", async () => {
    writeFileSync(settingsFile(), "{not json");
    const b = boot();
    const r = await b.ok<{ settings: unknown; notice: string | null }>("distill:settings:load");
    expect(r.settings).toEqual(DEFAULTS);
    expect(r.notice).toMatch(/settings\.bad\.json/);
    expect(readFileSync(join(home, "settings.bad.json"), "utf8")).toBe("{not json");
  });

  it("a validation failure is a value, not a channel error: { ok: false, errors: [{ field, message }] } and nothing changes", async () => {
    const b = boot();
    const bad = clone(CHANGED) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    bad.editor.fontSize = 3;
    const r = await b.ok<{ ok: boolean; errors: { field: string; message: string }[] }>("distill:settings:save", { settings: bad, claudeKey: FAKE_CLAUDE_KEY });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.field)).toEqual(["editor.fontSize"]);
    expect(existsSync(settingsFile())).toBe(false);
    expect(creds.dump()).toEqual({});
  });

  it("a `settings` that is not an object is refused, either as a channel error or as { ok: false, errors }, and nothing is written", async () => {
    const b = boot();
    for (const settings of ["x", 5, null, [], { version: 1 }]) {
      const r = await b.call("distill:settings:save", { settings, claudeKey: FAKE_CLAUDE_KEY });
      expect(r.ok === false || (r.value as { ok?: boolean }).ok === false, JSON.stringify(settings)).toBe(true);
      expect(JSON.stringify(r)).not.toContain(FAKE_CLAUDE_KEY);
    }
    expect(existsSync(settingsFile())).toBe(false);
    expect(creds.dump()).toEqual({});
  });

  it("arguments that are not the shape at all (no settings, an extra property, a key that is not a string or null) are a channel error `invalid`, and the key is not echoed", async () => {
    const b = boot();
    for (const arg of [undefined, null, "settings", {}, { settings: clone(CHANGED), extra: 1 }, { settings: clone(CHANGED), claudeKey: 5 }]) {
      const r = await b.call("distill:settings:save", arg);
      expect(r.ok, JSON.stringify(arg)).toBe(false);
      expect(r.error).toMatch(/^invalid/);
      expect(r.error ?? "").not.toContain(FAKE_CLAUDE_KEY);
    }
    expect(existsSync(settingsFile())).toBe(false);
    expect((await b.call("distill:settings:load", "unexpected")).ok).toBe(false);
  });
});

describe("the credential bridge: the Claude key goes to the OS credential store and nowhere else", () => {
  it("a key saved reaches the fake store under the Claude account, once; load then says only that a key is set", async () => {
    const b = boot();
    const r = await b.ok<{ ok: boolean; claudeKeySet: boolean }>("distill:settings:save", { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
    expect(r).toEqual({ ok: true, settings: CHANGED, claudeKeySet: true });
    expect(creds.calls.filter((c) => c.op === "set")).toEqual([{ op: "set", account: CLAUDE_ACCOUNT, secret: FAKE_CLAUDE_KEY }]);
    const load = await b.ok("distill:settings:load");
    expect(load).toEqual({ settings: CHANGED, notice: null, claudeKeySet: true });
    expect(JSON.stringify([r, load])).not.toContain(FAKE_CLAUDE_KEY);
    expect(creds.calls.filter((c) => c.op === "get").every((c) => c.account === CLAUDE_ACCOUNT)).toBe(true);
  });

  it("no file in the settings folder holds the key, in any spelling", async () => {
    const b = boot();
    await b.ok("distill:settings:save", { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
    await b.ok("distill:settings:save", { settings: clone(DEFAULTS) });
    await b.ok("distill:settings:load");
    expect(readdirSync(home).sort()).toEqual(["settings.json"]);
    expect(filesHolding(home, FAKE_CLAUDE_KEY)).toEqual([]);
  });

  it("a key removed (claudeKey: null) is gone from the store", async () => {
    const b = boot();
    await b.ok("distill:settings:save", { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
    expect(await b.ok("distill:settings:save", { settings: clone(CHANGED), claudeKey: null })).toMatchObject({ ok: true, claudeKeySet: false });
    expect(creds.dump()).toEqual({});
  });

  it("with no credential store wired (credentials: null) a key is refused on the field claudeKey and the rest is not saved", async () => {
    const b = boot({ credentials: null });
    const r = await b.ok<{ ok: boolean; errors: { field: string }[] }>("distill:settings:save", { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.field)).toEqual(["claudeKey"]);
    expect(existsSync(settingsFile())).toBe(false);
  });

  it("the store failing is an ok:false value on claudeKey and the settings file is not written", async () => {
    const b = boot();
    creds.failNext("set", "keychain locked");
    const r = await b.ok<{ ok: boolean; errors: { field: string }[] }>("distill:settings:save", { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.field)).toEqual(["claudeKey"]);
    expect(existsSync(settingsFile())).toBe(false);
  });

  it("no secret reaches a log: the key and the Netting token never appear in console or stdout / stderr while settings are saved, loaded and refused", async () => {
    const fake: FakeNetting = await startFakeNetting();
    try {
      const seen: string[] = [];
      const grab = (...a: unknown[]) => void seen.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
      for (const m of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, m).mockImplementation(grab);
      vi.spyOn(process.stdout, "write").mockImplementation(((c: unknown) => (grab(String(c)), true)) as never);
      vi.spyOn(process.stderr, "write").mockImplementation(((c: unknown) => (grab(String(c)), true)) as never);
      const b = boot({ netting: { url: fake.url, token: fake.token } });
      await b.ok("distill:libraries");
      await b.ok("distill:settings:save", { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
      await b.ok("distill:settings:load");
      creds.failNext("set", `refused ${FAKE_CLAUDE_KEY}`);
      await b.call("distill:settings:save", { settings: clone(DEFAULTS), claudeKey: FAKE_CLAUDE_KEY });
      await b.call("distill:settings:save", { bad: true, claudeKey: FAKE_CLAUDE_KEY });
      await new Promise((r) => setTimeout(r, 300));
      vi.restoreAllMocks();
      const text = seen.join("\n");
      expect(text).not.toContain(FAKE_CLAUDE_KEY);
      expect(text).not.toContain(fake.token);
    } finally {
      await fake.stop();
    }
  });

  it("a failing credential store that puts the key in its own error message does not leak it into the reply", async () => {
    const b = boot();
    creds.failNext("set", `refused ${FAKE_CLAUDE_KEY}`);
    const r = await b.call("distill:settings:save", { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
    expect(JSON.stringify(r)).not.toContain(FAKE_CLAUDE_KEY);
  });

  it("the Netting device token (the fake host's) is in no file of the settings folder either, with a host connected and settings saved", async () => {
    const fake = await startFakeNetting();
    try {
      mkdirSync(home, { recursive: true });
      writeFileSync(join(home, "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: "lib-shared", name: "Plant", root: "Shared/Plant", scope: "shared", isObsidianVault: false }] }));
      fake.seed("Shared/Plant/A.md", "# A\n");
      const b = boot({ netting: { url: fake.url, token: fake.token } });
      await b.ok("distill:libraries");
      await b.ok("distill:settings:save", { settings: clone(CHANGED), claudeKey: FAKE_CLAUDE_KEY });
      await new Promise((r) => setTimeout(r, 500));
      expect(filesHolding(home, fake.token)).toEqual([]);
      expect(filesHolding(home, FAKE_CLAUDE_KEY)).toEqual([]);
    } finally {
      await fake.stop();
    }
  });
});

describe("Libraries: add, remove, rename through the T3 API", () => {
  it("list, add (Local and Shared), rename, remove; each answer and the next `distill:libraries` agree", async () => {
    const b = boot();
    expect(await b.ok("distill:libraries:list")).toEqual([]);
    const r1 = root();
    writeFileSync(join(r1, "A.md"), "# A\n");
    const local = await b.ok<{ id: string; name: string; root: string; scope: string }>("distill:libraries:add", { name: "Shop", root: r1, scope: "local" });
    expect(local).toMatchObject({ name: "Shop", root: r1, scope: "local", isObsidianVault: false });
    const shared = await b.ok<{ id: string }>("distill:libraries:add", { name: "Plant", root: "Shared/Plant", scope: "shared" });
    expect((await b.ok<{ name: string }[]>("distill:libraries:list")).map((l) => l.name)).toEqual(["Shop", "Plant"]);
    const view = await b.ok<{ id: string; name: string; status: string; notes: string[] }[]>("distill:libraries");
    expect(view.map((l) => [l.name, l.status])).toEqual([["Shop", "local"], ["Plant", "no-host"]]);
    expect(view[0].notes).toEqual(["A.md"]);

    expect(await b.ok("distill:libraries:rename", local.id, "Shop notes")).toMatchObject({ id: local.id, name: "Shop notes" });
    expect((await b.ok<{ name: string }[]>("distill:libraries")).map((l) => l.name)).toEqual(["Shop notes", "Plant"]);
    expect(JSON.parse(readFileSync(join(home, "libraries.json"), "utf8")).libraries.map((l: { name: string }) => l.name)).toEqual(["Shop notes", "Plant"]);

    await b.ok("distill:libraries:remove", shared.id);
    expect((await b.ok<{ name: string }[]>("distill:libraries")).map((l) => l.name)).toEqual(["Shop notes"]);
    await b.ok("distill:libraries:remove", local.id);
    expect(await b.ok("distill:libraries")).toEqual([]);
    expect(readFileSync(join(r1, "A.md"), "utf8")).toBe("# A\n");
  });

  it("bad input is refused with the T3 code in the message: a missing Local folder (not-found), the same folder twice (duplicate), a blank name or a bad scope (invalid), an unknown id on rename (not-found)", async () => {
    const b = boot();
    const r1 = root();
    expect((await b.call("distill:libraries:add", { name: "X", root: join(r1, "nope"), scope: "local" })).error).toMatch(/not-found/);
    const ok = await b.ok<{ id: string }>("distill:libraries:add", { name: "X", root: r1, scope: "local" });
    expect((await b.call("distill:libraries:add", { name: "Y", root: r1, scope: "local" })).error).toMatch(/duplicate/);
    for (const arg of [{ name: "  ", root: r1, scope: "local" }, { name: "X", root: r1, scope: "everywhere" }, { name: "X", scope: "local" }, "x", null, { name: "X", root: r1, scope: "local", extra: 1 }]) {
      const r = await b.call("distill:libraries:add", arg);
      expect(r.ok, JSON.stringify(arg)).toBe(false);
    }
    expect((await b.call("distill:libraries:rename", "no-such-id", "Name")).error).toMatch(/not-found/);
    expect((await b.call("distill:libraries:rename", ok.id, "")).ok).toBe(false);
    expect((await b.call("distill:libraries:rename", ok.id, 5)).ok).toBe(false);
    expect((await b.call("distill:libraries:remove", 5)).ok).toBe(false);
    expect((await b.ok<unknown[]>("distill:libraries:list")).length).toBe(1);
  });

  it("removing a library that is not there is not an error (T3: remove is idempotent)", async () => {
    const b = boot();
    expect((await b.call("distill:libraries:remove", "no-such-id")).ok).toBe(true);
  });

  it("settings and libraries do not mix: saving settings leaves libraries.json alone, and a library change leaves settings.json alone", async () => {
    const b = boot();
    const r1 = root();
    await b.ok("distill:libraries:add", { name: "Shop", root: r1, scope: "local" });
    const lib = readFileSync(join(home, "libraries.json"), "utf8");
    await b.ok("distill:settings:save", { settings: clone(CHANGED) });
    expect(readFileSync(join(home, "libraries.json"), "utf8")).toBe(lib);
    const set = readFileSync(settingsFile(), "utf8");
    await b.ok("distill:libraries:rename", (await b.ok<{ id: string }[]>("distill:libraries:list"))[0].id, "Renamed");
    expect(readFileSync(settingsFile(), "utf8")).toBe(set);
  });
});
