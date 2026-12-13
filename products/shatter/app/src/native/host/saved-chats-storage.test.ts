// @vitest-environment node
// T10 acceptance (Lydia, written before the code): saved-chats.json on the host (D19), next to session.json and
// shortcuts.json: "stored on the host per session".
//
// What the app must provide (additions to `createStorage` in src/native/host/storage.ts, the T7 shortcuts pattern):
//   getSavedChats(id: string): SavedChat[] | null     null for an unknown id; [] for a new session; a bad or unreadable file (also
//                                                     a chatRef the model refuses, e.g. one written by another PC's sync) throws an
//                                                     Error naming "saved-chats.json" (SavedChatsSchema, src/native/savedChat.ts)
//   saveSavedChats(id: string, list: unknown): SavedChat[] | null
//                                                     null for an unknown id; validates; throws (naming "saved-chats.json") and writes
//                                                     nothing when bad; duplicate ids refused (message mentions "id"); writes
//                                                     <root>/<slug>/saved-chats.json as a JSON array (2-space indent, trailing
//                                                     newline); sets the session's lastActivity to now(); returns the list as saved.
//   The Export zip (T2) holds the saved saved-chats.json.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
function make() {
  const root = mkdtempSync(path.join(tmpdir(), "shatter-t10-"));
  dirs.push(root);
  mkdirSync(root, { recursive: true });
  let t = Date.UTC(2026, 11, 12, 9);
  return { root, st: createStorage({ fs, path, root, now: () => t }), tick: (ms: number) => (t += ms) };
}
const a = { id: "c1", label: "Pump HMI chat", kind: "claude-code", node: "pc-2", port: 5900, chatRef: "https://claude.ai/code/session_01AbCdEf", pinned: false, createdAt: "2026-12-12T08:00:00.000Z" };
const b = { id: "c2", label: "Agent", kind: "agent-chat", node: "pc-3", port: 5901, chatRef: "chat_9f3A-21", pinned: true, createdAt: "2026-12-12T08:05:00.000Z" };

describe("saved-chats.json", () => {
  it("is [] for a new session, unknown ids give null", () => {
    const { st } = make();
    const s = st.create({ name: "A" });
    expect(st.getSavedChats(s.id)).toEqual([]);
    expect(st.getSavedChats("nope")).toBeNull();
    expect(st.saveSavedChats("nope", [])).toBeNull();
  });

  it("saves and reads back in order, writes a pretty JSON array and moves lastActivity", () => {
    const { st, root, tick } = make();
    const s = st.create({ name: "A" });
    tick(5000);
    expect(st.saveSavedChats(s.id, [a, b])).toEqual([a, b]);
    expect(st.getSavedChats(s.id)).toEqual([a, b]);
    expect(readFileSync(path.join(root, s.slug, "saved-chats.json"), "utf8")).toBe(`${JSON.stringify([a, b], null, 2)}\n`);
    expect(Date.parse(st.get(s.id)!.lastActivity)).toBeGreaterThan(Date.parse(s.lastActivity));
  });

  it("chats are kept per session", () => {
    const { st } = make();
    const s1 = st.create({ name: "One" });
    const s2 = st.create({ name: "Two" });
    st.saveSavedChats(s1.id, [a]);
    expect(st.getSavedChats(s2.id)).toEqual([]);
  });

  it("refuses a bad list, an unsafe chatRef and duplicate ids, and keeps the old file", () => {
    const { st, root } = make();
    const s = st.create({ name: "A" });
    st.saveSavedChats(s.id, [a]);
    const before = readFileSync(path.join(root, s.slug, "saved-chats.json"), "utf8");
    expect(() => st.saveSavedChats(s.id, [{ ...a, port: 0 }])).toThrow(/saved-chats\.json/);
    expect(() => st.saveSavedChats(s.id, [{ ...a, chatRef: "https://evil.example/code/session_01" }])).toThrow(/saved-chats\.json/);
    expect(() => st.saveSavedChats(s.id, [{ ...a, chatRef: "calc.exe" }])).toThrow(/saved-chats\.json/);
    expect(() => st.saveSavedChats(s.id, "x")).toThrow(/saved-chats\.json/);
    expect(() => st.saveSavedChats(s.id, [a, { ...b, id: "c1" }])).toThrow(/id/);
    expect(readFileSync(path.join(root, s.slug, "saved-chats.json"), "utf8")).toBe(before);
  });

  it("a file written elsewhere (synced) with an unsafe chatRef or broken JSON throws when read", () => {
    const { st, root } = make();
    const s = st.create({ name: "A" });
    writeFileSync(path.join(root, s.slug, "saved-chats.json"), JSON.stringify([{ ...a, chatRef: "file:///C:/Windows/System32/calc.exe" }]));
    expect(() => st.getSavedChats(s.id)).toThrow(/saved-chats\.json/);
    writeFileSync(path.join(root, s.slug, "saved-chats.json"), "{ not json");
    expect(() => st.getSavedChats(s.id)).toThrow(/saved-chats\.json/);
  });

  it("the Export zip holds saved-chats.json", () => {
    const { st } = make();
    const s = st.create({ name: "A" });
    st.saveSavedChats(s.id, [a]);
    const zip = unzipSync(st.exportZip(s.id)!);
    const name = Object.keys(zip).find((n) => n.endsWith("saved-chats.json"));
    expect(name).toBeTruthy();
    expect(JSON.parse(strFromU8(zip[name!]))).toEqual([a]);
  });
});
