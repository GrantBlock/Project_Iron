// @vitest-environment node
// T9 (Lydia, written before the code): retention of Local captures (START.md D6, ticket T9 item 2) and the `retentionDays` setting.
//
// Contract for Hrongar (Coder), src/native/retention.ts (export from src/native/index.ts too); all Node modules are passed in:
//   DAY_MS = 86_400_000; DEFAULT_RETENTION_DAYS = 7; validRetentionDays(v): number | null  (a whole number 1-365, or digits "30"; else null)
//   pruneCaptures({ fs, path, capturesDir, now, retentionDays, pinnedPaths }): string[]
//     fs   = { readdirSync(dir): string[]; lstatSync(p): { isFile(): boolean; isSymbolicLink(): boolean; isDirectory(): boolean; mtimeMs: number };
//              unlinkSync(p): void }                    (node:fs shapes; lstat, never stat: a symlink is never followed)
//     path = { join, resolve }                         now = () => Date        pinnedPaths = Iterable<string> (array or Set)
//     Looks only at the direct entries of capturesDir. An entry is deleted when ALL hold: lstat says a regular file (not a symlink, not
//     a folder); its name ends in .png (any case); now() - mtimeMs is MORE than retentionDays * DAY_MS (exactly N days is kept);
//     its full path (path.join(capturesDir, name)) is not in pinnedPaths (compared after path.resolve on both sides).
//     Returns the full paths deleted (path.join(capturesDir, name)), in readdir order. Never throws: a missing capturesDir (readdir
//     fails) = []; an entry whose lstat or unlink fails is skipped (not in the result) and the rest go on. Never recurses into folders,
//     never touches anything outside capturesDir (other .png files beside it, the thread files, a pinned file).
//     retentionDays that is not valid (undefined, NaN, 0, -1, 1.5, 366, "7", Infinity) deletes NOTHING and returns [] (A: never delete on doubt).
//   scheduleRetention(run: () => void, timers = { setInterval, clearInterval }): { stop(): void }
//     calls run() once at once (on start), then every DAY_MS (24 h) until stop(); a run that throws does not stop the schedule.
//   main.cjs wires it: run = () => pruneCaptures({ ..., retentionDays: settings.get().retentionDays, pinnedPaths: threads.pinnedPaths() }).
//   Settings: FragSettings.retentionDays: number, default 7 (DEFAULT_SETTINGS), kept by readSettings/save. ISSUES 21 (Planner: data safety):
//     - readSettings(raw) is a pure reader with no stored value to keep: the key absent, or a value that is not valid (non-number,
//       non-integer, < 1, > 365), reads as 7; digits as text ("30") read as 30 (like the port). So a settings.json that is corrupt, lacks
//       the key, or holds an invalid value reads as 7 from get().
//     - store.save(value) NEVER turns a present but invalid retentionDays into 7: it keeps the value stored in settings.json (get())
//       and writes that (a user with 90 keeps 90). A save without the key also keeps the stored value (row 19). With nothing stored: 7.
import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { createSettings, DEFAULT_SETTINGS, readSettings } from "./settings";
import { DAY_MS, DEFAULT_RETENTION_DAYS, pruneCaptures, scheduleRetention, validRetentionDays } from "./retention";
import { mkdtempSync, readFileSync } from "node:fs";
import * as nodeFs from "node:fs";
import { tmpdir } from "node:os";

const CAP = "/ud/Local/captures";
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const ago = (days: number) => NOW - days * DAY_MS;

type Entry = { kind: "file" | "symlink" | "dir"; mtimeMs: number };
function fakeFs(entries: Record<string, Entry>, opts: { unlinkFails?: string[]; lstatFails?: string[] } = {}) {
  const deleted: string[] = [];
  const fs = {
    readdirSync: (dir: string) => {
      if (dir !== CAP) throw new Error(`ENOENT ${dir}`);
      return Object.keys(entries).filter((k) => !k.includes("/"));
    },
    lstatSync: (p: string) => {
      const name = p.slice(CAP.length + 1);
      if (opts.lstatFails?.includes(name)) throw new Error("EPERM");
      const e = entries[name];
      if (!e) throw new Error(`ENOENT ${p}`);
      return { isFile: () => e.kind === "file", isSymbolicLink: () => e.kind === "symlink", isDirectory: () => e.kind === "dir", mtimeMs: e.mtimeMs };
    },
    unlinkSync: (p: string) => {
      if (opts.unlinkFails?.some((n) => p.endsWith(n))) throw new Error("EBUSY");
      deleted.push(p);
    },
  };
  return { fs, deleted };
}
const run = (entries: Record<string, Entry>, over: Record<string, unknown> = {}, fsOpts = {}) => {
  const f = fakeFs(entries, fsOpts);
  const result = pruneCaptures({ fs: f.fs, path: path.posix, capturesDir: CAP, now: () => new Date(NOW), retentionDays: 7, pinnedPaths: [], ...over } as Parameters<typeof pruneCaptures>[0]);
  return { result, deleted: f.deleted };
};
const file = (days: number): Entry => ({ kind: "file", mtimeMs: ago(days) });

describe("pruneCaptures", () => {
  it("deletes old .png files and keeps newer ones; exactly 7 days old is kept; returns the full paths deleted", () => {
    const { result, deleted } = run({ "old.png": file(8), "older.PNG": file(30), "new.png": file(1), "edge.png": file(7), "just-over.png": { kind: "file", mtimeMs: ago(7) - 1 } });
    expect(result).toEqual([`${CAP}/old.png`, `${CAP}/older.PNG`, `${CAP}/just-over.png`]);
    expect(deleted).toEqual(result);
  });

  it("uses the days it is given (1 and 365)", () => {
    expect(run({ "a.png": file(2), "b.png": file(0.5) }, { retentionDays: 1 }).result).toEqual([`${CAP}/a.png`]);
    expect(run({ "a.png": file(300), "b.png": file(366) }, { retentionDays: 365 }).result).toEqual([`${CAP}/b.png`]);
  });

  it("never deletes a pinned file, however old (array or Set; compared as resolved paths)", () => {
    const entries = { "pinned.png": file(100), "loose.png": file(100) };
    expect(run(entries, { pinnedPaths: [`${CAP}/pinned.png`] }).result).toEqual([`${CAP}/loose.png`]);
    expect(run(entries, { pinnedPaths: new Set([`${CAP}/sub/../pinned.png`]) }).result).toEqual([`${CAP}/loose.png`]);
    expect(run(entries, { pinnedPaths: [`${CAP}/pinned.png`, `${CAP}/loose.png`, 5, null] }).result).toEqual([]);
  });

  it("never follows a symlink and never removes a folder; ignores non-PNG files", () => {
    const { result, deleted } = run({
      "link.png": { kind: "symlink", mtimeMs: ago(90) },
      "sub": { kind: "dir", mtimeMs: ago(90) },
      "folder.png": { kind: "dir", mtimeMs: ago(90) },
      "notes.txt": file(90),
      "photo.jpg": file(90),
      "noext": file(90),
      "gone.png": file(90),
    });
    expect(result).toEqual([`${CAP}/gone.png`]);
    expect(deleted).toEqual([`${CAP}/gone.png`]);
  });

  it("touches nothing outside capturesDir (a sibling folder's .png and the threads stay; only direct entries are read)", () => {
    const f = fakeFs({ "a.png": file(50) });
    const outside = vi.spyOn(f.fs, "readdirSync");
    const result = pruneCaptures({ fs: f.fs, path: path.posix, capturesDir: CAP, now: () => new Date(NOW), retentionDays: 7, pinnedPaths: [] });
    expect(result).toEqual([`${CAP}/a.png`]);
    expect(outside.mock.calls.map((c) => c[0])).toEqual([CAP]);
    expect(f.deleted.every((p) => p.startsWith(`${CAP}/`))).toBe(true);
  });

  it("a missing captures folder is not an error; a failing lstat or unlink skips that file only", () => {
    const f = fakeFs({});
    expect(pruneCaptures({ fs: f.fs, path: path.posix, capturesDir: "/nowhere", now: () => new Date(NOW), retentionDays: 7, pinnedPaths: [] })).toEqual([]);
    const r = run({ "a.png": file(9), "b.png": file(9), "c.png": file(9) }, {}, { unlinkFails: ["a.png"], lstatFails: ["b.png"] });
    expect(r.result).toEqual([`${CAP}/c.png`]);
  });

  it("a bad retentionDays deletes nothing", () => {
    const entries = { "a.png": file(500) };
    for (const bad of [undefined, NaN, 0, -1, 1.5, 366, "7", Infinity, null, {}]) expect(run(entries, { retentionDays: bad })).toEqual({ result: [], deleted: [] });
  });

  it("validRetentionDays: whole numbers 1-365 (or their digits); anything else is null", () => {
    expect(DEFAULT_RETENTION_DAYS).toBe(7);
    expect([1, 7, 365, "30", " 14 "].map(validRetentionDays)).toEqual([1, 7, 365, 30, 14]);
    expect([0, 366, -3, 2.5, "x", "", NaN, null, undefined, true].map(validRetentionDays)).toEqual(Array(10).fill(null));
  });
});

describe("scheduleRetention (fake clock)", () => {
  it("runs at once, then every 24 hours, until stopped; a throwing run does not stop it", () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const job = vi.fn(() => {
        if (++n === 2) throw new Error("boom");
      });
      const timers = { setInterval: globalThis.setInterval.bind(globalThis), clearInterval: globalThis.clearInterval.bind(globalThis) };
      const s = scheduleRetention(job, timers);
      expect(job).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(DAY_MS - 1);
      expect(job).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(job).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(DAY_MS);
      expect(job).toHaveBeenCalledTimes(3);
      s.stop();
      vi.advanceTimersByTime(3 * DAY_MS);
      expect(job).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Settings retentionDays", () => {
  it("defaults to 7, is part of DEFAULT_SETTINGS and of every read", () => {
    expect(DEFAULT_SETTINGS.retentionDays).toBe(7);
    expect(readSettings({ mode: "connected" }).retentionDays).toBe(7);
    expect(readSettings(null).retentionDays).toBe(7);
  });

  it("keeps a valid value, reads digits, and gives 7 for anything bad or out of range", () => {
    expect(readSettings({ retentionDays: 30 }).retentionDays).toBe(30);
    expect(readSettings({ retentionDays: "14" }).retentionDays).toBe(14);
    expect([0, 366, -1, 2.5, "x", null, {}, NaN].map((v) => readSettings({ retentionDays: v }).retentionDays)).toEqual(Array(8).fill(7));
  });

  it("save writes it to settings.json and get reads it back", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "frag-t9-"));
    const store = createSettings({ fs: nodeFs, path, userData: () => dir });
    expect(store.save({ mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 45 }).retentionDays).toBe(45);
    expect(JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")).retentionDays).toBe(45);
    expect(store.get().retentionDays).toBe(45);
    // ISSUES 21: a present but invalid value keeps the stored one, never 7
    for (const bad of [9999, 0, -1, 2.5, "x", null, {}, NaN]) expect(store.save({ mode: "host", retentionDays: bad }).retentionDays).toBe(45);
    expect(store.get().retentionDays).toBe(45);
    expect(JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")).retentionDays).toBe(45);
    expect(store.save({ mode: "host" }).retentionDays).toBe(45);
  });

  it("save with an invalid retentionDays and nothing stored gives 7", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "frag-t9-"));
    const store = createSettings({ fs: nodeFs, path, userData: () => dir });
    expect(store.save({ mode: "host", retentionDays: 9999 }).retentionDays).toBe(7);
  });

  it("a stored settings.json with an invalid retentionDays reads as 7 (the pure reader); one with 90 keeps 90", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "frag-t9-"));
    const store = createSettings({ fs: nodeFs, path, userData: () => dir });
    nodeFs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ mode: "host", retentionDays: 90 }), "utf8");
    expect(store.get().retentionDays).toBe(90);
    nodeFs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ mode: "host", retentionDays: 9999 }), "utf8");
    expect(store.get().retentionDays).toBe(7);
  });
});
