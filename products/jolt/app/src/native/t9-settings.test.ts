// SPDX-License-Identifier: AGPL-3.0-only
// T9 (Lydia, written before the code): settings.json never persists a secret field, drops unknown fields, clamps and falls back.
// Contract: test/T9-CONTRACT.md section 4. The Coder's own tests are in settings.test.ts / native.test.ts; this file is Lydia's.
// Secret-shaped values are built from fragments so no real-key shape is a literal in the repo.
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, FILE_NAME, createSettings, readSettings, type SettingsFs } from "./settings";

const fragKey = ["g", "hp_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("");
const awsKey = ["AK", "IA", "T9SYNTH0123456789".slice(0, 12), "AB"].join("");
const pem = ["-".repeat(5), "BEGIN ", "PRIVATE KEY", "-".repeat(5)].join("");
const code = "T9QX-7MWN";

function memFs(files: Record<string, string> = {}) {
  const store = new Map(Object.entries(files));
  const fs: SettingsFs = {
    existsSync: (p) => store.has(p),
    readFileSync: (p) => {
      const v = store.get(p);
      if (v === undefined) throw new Error("ENOENT");
      return v;
    },
    writeFileSync: (p, d) => void store.set(p, d),
    mkdirSync: () => undefined,
  };
  return { fs, store };
}
const path = { join: (...p: string[]) => p.join("/") };
const FILE = `/ud/${FILE_NAME}`;
const make = (files?: Record<string, string>) => {
  const m = memFs(files);
  return { ...m, settings: createSettings({ fs: m.fs, path, userData: () => "/ud" }) };
};

describe("fields and defaults", () => {
  it("the defaults are exactly agentAddress, historyMax, maxMb", () => {
    expect(DEFAULT_SETTINGS).toEqual({ agentAddress: "127.0.0.1:3800", historyMax: 10, maxMb: 250 });
    expect(Object.keys(DEFAULT_SETTINGS)).toEqual(["agentAddress", "historyMax", "maxMb"]);
  });
  it("readSettings keeps valid fields and clamps numbers", () => {
    expect(readSettings({ agentAddress: "localhost:3801", historyMax: 7, maxMb: 120 })).toEqual({ agentAddress: "localhost:3801", historyMax: 7, maxMb: 120 });
    expect(readSettings({ historyMax: 99, maxMb: 9 })).toEqual({ ...DEFAULT_SETTINGS, historyMax: 15, maxMb: 50 });
    expect(readSettings({ historyMax: 7.6, maxMb: 300 })).toEqual({ ...DEFAULT_SETTINGS, historyMax: 8, maxMb: 250 });
    expect(readSettings({ historyMax: 2 })).toEqual({ ...DEFAULT_SETTINGS, historyMax: 5 });
  });
  it("a field of the wrong type or a bad address gets its default", () => {
    expect(readSettings({ historyMax: "7", maxMb: null, agentAddress: 3800 })).toEqual(DEFAULT_SETTINGS);
    expect(readSettings({ historyMax: Number.NaN, maxMb: {} })).toEqual(DEFAULT_SETTINGS);
    for (const bad of ["192.168.1.5:3800", "example.com:3800", "http://127.0.0.1:3800", "127.0.0.1:99999", "", "127.0.0.1"]) {
      expect(readSettings({ agentAddress: bad, historyMax: 8 })).toEqual({ ...DEFAULT_SETTINGS, historyMax: 8 });
    }
  });
  it("anything that is not an object reads as the defaults", () => {
    for (const raw of [null, undefined, 5, "x", [], [1, 2], true]) expect(readSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });
});

describe("secrets and unknown fields are never kept", () => {
  const hostile = {
    agentAddress: "127.0.0.1:3801",
    historyMax: 9,
    maxMb: 100,
    code,
    enrolmentCode: code,
    token: fragKey,
    appToken: fragKey,
    deviceKey: awsKey,
    privateKey: pem,
    password: "t9-synthetic-password",
    denylist: ["x.exe"],
    nested: { code, token: fragKey },
    __proto__: { polluted: true },
  };
  it("readSettings returns exactly the three known keys", () => {
    const s = readSettings(hostile);
    expect(Object.keys(s).sort()).toEqual(["agentAddress", "historyMax", "maxMb"]);
    expect(s).toEqual({ agentAddress: "127.0.0.1:3801", historyMax: 9, maxMb: 100 });
    const json = JSON.stringify(s);
    for (const secret of [code, fragKey, awsKey, pem, "t9-synthetic-password"]) expect(json).not.toContain(secret);
  });
  it("save() writes only the known keys, and returns them", () => {
    const { settings, store } = make();
    const saved = settings.save(hostile);
    expect(saved).toEqual({ agentAddress: "127.0.0.1:3801", historyMax: 9, maxMb: 100 });
    const text = store.get(FILE)!;
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["agentAddress", "historyMax", "maxMb"]);
    for (const secret of [code, fragKey, awsKey, pem, "t9-synthetic-password", "polluted", "denylist"]) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/[A-Za-z0-9+/_=-]{32,}/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it("a file that already holds secret fields is read without them and rewritten clean on the next save", () => {
    const dirty = JSON.stringify({ ...DEFAULT_SETTINGS, historyMax: 6, token: fragKey, code });
    const { settings, store } = make({ [FILE]: dirty });
    expect(settings.get()).toEqual({ ...DEFAULT_SETTINGS, historyMax: 6 });
    settings.save({ ...settings.get(), maxMb: 80 });
    expect(store.get(FILE)).not.toContain(fragKey);
    expect(store.get(FILE)).not.toContain(code);
  });
  it("save() refuses a value that is not an object and writes nothing", () => {
    const { settings, store } = make();
    for (const bad of [null, undefined, 5, "x", [1]]) expect(() => settings.save(bad)).toThrow();
    expect(store.has(FILE)).toBe(false);
  });
});

describe("the file", () => {
  it("a missing file is written with the defaults", () => {
    const { settings, store } = make();
    expect(settings.get()).toEqual(DEFAULT_SETTINGS);
    expect(JSON.parse(store.get(FILE)!)).toEqual(DEFAULT_SETTINGS);
  });
  it("values round-trip through save() and a new store (a restart)", () => {
    const first = make();
    first.settings.save({ agentAddress: "localhost:3802", historyMax: 6, maxMb: 75 });
    const second = make({ [FILE]: first.store.get(FILE)! });
    expect(second.settings.get()).toEqual({ agentAddress: "localhost:3802", historyMax: 6, maxMb: 75 });
  });
  it("a corrupt file falls back to the defaults and is left as it is until the next save", () => {
    for (const bad of ["{ not json", "", "null", "[1,2]", "\u0000\u0000", '{"historyMax":']) {
      const { settings, store } = make({ [FILE]: bad });
      expect(settings.get()).toEqual(DEFAULT_SETTINGS);
      expect(store.get(FILE)).toBe(bad);
      settings.save({ historyMax: 8 });
      expect(JSON.parse(store.get(FILE)!)).toEqual({ ...DEFAULT_SETTINGS, historyMax: 8 });
    }
  });
  it("a file with out-of-range values is read clamped", () => {
    const { settings } = make({ [FILE]: JSON.stringify({ agentAddress: "10.0.0.5:3800", historyMax: 400, maxMb: 1 }) });
    expect(settings.get()).toEqual({ agentAddress: "127.0.0.1:3800", historyMax: 15, maxMb: 50 });
  });
  it("a failing write throws a message that names settings.json (save), and get() still answers", () => {
    const m = memFs();
    m.fs.writeFileSync = () => {
      throw new Error("EACCES");
    };
    const settings = createSettings({ fs: m.fs, path, userData: () => "/ud" });
    expect(settings.get()).toEqual(DEFAULT_SETTINGS);
    expect(() => settings.save({ historyMax: 8 })).toThrow(/settings\.json/);
  });
});
