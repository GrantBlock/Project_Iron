// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as nodeFs from "node:fs";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSafeStorageCredentials, type SafeStorageLike } from "../src/settings/credentials";
import { createSettingsStore, type CredentialStore } from "../src/settings/store";
import { createFakeCredentials } from "./fake-credentials";
import { CHANGED, CLAUDE_ACCOUNT, DEFAULTS, FAKE_CLAUDE_KEY, OTHER_CLAUDE_KEY, cleanTmps, clone, filesHolding, tmpDir } from "./t14-fixtures";

// T14 round 2 (Lydia, before the code), review r1: must-fix 1 (a load that did not read the real file is followed by no Save) at the store,
// and should-fix 3 (an undecryptable key or a damaged credentials.bin never blocks replacing or removing the key). Contract: test/T14-CONTRACT.md
// "Round 2". Nothing in the earlier t14 files is changed. No chmod: the tests may run as root, so the read errors come from a wrapped `fs`.
afterEach(cleanTmps);

/** `fs` whose `readFileSync` of a settings file throws `code` while `on.code` is set (EACCES, EISDIR, EBUSY, EIO ...). Everything else is the real fs. */
function unreadableFs() {
  const on: { code: string | null; reads: number } = { code: null, reads: 0 };
  const fs = new Proxy(nodeFs, {
    get(t, prop, recv) {
      const v = Reflect.get(t, prop, recv) as unknown;
      if (prop !== "readFileSync" || typeof v !== "function") return v;
      return (...args: unknown[]) => {
        if (on.code && typeof args[0] === "string" && /settings\.json$/.test(args[0])) {
          on.reads++;
          throw Object.assign(new Error(`${on.code}: cannot read ${String(args[0])}`), { code: on.code });
        }
        return (v as (...a: unknown[]) => unknown).apply(t, args);
      };
    },
  });
  return { fs, on };
}
const REAL = { ...clone(DEFAULTS), editor: { ...DEFAULTS.editor, fontSize: 22 }, defaultScope: "local" };
const names = (dir: string) => readdirSync(dir).sort();

describe("must-fix 1: a load that could not read the real file puts the store in a read-only state", () => {
  for (const code of ["EACCES", "EISDIR", "EBUSY", "EIO"]) {
    it(`${code}: load answers the defaults with a notice, the next Save is refused, and settings.json stays byte-identical`, async () => {
      const dir = tmpDir();
      const file = join(dir, "settings.json");
      const bytes = JSON.stringify(REAL, null, 2) + "\n";
      writeFileSync(file, bytes);
      const { fs, on } = unreadableFs();
      const credentials = createFakeCredentials({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
      const store = createSettingsStore({ fs, settingsDir: dir, credentials });
      on.code = code;
      const first = await store.load();
      expect(first.notice, "a notice says the file could not be read").toMatch(/could not be read/i);
      expect(existsSync(file), "the unreadable file is left where it is, never moved").toBe(true);
      on.code = null; // the disk is fine again, but the page has not asked to load again
      const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: OTHER_CLAUDE_KEY });
      expect(r.ok, "Save after a failed load").toBe(false);
      if (!r.ok) {
        expect(r.errors.length).toBeGreaterThan(0);
        expect(r.errors.some((e) => e.field === "settings" && /could not be read/i.test(e.message) && /nothing was saved/i.test(e.message))).toBe(true);
        expect(JSON.stringify(r.errors)).not.toContain(OTHER_CLAUDE_KEY);
      }
      expect(readFileSync(file, "utf8"), "the real file is byte-identical").toBe(bytes);
      expect(names(dir), "no temp file, no settings.bad.json").toEqual(["settings.json"]);
      expect(credentials.dump(), "the key is untouched too (all or nothing)").toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
      expect(credentials.calls.some((c) => c.op === "set" || c.op === "delete")).toBe(false);
    });
  }

  it("a retry (load again) that reads the file lifts the read-only state: the real values come back, no notice, and Save works and writes", async () => {
    const dir = tmpDir();
    const file = join(dir, "settings.json");
    writeFileSync(file, JSON.stringify(REAL, null, 2) + "\n");
    const { fs, on } = unreadableFs();
    const store = createSettingsStore({ fs, settingsDir: dir, credentials: createFakeCredentials() });
    on.code = "EACCES";
    await store.load();
    expect((await store.save({ settings: clone(CHANGED) as never })).ok).toBe(false);
    on.code = null;
    const again = await store.load();
    expect(again.notice).toBeNull();
    expect(again.settings).toEqual(REAL);
    const saved = await store.save({ settings: clone(CHANGED) as never });
    expect(saved).toEqual({ ok: true, settings: CHANGED, claudeKeySet: false });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(CHANGED);
  });

  it("a retry that fails again stays read-only (a second failed load does not unlock a Save)", async () => {
    const dir = tmpDir();
    const file = join(dir, "settings.json");
    const bytes = JSON.stringify(REAL, null, 2) + "\n";
    writeFileSync(file, bytes);
    const { fs, on } = unreadableFs();
    const store = createSettingsStore({ fs, settingsDir: dir, credentials: createFakeCredentials() });
    on.code = "EIO";
    await store.load();
    await store.load();
    on.code = null;
    expect((await store.save({ settings: clone(CHANGED) as never })).ok).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(bytes);
  });

  it("a load that finds no file (ENOENT) is not read-only: a new device can Save at once, as before", async () => {
    const dir = tmpDir();
    const store = createSettingsStore({ fs: nodeFs, settingsDir: dir, credentials: createFakeCredentials() });
    expect((await store.load()).notice).toBeNull();
    expect((await store.save({ settings: clone(CHANGED) as never })).ok).toBe(true);
  });

  it("a file that was read but is bad is still moved aside as settings.bad.json and then a Save works (the earlier rule is unchanged)", async () => {
    const dir = tmpDir();
    writeFileSync(join(dir, "settings.json"), "{not json");
    const store = createSettingsStore({ fs: nodeFs, settingsDir: dir, credentials: createFakeCredentials() });
    expect((await store.load()).notice).toMatch(/settings\.bad\.json/);
    expect((await store.save({ settings: clone(CHANGED) as never })).ok).toBe(true);
    expect(readFileSync(join(dir, "settings.bad.json"), "utf8")).toBe("{not json");
  });

  it("a bad file that could not even be moved aside (rename fails) is also read-only: the Save does not overwrite it", async () => {
    const dir = tmpDir();
    const file = join(dir, "settings.json");
    writeFileSync(file, "{not json");
    const fs = new Proxy(nodeFs, {
      get(t, prop, recv) {
        const v = Reflect.get(t, prop, recv) as unknown;
        if (prop !== "renameSync" || typeof v !== "function") return v;
        return (from: string, to: string) => {
          if (/settings\.json$/.test(from) && /settings\.bad/.test(to)) throw Object.assign(new Error("EACCES: no"), { code: "EACCES" });
          return (v as (a: string, b: string) => void).call(t, from, to);
        };
      },
    });
    const store = createSettingsStore({ fs, settingsDir: dir, credentials: createFakeCredentials() });
    await store.load();
    expect((await store.save({ settings: clone(CHANGED) as never })).ok, "the damaged file is the user's until it has been kept").toBe(false);
    expect(readFileSync(file, "utf8")).toBe("{not json");
  });
});

/** A credential store that holds a key it can no longer decrypt: get always rejects, set replaces, delete removes. */
function undecryptable(initial = true) {
  let has = initial;
  const calls: string[] = [];
  const store: CredentialStore & { has(): boolean; value(): string | null; calls: string[] } = {
    calls,
    has: () => has,
    value: () => (has ? null : lastSet),
    async get() {
      calls.push("get");
      if (has) throw new Error("The stored credential could not be decrypted.");
      return lastSet;
    },
    async set(_a, secret) {
      calls.push("set");
      has = false;
      lastSet = secret;
    },
    async delete() {
      calls.push("delete");
      has = false;
      lastSet = null;
    },
  };
  let lastSet: string | null = null;
  return store;
}

describe("should-fix 3: an undecryptable key never blocks replacing or removing it (store level)", () => {
  it("replace: a new key is stored although the old one cannot be read; the answer says a key is set", async () => {
    const dir = tmpDir();
    const credentials = undecryptable();
    const store = createSettingsStore({ fs: nodeFs, settingsDir: dir, credentials });
    expect(await store.load(), "load does not throw on an unreadable key").toMatchObject({ settings: DEFAULTS });
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: OTHER_CLAUDE_KEY });
    expect(r).toEqual({ ok: true, settings: CHANGED, claudeKeySet: true });
    expect(credentials.calls).toContain("set");
    expect(await credentials.get("claude-api-key")).toBe(OTHER_CLAUDE_KEY);
    expect(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"))).toEqual(CHANGED);
  });

  it("remove: claudeKey null removes it although it cannot be read; the answer says no key is set", async () => {
    const credentials = undecryptable();
    const store = createSettingsStore({ fs: nodeFs, settingsDir: tmpDir(), credentials });
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: null });
    expect(r).toEqual({ ok: true, settings: CHANGED, claudeKeySet: false });
    expect(credentials.calls, "remove always asks the store to delete").toContain("delete");
    expect(await credentials.get("claude-api-key")).toBeNull();
  });

  it("a remove of an unreadable key still goes through when the store's own get throws a different message, and no message carries a key", async () => {
    const credentials = createFakeCredentials({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    credentials.failNext("get", `decrypt failed for ${FAKE_CLAUDE_KEY}`);
    const store = createSettingsStore({ fs: nodeFs, settingsDir: tmpDir(), credentials });
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: null });
    expect(r.ok).toBe(true);
    expect(credentials.dump()).toEqual({});
    expect(JSON.stringify(r)).not.toContain(FAKE_CLAUDE_KEY);
  });
});

/** A fake of Electron's safeStorage: "encrypts" with a prefix; a blob without the prefix cannot be decrypted (another OS account's blob). */
const fakeSafeStorage = (): SafeStorageLike => ({
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => "gnome_libsecret",
  encryptString: (s) => Buffer.from(`ENC1:${s.split("").reverse().join("")}`),
  decryptString: (b) => {
    const t = b.toString("utf8");
    if (!t.startsWith("ENC1:")) throw new Error("Error while decrypting the ciphertext provided to safeStorage.decryptString.");
    return t.slice(5).split("").reverse().join("");
  },
});
const blobFile = (dir: string) => join(dir, "credentials.bin");
const parsed = (dir: string) => JSON.parse(readFileSync(blobFile(dir), "utf8")) as Record<string, string>;
const REAL_LOOKING = (dir: string) => createSettingsStore({ fs: nodeFs, settingsDir: dir, credentials: createSafeStorageCredentials({ fs: nodeFs, settingsDir: dir, safeStorage: fakeSafeStorage() }) });

describe("should-fix 3: the real store's blobs (safeStorage over credentials.bin) can always be replaced or removed", () => {
  const seed = (dir: string, content: string) => writeFileSync(blobFile(dir), content);
  const alien = JSON.stringify({ [CLAUDE_ACCOUNT]: Buffer.from("alien-blob-from-another-account").toString("base64") });

  it("an undecryptable blob: Save with a new key replaces it, and the new key is the one read back", async () => {
    const dir = tmpDir();
    seed(dir, alien);
    const store = REAL_LOOKING(dir);
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: OTHER_CLAUDE_KEY });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect((await store.load()).claudeKeySet).toBe(true);
    const creds = createSafeStorageCredentials({ fs: nodeFs, settingsDir: dir, safeStorage: fakeSafeStorage() });
    expect(await creds.get(CLAUDE_ACCOUNT)).toBe(OTHER_CLAUDE_KEY);
    expect(filesHolding(dir, OTHER_CLAUDE_KEY), "the key is never in a file in plain text, base64 or hex").toEqual([]);
  });

  it("an undecryptable blob: Remove key deletes it; nothing is stored afterwards", async () => {
    const dir = tmpDir();
    seed(dir, alien);
    const store = REAL_LOOKING(dir);
    const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: null });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect((await store.load()).claudeKeySet).toBe(false);
    if (existsSync(blobFile(dir))) expect(parsed(dir)[CLAUDE_ACCOUNT]).toBeUndefined();
  });

  for (const [what, junk] of [["not JSON", "{not json"], ["empty", ""], ["a JSON array", "[1,2]"]] as const) {
    it(`a damaged credentials.bin (${what}): Save with a new key overwrites it with a valid file holding that key`, async () => {
      const dir = tmpDir();
      seed(dir, junk);
      const store = REAL_LOOKING(dir);
      const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: OTHER_CLAUDE_KEY });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      expect(Object.keys(parsed(dir))).toEqual([CLAUDE_ACCOUNT]);
      const creds = createSafeStorageCredentials({ fs: nodeFs, settingsDir: dir, safeStorage: fakeSafeStorage() });
      expect(await creds.get(CLAUDE_ACCOUNT)).toBe(OTHER_CLAUDE_KEY);
    });

    it(`a damaged credentials.bin (${what}): Remove key succeeds and leaves no damaged file behind`, async () => {
      const dir = tmpDir();
      seed(dir, junk);
      const store = REAL_LOOKING(dir);
      const r = await store.save({ settings: clone(CHANGED) as never, claudeKey: null });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      expect((await store.load()).claudeKeySet).toBe(false);
      if (existsSync(blobFile(dir))) expect(parsed(dir)).toEqual({});
    });
  }

  it("a Save that does not touch the key (no claudeKey) still works with a damaged credentials.bin", async () => {
    const dir = tmpDir();
    seed(dir, "{not json");
    const r = await REAL_LOOKING(dir).save({ settings: clone(CHANGED) as never });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
});
