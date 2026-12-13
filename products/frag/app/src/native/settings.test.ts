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
  const d = mkdtempSync(path.join(tmpdir(), "frag-settings-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("settings.json", () => {
  it("defaults: Frag host on port 3700", () => {
    expect(DEFAULT_SETTINGS).toEqual({ mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 7 });
  });

  it("a missing file is written with the defaults", () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => path.join(dir, "Frag") });
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    expect(JSON.parse(readFileSync(path.join(dir, "Frag", FILE_NAME), "utf8"))).toEqual(DEFAULT_SETTINGS);
  });

  it("save checks the value and writes it; get reads it back", () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => dir });
    expect(store.save({ mode: "connected", port: "3611", host: " [host-pc] ", extra: "dropped" })).toEqual({ mode: "connected", port: 3611, host: "[host-pc]", nettingHost: "", claudePath: "", retentionDays: 7 });
    expect(store.get()).toEqual({ mode: "connected", port: 3611, host: "[host-pc]", nettingHost: "", claudePath: "", retentionDays: 7 });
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
    expect(readSettings({ mode: "connected" })).toEqual({ mode: "connected", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 7 });
    expect(readSettings([1, 2])).toEqual(DEFAULT_SETTINGS);
    expect([validPort(3700), validPort("80"), validPort(0), validPort(1.5), validPort("x")]).toEqual([3700, 80, null, null, null]);
  });

  it("a write that fails names the file and the fix", () => {
    const failing = { ...fs, existsSync: () => true, readFileSync: () => "{}", mkdirSync: () => undefined, writeFileSync: () => { throw new Error("EACCES"); } };
    const store = createSettings({ fs: failing, path, userData: () => "/nowhere" });
    expect(() => store.save(DEFAULT_SETTINGS)).toThrow(/settings\.json \(EACCES\).*save again/);
  });

  // T4 (Lydia): the Engine fields. The two tests below are new; the three expectations above were updated for them.
  it("T4: save persists nettingHost and claudePath (trimmed) and get reads them back; the file holds them", () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => dir });
    const saved = store.save({ mode: "host", port: 3700, host: "", nettingHost: " http://[netting-host]:8080 ", claudePath: " C:\\Tools\\claude.exe " });
    expect(saved).toEqual({ mode: "host", port: 3700, host: "", nettingHost: "http://[netting-host]:8080", claudePath: "C:\\Tools\\claude.exe", retentionDays: 7 });
    expect(store.get()).toEqual(saved);
    expect(JSON.parse(readFileSync(path.join(dir, FILE_NAME), "utf8"))).toMatchObject({ nettingHost: "http://[netting-host]:8080", claudePath: "C:\\Tools\\claude.exe" });
  });

  it("T4: nettingHost and claudePath default to empty, and a bad value (not text) falls back on its own", () => {
    expect(readSettings({ mode: "connected", port: 3611, host: "x" })).toMatchObject({ nettingHost: "", claudePath: "", retentionDays: 7 });
    expect(readSettings({ nettingHost: 5, claudePath: { a: 1 } })).toMatchObject({ nettingHost: "", claudePath: "", retentionDays: 7 });
    expect(readSettings({ nettingHost: "h".repeat(400) }).nettingHost).toHaveLength(255);
  });
});
