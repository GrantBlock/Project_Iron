// @vitest-environment node
// T7 acceptance (Lydia, written before the code): shortcuts.json on the host (D19), next to session.json.
//
// What the app must provide (additions to `createStorage` in src/native/host/storage.ts; T2 already writes "[]"):
//   getShortcuts(id: string): Shortcut[] | null       null for an unknown id; [] for a new session; a bad or unreadable
//                                                     shortcuts.json throws an Error naming "shortcuts.json" (zod
//                                                     ShortcutsSchema, src/native/shortcut.ts)
//   saveShortcuts(id: string, list: unknown): Shortcut[] | null
//                                                     null for an unknown id; validates with ShortcutsSchema (throws,
//                                                     naming "shortcuts.json", and writes nothing when bad); duplicate
//                                                     ids refused (throws, message mentions "id"); writes
//                                                     <root>/<slug>/shortcuts.json as a JSON array (2-space indent, trailing
//                                                     newline); sets the session's lastActivity to now(); returns the list.
//   The Export zip (T2) holds the saved shortcuts.json.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { createStorage } from "./storage";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
function make(now = Date.UTC(2026, 11, 11, 9)) {
  const root = mkdtempSync(path.join(tmpdir(), "shatter-t7-"));
  dirs.push(root);
  mkdirSync(root, { recursive: true });
  let t = now;
  return { root, st: createStorage({ fs, path, root, now: () => t }), tick: (ms: number) => (t += ms) };
}
const web = { id: "w1", label: "HMI", type: "web", target: "http://pc-2:8080/", opensIn: "viewing-area" };
const folder = { id: "f1", label: "Docs", type: "folder", target: "/home/grant/docs", opensIn: "external" };

describe("shortcuts.json", () => {
  it("is [] for a new session, unknown ids give null", () => {
    const { st } = make();
    const s = st.create({ name: "A" });
    expect(st.getShortcuts(s.id)).toEqual([]);
    expect(st.getShortcuts("nope")).toBeNull();
    expect(st.saveShortcuts("nope", [])).toBeNull();
  });

  it("saves and reads back in order, writes a pretty JSON array and moves lastActivity", () => {
    const { st, root, tick } = make();
    const s = st.create({ name: "A" });
    tick(5000);
    expect(st.saveShortcuts(s.id, [web, folder])).toEqual([web, folder]);
    expect(st.getShortcuts(s.id)).toEqual([web, folder]);
    const raw = readFileSync(path.join(root, s.slug, "shortcuts.json"), "utf8");
    expect(raw).toBe(`${JSON.stringify([web, folder], null, 2)}\n`);
    expect(Date.parse(st.get(s.id)!.lastActivity)).toBeGreaterThan(Date.parse(s.lastActivity));
  });

  it("refuses a bad list and keeps the old file", () => {
    const { st, root } = make();
    const s = st.create({ name: "A" });
    st.saveShortcuts(s.id, [web]);
    expect(() => st.saveShortcuts(s.id, [{ ...web, type: "ftp" }])).toThrow(/shortcuts\.json/);
    expect(() => st.saveShortcuts(s.id, [web, { ...folder, id: "w1" }])).toThrow(/id/);
    expect(() => st.saveShortcuts(s.id, [{ ...web, extra: 1 }])).toThrow(/shortcuts\.json/);
    expect(JSON.parse(readFileSync(path.join(root, s.slug, "shortcuts.json"), "utf8"))).toEqual([web]);
  });

  it("a corrupt shortcuts.json throws a readable error; Export holds the saved list", () => {
    const { st, root } = make();
    const s = st.create({ name: "A" });
    st.saveShortcuts(s.id, [web]);
    const zip = unzipSync(st.exportZip(s.id)!);
    expect(JSON.parse(strFromU8(zip[`${s.slug}/shortcuts.json`]))).toEqual([web]);
    fs.writeFileSync(path.join(root, s.slug, "shortcuts.json"), "{nope");
    expect(() => st.getShortcuts(s.id)).toThrow(/shortcuts\.json/);
  });
});
