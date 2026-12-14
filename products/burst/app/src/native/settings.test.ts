// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { CHANNELS, parseFakeBanner, registerIpc, type IpcMainLike } from "./ipc";
import { loadSettings, saveSettings, type Settings } from "./settings";

const io = { fs, path };
const good: Settings = { version: 1, view: "month", lanes: "agent", scope: "local", filters: { hiddenAgents: ["lydia"], solo: null, hiddenKinds: [], hiddenDevices: ["cloud"], hiddenStatuses: ["failed"] } };

function withDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(path.join(tmpdir(), "burst-settings-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("settings.json (B06)", () => {
  it("round-trips valid settings and creates the folder", () => withDir((dir) => {
    const sub = path.join(dir, "Burst");
    expect(loadSettings(sub, io)).toBeNull();
    expect(saveSettings(sub, io, good)).toBe(true);
    expect(JSON.parse(readFileSync(path.join(sub, "settings.json"), "utf8"))).toEqual(good);
    expect(loadSettings(sub, io)).toEqual(good);
  }));

  it("rejects invalid values and ignores a broken file", () => withDir((dir) => {
    expect(saveSettings(dir, io, { ...good, view: "year" })).toBe(false);
    expect(saveSettings(dir, io, { ...good, filters: { ...good.filters, solo: 3 } })).toBe(false);
    writeFileSync(path.join(dir, "settings.json"), "{not json");
    expect(loadSettings(dir, io)).toBeNull();
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ ...good, scope: "everywhere" }));
    expect(loadSettings(dir, io)).toBeNull();
  }));

  it("IPC: only the app's page may read or write; invalid writes are refused", () => withDir((dir) => {
    const handlers = new Map<string, Parameters<IpcMainLike["handle"]>[1]>();
    const ipcMain: IpcMainLike = { handle: (c, fn) => void handlers.set(c, fn), removeHandler: (c) => void handlers.delete(c) };
    registerIpc({ ipcMain, version: "0", isAppUrl: (u) => !!u && u.startsWith("burst://app/"), settings: { dir, io } });
    const app = { senderFrame: { url: "burst://app/" } };
    const other = { senderFrame: { url: "https://example.invalid/" } };
    expect(handlers.get(CHANNELS.saveSettings)!(other, good)).toEqual({ ok: false, error: "forbidden" });
    expect(handlers.get(CHANNELS.settings)!(other)).toEqual({ ok: false, error: "forbidden" });
    expect(handlers.get(CHANNELS.saveSettings)!(app, { nope: 1 })).toEqual({ ok: false, error: "invalid settings" });
    expect(handlers.get(CHANNELS.saveSettings)!(app, good)).toEqual({ ok: true, value: true });
    expect(handlers.get(CHANNELS.settings)!(app)).toEqual({ ok: true, value: good });
  }));

  it("parses the fake's start-up line (e2e only)", () => {
    expect(parseFakeBanner("Burst fake Netting server on http://127.0.0.1:43123 (token: Bearer abc)\n")).toEqual({ url: "http://127.0.0.1:43123", token: "abc" });
    expect(parseFakeBanner("Burst fake Netting server on http://10.0.0.1:1 (token: Bearer abc)")).toBeNull();
  });
});
