// @vitest-environment node
// S1 acceptance (Lydia, written before the code): `headscaleUrl` in settings.json (per PC, user-data folder).
//   ShatterSettings gains headscaleUrl: string, default "". readSettings: a string that checkHeadscaleUrl accepts is kept
//   (trimmed); anything else (bad URL, not a string) reads as "". save() stores the checked value (a bad one becomes "").
import * as fs from "node:fs";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSettings, DEFAULT_SETTINGS, FILE_NAME, readSettings } from "./settings";

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "shatter-s1-settings-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const URL1 = "https://headscale.example.test";

describe("S1 settings: headscaleUrl", () => {
  it("is empty by default", () => {
    expect(DEFAULT_SETTINGS.headscaleUrl).toBe("");
    expect(readSettings({}).headscaleUrl).toBe("");
    expect(readSettings(null).headscaleUrl).toBe("");
  });

  it("readSettings keeps a valid URL (trimmed) and drops a bad one to empty without touching the other fields", () => {
    expect(readSettings({ headscaleUrl: `  ${URL1}  ` }).headscaleUrl).toBe(URL1);
    expect(readSettings({ headscaleUrl: "http://localhost:8080" }).headscaleUrl).toBe("http://localhost:8080");
    for (const bad of ["https://user:pw@headscale.example.test", "http://headscale.example.test", "ftp://headscale.example.test", "junk", "https://h.example.test/?a=b", 5, null, ["https://headscale.example.test"]]) {
      expect(readSettings({ mode: "connected", port: 3611, headscaleUrl: bad }), JSON.stringify(bad)).toEqual({ ...DEFAULT_SETTINGS, mode: "connected", port: 3611, headscaleUrl: "" });
    }
  });

  it("save writes it to settings.json and get reads it back (a restart)", () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => dir });
    const saved = store.save({ ...DEFAULT_SETTINGS, headscaleUrl: URL1 });
    expect(saved.headscaleUrl).toBe(URL1);
    expect(JSON.parse(readFileSync(path.join(dir, FILE_NAME), "utf8")).headscaleUrl).toBe(URL1);
    const again = createSettings({ fs, path, userData: () => dir });
    expect(again.get().headscaleUrl).toBe(URL1);
  });

  it("save with a bad value stores empty (the page blocks it, main never trusts it)", () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => dir });
    expect(store.save({ ...DEFAULT_SETTINGS, headscaleUrl: "https://user:pw@headscale.example.test" }).headscaleUrl).toBe("");
    expect(readFileSync(path.join(dir, FILE_NAME), "utf8")).not.toContain("user:pw");
  });

  it("a bad value on disk reads as empty and the other fields survive", () => {
    const dir = temp();
    writeFileSync(path.join(dir, FILE_NAME), JSON.stringify({ mode: "connected", port: 3611, host: "[host-pc]", saveLocation: "", headscaleUrl: "ftp://headscale.example.test" }), "utf8");
    const got = createSettings({ fs, path, userData: () => dir }).get();
    expect(got).toEqual({ mode: "connected", port: 3611, host: "[host-pc]", saveLocation: "", headscaleUrl: "" });
  });

  it("an old settings.json without the field reads as empty", () => {
    const dir = temp();
    writeFileSync(path.join(dir, FILE_NAME), JSON.stringify({ mode: "host", port: 3600, host: "", saveLocation: "" }), "utf8");
    expect(createSettings({ fs, path, userData: () => dir }).get().headscaleUrl).toBe("");
  });

  it("clearing it saves empty again", () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => dir });
    store.save({ ...DEFAULT_SETTINGS, headscaleUrl: URL1 });
    expect(store.save({ ...DEFAULT_SETTINGS, headscaleUrl: "" }).headscaleUrl).toBe("");
    expect(store.get().headscaleUrl).toBe("");
  });
});
