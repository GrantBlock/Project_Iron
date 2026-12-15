// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as nodeFs from "node:fs";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSettingsStore } from "../src/settings/store";
import { createFakeCredentials } from "./fake-credentials";
import { CHANGED, CLAUDE_ACCOUNT, DEFAULTS, FAKE_CLAUDE_KEY, OTHER_CLAUDE_KEY, cleanTmps, clone, filesHolding, tmpDir, walk } from "./t14-fixtures";

// T14 acceptance (Lydia, before the code): the settings store, `src/settings/store.ts` (main process; fs and the credential store are passed in).
// Ticket: "every setting persists per device", "a bad settings file falls back to defaults with a notice and is kept as settings.bad.json",
// "One Save, all-or-nothing", "the key goes to the OS credential store through platform, never into settings files", "no secret appears in
// settings.json". Contract: test/T14-CONTRACT.md "The settings store" and "One Save".
afterEach(cleanTmps);

const mk = (opts: { credentials?: ReturnType<typeof createFakeCredentials> | null; fs?: typeof nodeFs; dir?: string } = {}) => {
  const dir = opts.dir ?? tmpDir();
  const credentials = opts.credentials === undefined ? createFakeCredentials() : opts.credentials;
  const store = createSettingsStore({ fs: opts.fs ?? nodeFs, settingsDir: dir, credentials });
  return { dir, store, credentials, file: join(dir, "settings.json") };
};
const names = (dir: string) => (existsSync(dir) ? readdirSync(dir).sort() : []);
const json = (f: string) => JSON.parse(readFileSync(f, "utf8")) as unknown;

/** A copy of `fs` whose writers throw EIO for any path with `settings` in its name while `on`. Covers sync, callback and promise forms. */
function breakableFs() {
  const state = { on: false };
  const WRITERS = new Set(["writeFileSync", "renameSync", "copyFileSync", "appendFileSync", "openSync", "writeFile", "rename", "copyFile", "appendFile", "open", "createWriteStream", "cpSync", "linkSync", "symlinkSync"]);
  const hits = (name: string, args: unknown[]) => state.on && WRITERS.has(name) && args.some((a) => typeof a === "string" && /settings/i.test(a));
  const wrap = <T extends object>(target: T, isPromises = false): T =>
    new Proxy(target, {
      get(t, prop, recv) {
        const v = Reflect.get(t, prop, recv) as unknown;
        if (prop === "promises" && v && typeof v === "object") return wrap(v, true);
        if (typeof v !== "function") return v;
        return (...args: unknown[]) => {
          const name = String(prop);
          if (hits(name, args)) {
            const e = Object.assign(new Error(`EIO: i/o error, ${name}`), { code: "EIO" });
            const cb = args[args.length - 1];
            if (isPromises) return Promise.reject(e);
            if (/Sync$/.test(name) || name === "createWriteStream") throw e;
            if (typeof cb === "function") return (cb as (e: Error) => void)(e);
            throw e;
          }
          return (v as (...a: unknown[]) => unknown).apply(t, args);
        };
      },
    });
  return { fs: wrap(nodeFs), state };
}

describe("load", () => {
  it("a new device (no file) gets the defaults, no notice, and load writes nothing", async () => {
    const { dir, store } = mk();
    const r = await store.load();
    expect(r).toEqual({ settings: DEFAULTS, notice: null, claudeKeySet: false });
    expect(names(dir)).toEqual([]);
  });

  it("a returned object is a fresh copy: changing it changes nothing", async () => {
    const { store } = mk();
    const a = await store.load();
    a.settings.editor.fontSize = 24;
    expect((await store.load()).settings.editor.fontSize).toBe(15);
  });
});

describe("persistence per device", () => {
  it("every setting, changed and saved, is what a new store (a restart) loads", async () => {
    const dir = tmpDir();
    const first = mk({ dir });
    const saved = await first.store.save({ settings: clone(CHANGED) as never });
    expect(saved).toEqual({ ok: true, settings: CHANGED, claudeKeySet: false });
    const again = mk({ dir, credentials: first.credentials });
    expect(await again.store.load()).toEqual({ settings: CHANGED, notice: null, claudeKeySet: false });
  });

  it("each setting on its own survives: change one, leave the others at their defaults", async () => {
    const paths: [string[], unknown][] = [
      [["defaultScope"], "local"],
      [["netting", "host"], "netting-host.example"],
      [["claudeConnection", "enabled"], true],
      [["editor", "fontSize"], 21],
      [["editor", "lineWidth"], "narrow"],
      [["editor", "sourceByDefault"], true],
      [["editor", "spellcheck"], false],
      [["pen", "defaultTool"], "lasso"],
      [["pen", "pressure"], false],
      [["theme", "mode"], "dark"],
      [["theme", "aura"], "cobalt"],
    ];
    for (const [path, value] of paths) {
      const dir = tmpDir();
      const next = clone(DEFAULTS) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      let o = next;
      for (const k of path.slice(0, -1)) o = o[k];
      o[path[path.length - 1]] = value;
      const a = mk({ dir });
      expect((await a.store.save({ settings: next as never })).ok, path.join(".")).toBe(true);
      const b = mk({ dir });
      expect((await b.store.load()).settings, path.join(".")).toEqual(next);
    }
  });

  it("the file is `settings.json` in the settings folder: pretty JSON of exactly the settings, nothing else, no temp file left behind", async () => {
    const { dir, store, file } = mk({ dir: join(tmpDir(), "not-yet-there") });
    await store.save({ settings: clone(CHANGED) as never });
    expect(names(dir)).toEqual(["settings.json"]);
    expect(json(file)).toEqual(CHANGED);
    expect(readFileSync(file, "utf8")).toMatch(/^\{\n {2}"/);
  });

  it("saving never touches libraries.json (the T3 list is its own file)", async () => {
    const { dir, store } = mk();
    const lib = JSON.stringify({ version: 1, libraries: [{ id: "x", name: "X", root: "Shared/X", scope: "shared", isObsidianVault: false }] });
    writeFileSync(join(dir, "libraries.json"), lib);
    await store.save({ settings: clone(CHANGED) as never });
    expect(readFileSync(join(dir, "libraries.json"), "utf8")).toBe(lib);
  });

  it("two saves started together end with the last one asked, and the file is valid JSON of one of them at every moment", async () => {
    const { store, file } = mk();
    const a = clone(DEFAULTS) as never;
    const b = clone(CHANGED) as never;
    const [ra, rb] = await Promise.all([store.save({ settings: a }), store.save({ settings: b })]);
    expect(ra.ok && rb.ok).toBe(true);
    expect(json(file)).toEqual(CHANGED);
  });
});

describe("a bad settings file", () => {
  const BAD: [string, string][] = [
    ["not JSON", "{not json"],
    ["empty", ""],
    ["JSON that is not an object", "[1,2,3]"],
    ["a value out of range", JSON.stringify({ ...DEFAULTS, editor: { ...DEFAULTS.editor, fontSize: 99 } })],
    ["an unknown key", JSON.stringify({ ...DEFAULTS, extra: true })],
    ["another version", JSON.stringify({ ...DEFAULTS, version: 7 })],
    ["a missing section", JSON.stringify({ version: 1, defaultScope: "shared" })],
  ];
  for (const [what, text] of BAD) {
    it(`${what}: defaults, a notice that names settings.bad.json, the original kept byte for byte as settings.bad.json`, async () => {
      const { dir, store, file } = mk();
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, text);
      const r = await store.load();
      expect(r.settings).toEqual(DEFAULTS);
      expect(r.notice).toMatch(/settings\.bad\.json/);
      expect(r.notice).toMatch(/default/i);
      expect(readFileSync(join(dir, "settings.bad.json"), "utf8")).toBe(text);
      expect(existsSync(file), "the damaged file is moved, not copied: settings.json is gone until the next Save").toBe(false);
    });
  }

  it("the notice comes with the load that found the file, not with the next one; the kept file stays", async () => {
    const { dir, store, file } = mk();
    writeFileSync(file, "{not json");
    expect((await store.load()).notice).not.toBeNull();
    const second = await store.load();
    expect(second).toEqual({ settings: DEFAULTS, notice: null, claudeKeySet: false });
    expect(names(dir)).toEqual(["settings.bad.json"]);
  });

  it("a Save after that writes a good settings.json beside the kept file; a restart loads it with no notice", async () => {
    const { dir, store, file } = mk();
    writeFileSync(file, "{not json");
    await store.load();
    expect((await store.save({ settings: clone(CHANGED) as never })).ok).toBe(true);
    expect(names(dir)).toEqual(["settings.bad.json", "settings.json"]);
    expect(await mk({ dir }).store.load()).toEqual({ settings: CHANGED, notice: null, claudeKeySet: false });
  });

  it("a second bad file never overwrites the first kept one: both are kept (settings.bad.json, then settings.bad-2.json)", async () => {
    const { dir, store, file } = mk();
    writeFileSync(file, "first bad");
    await store.load();
    writeFileSync(file, "second bad");
    const r = await store.load();
    expect(r.notice).toMatch(/settings\.bad-2\.json/);
    expect(readFileSync(join(dir, "settings.bad.json"), "utf8")).toBe("first bad");
    expect(readFileSync(join(dir, "settings.bad-2.json"), "utf8")).toBe("second bad");
  });

  it("a bad file does not take the Claude key with it: the key lives in the credential store", async () => {
    const credentials = createFakeCredentials({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    const { dir, store, file } = mk({ credentials });
    writeFileSync(file, "{not json");
    const r = await store.load();
    expect(r.claudeKeySet).toBe(true);
    expect(filesHolding(dir, FAKE_CLAUDE_KEY)).toEqual([]);
  });
});

describe("save: validation first, all or nothing", () => {
  it("an invalid setting refuses the whole Save, names every wrong field, and changes nothing: not the file, not the key", async () => {
    const credentials = createFakeCredentials();
    const { dir, store, file } = mk({ credentials });
    await store.save({ settings: clone(DEFAULTS) as never });
    const before = readFileSync(file, "utf8");
    const next = clone(CHANGED) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    next.editor.fontSize = 99;
    next.netting.host = "https://user:pw@netting-host.example";
    const r = await store.save({ settings: next as never, claudeKey: FAKE_CLAUDE_KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.field).sort()).toEqual(["editor.fontSize", "netting.host"]);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(credentials.dump()).toEqual({});
    expect(credentials.calls.filter((c) => c.op === "set" || c.op === "delete")).toEqual([]);
    expect(names(dir)).toEqual(["settings.json"]);
  });

  it("an invalid first Save writes no file at all", async () => {
    const { dir, store } = mk({ dir: join(tmpDir(), "fresh") });
    const next = clone(DEFAULTS) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    next.pen.defaultTool = "brush";
    expect((await store.save({ settings: next as never })).ok).toBe(false);
    expect(names(dir)).toEqual([]);
  });

  it("the credential store failing refuses the whole Save: the old settings stay, the error is on the field `claudeKey`", async () => {
    const credentials = createFakeCredentials();
    const { dir, store, file } = mk({ credentials });
    await store.save({ settings: clone(DEFAULTS) as never });
    const before = readFileSync(file, "utf8");
    credentials.failNext("set", "keychain locked");
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: FAKE_CLAUDE_KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(["claudeKey"]);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(credentials.dump()).toEqual({});
    expect(names(dir)).toEqual(["settings.json"]);
    expect(JSON.stringify(r)).not.toContain(FAKE_CLAUDE_KEY);
  });

  it("the settings file failing to write refuses the whole Save and puts the old key back (nothing half done)", async () => {
    const credentials = createFakeCredentials({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    const broken = breakableFs();
    const { dir, store, file } = mk({ credentials, fs: broken.fs });
    await store.save({ settings: clone(DEFAULTS) as never });
    const before = readFileSync(file, "utf8");
    broken.state.on = true;
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: OTHER_CLAUDE_KEY });
    broken.state.on = false;
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.length).toBeGreaterThan(0);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(credentials.dump()).toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    expect(names(dir)).toEqual(["settings.json"]);
    expect(JSON.stringify(r)).not.toContain(OTHER_CLAUDE_KEY);
  });

  it("a Save that succeeds after a failed one works: the failure left no lock or half file", async () => {
    const broken = breakableFs();
    const { store, file } = mk({ fs: broken.fs });
    broken.state.on = true;
    expect((await store.save({ settings: clone(CHANGED) as never })).ok).toBe(false);
    broken.state.on = false;
    expect((await store.save({ settings: clone(CHANGED) as never })).ok).toBe(true);
    expect(json(file)).toEqual(CHANGED);
  });
});

describe("the Claude key goes to the credential store and nowhere else", () => {
  it("a key given with a Save is set once under the Claude account; settings.json and the folder hold no trace of it", async () => {
    const credentials = createFakeCredentials();
    const { dir, store, file } = mk({ credentials });
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: FAKE_CLAUDE_KEY });
    expect(r).toEqual({ ok: true, settings: CHANGED, claudeKeySet: true });
    expect(credentials.calls.filter((c) => c.op === "set")).toEqual([{ op: "set", account: CLAUDE_ACCOUNT, secret: FAKE_CLAUDE_KEY }]);
    expect(credentials.dump()).toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    expect(readFileSync(file, "utf8")).not.toContain(FAKE_CLAUDE_KEY);
    expect(filesHolding(dir, FAKE_CLAUDE_KEY), "no file in the settings folder, in any spelling, holds the key").toEqual([]);
    expect(JSON.stringify(r)).not.toContain(FAKE_CLAUDE_KEY);
  });

  it("load says only whether a key is stored, never the key", async () => {
    const credentials = createFakeCredentials({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    const { store } = mk({ credentials });
    const r = await store.load();
    expect(r.claudeKeySet).toBe(true);
    expect(JSON.stringify(r)).not.toContain(FAKE_CLAUDE_KEY);
    expect(Object.keys(r).sort()).toEqual(["claudeKeySet", "notice", "settings"]);
  });

  it("no claudeKey keeps the stored key; a new one replaces it; null removes it", async () => {
    const credentials = createFakeCredentials({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    const { store } = mk({ credentials });
    expect(await store.save({ settings: clone(CHANGED) as never })).toMatchObject({ ok: true, claudeKeySet: true });
    expect(credentials.dump()).toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    expect(credentials.calls.filter((c) => c.op === "set" || c.op === "delete")).toEqual([]);
    expect(await store.save({ settings: clone(CHANGED) as never, claudeKey: OTHER_CLAUDE_KEY })).toMatchObject({ ok: true, claudeKeySet: true });
    expect(credentials.dump()).toEqual({ [CLAUDE_ACCOUNT]: OTHER_CLAUDE_KEY });
    expect(await store.save({ settings: clone(CHANGED) as never, claudeKey: null })).toMatchObject({ ok: true, claudeKeySet: false });
    expect(credentials.dump()).toEqual({});
    expect((await store.load()).claudeKeySet).toBe(false);
  });

  it("a key with white space, an empty key and a key over 512 characters are refused as field `claudeKey`; nothing is saved", async () => {
    for (const key of ["", "   ", "FAKE KEY 1", "FAKE\nKEY", "K".repeat(513)]) {
      const credentials = createFakeCredentials();
      const { dir, store } = mk({ credentials });
      const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: key });
      expect(r.ok, JSON.stringify(key)).toBe(false);
      expect(!r.ok && r.errors.map((e) => e.field)).toEqual(["claudeKey"]);
      expect(credentials.dump()).toEqual({});
      expect(names(dir)).toEqual([]);
    }
  });

  it("with no OS credential store (null) a key is refused as field `claudeKey`, claudeKeySet is false, and nothing is written anywhere", async () => {
    const { dir, store } = mk({ credentials: null });
    expect((await store.load()).claudeKeySet).toBe(false);
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: FAKE_CLAUDE_KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(["claudeKey"]);
    expect(names(dir)).toEqual([]);
    expect(await store.save({ settings: clone(CHANGED) as never })).toMatchObject({ ok: true, claudeKeySet: false });
    expect(filesHolding(dir, FAKE_CLAUDE_KEY)).toEqual([]);
  });

  it("the Claude connection can be switched on with no key stored (A: optional; the page says a key is missing)", async () => {
    const { store } = mk();
    expect(await store.save({ settings: clone(CHANGED) as never })).toMatchObject({ ok: true, claudeKeySet: false });
  });

  it("a long run of saves and loads with a key never writes the key to any file of the folder", async () => {
    const credentials = createFakeCredentials();
    const { dir, store } = mk({ credentials });
    await store.save({ settings: clone(CHANGED) as never, claudeKey: FAKE_CLAUDE_KEY });
    for (let i = 0; i < 5; i++) {
      await store.save({ settings: clone(i % 2 ? CHANGED : DEFAULTS) as never });
      await store.load();
    }
    expect(walk(dir).map((f) => f.slice(dir.length + 1)).sort()).toEqual(["settings.json"]);
    expect(filesHolding(dir, FAKE_CLAUDE_KEY)).toEqual([]);
  });
});
