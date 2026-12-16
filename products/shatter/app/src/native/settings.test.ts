// @vitest-environment node
// T1: settings.json in the user-data folder, with a real temp folder.
import * as fs from "node:fs";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSettings, DEFAULT_SETTINGS, FILE_NAME, readSettings, validPort } from "./settings";

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "shatter-settings-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("settings.json", () => {
  it("defaults: Shatter host on port 3600", () => {
    expect(DEFAULT_SETTINGS).toEqual({ mode: "host", port: 3600, host: "", saveLocation: "", headscaleUrl: "" });
  });

  it("a missing file is written with the defaults", () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => path.join(dir, "Shatter") });
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    expect(JSON.parse(readFileSync(path.join(dir, "Shatter", FILE_NAME), "utf8"))).toEqual(DEFAULT_SETTINGS);
  });

  it("save checks the value and writes it; get reads it back", () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => dir });
    expect(store.save({ mode: "connected", port: "3611", host: " [host-pc] ", extra: "dropped" })).toEqual({ mode: "connected", port: 3611, host: "[host-pc]", saveLocation: "", headscaleUrl: "" });
    expect(store.get()).toEqual({ mode: "connected", port: 3611, host: "[host-pc]", saveLocation: "", headscaleUrl: "" });
    expect(() => store.save("not settings")).toThrow(/could not save/);
  });

  it("a corrupt file reads as the defaults and is left as it is", () => {
    const dir = temp();
    writeFileSync(path.join(dir, FILE_NAME), "{not json", "utf8");
    const store = createSettings({ fs, path, userData: () => dir });
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    expect(readFileSync(path.join(dir, FILE_NAME), "utf8")).toBe("{not json");
  });

  it("a bad field falls back on its own", () => {
    expect(readSettings({ mode: "server", port: 99999, host: 3 })).toEqual(DEFAULT_SETTINGS);
    expect(readSettings({ mode: "connected" })).toEqual({ mode: "connected", port: 3600, host: "", saveLocation: "", headscaleUrl: "" });
    expect(readSettings([1, 2])).toEqual(DEFAULT_SETTINGS);
    expect([validPort(3600), validPort("80"), validPort(0), validPort(1.5), validPort("x")]).toEqual([3600, 80, null, null, null]);
  });

  it("T2: saveLocation is a trimmed string; \"\" (the default) means <home>/Shatter/sessions (A)", () => {
    expect(DEFAULT_SETTINGS.saveLocation).toBe("");
    expect(readSettings({ saveLocation: "  /data/shatter sessions  " }).saveLocation).toBe("/data/shatter sessions");
    expect(readSettings({ saveLocation: 5 }).saveLocation).toBe("");
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => dir });
    store.save({ mode: "host", port: 3600, host: "", saveLocation: "D:\\Shatter" });
    expect(store.get().saveLocation).toBe("D:\\Shatter");
  });

  it("a write that fails names the file and the fix", () => {
    const failing = { ...fs, existsSync: () => true, readFileSync: () => "{}", mkdirSync: () => undefined, writeFileSync: () => { throw new Error("EACCES"); } };
    const store = createSettings({ fs: failing, path, userData: () => "/nowhere" });
    expect(() => store.save(DEFAULT_SETTINGS)).toThrow(/settings\.json \(EACCES\).*save again/);
  });
});
