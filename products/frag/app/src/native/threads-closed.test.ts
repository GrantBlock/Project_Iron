// @vitest-environment node
// T6 (Hrongar): closing a session tab ends the session (Grant 2026-12-11; Planner decision (A) 2026-12-12): the thread is kept on
// disk with `closed: true` and list() leaves it out, so it does not come back on the next start. Nothing is deleted.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { createThreads } from "./threads";

function setup() {
  const files = new Map<string, string>();
  const fs = {
    existsSync: (p: string) => files.has(p) || [...files.keys()].some((f) => f.startsWith(`${p}/`)),
    mkdirSync: () => undefined,
    writeFileSync: (p: string, d: string) => void files.set(p, d),
    readFileSync: (p: string) => {
      const v = files.get(p);
      if (v === undefined) throw new Error("ENOENT");
      return v;
    },
    readdirSync: (p: string) => [...new Set([...files.keys()].filter((f) => f.startsWith(`${p}/`)).map((f) => f.slice(p.length + 1).split("/")[0]))],
  };
  let t = 0;
  const store = createThreads({ fs, path: path.posix, userData: () => "/ud", ownerPc: () => "PC", now: () => new Date(Date.UTC(2026, 11, 12, 10, 0, t++)), readDataUrl: () => "data:image/png;base64,x" });
  return { files, store };
}
const thread = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id, scope: "local", current: null, shots: [], messages: [{ id: "m1", role: "grant", text: "q", at: 1 }], ...extra });
const file = (id: string) => `/ud/Local/threads/${id}/thread.json`;

describe("closed threads", () => {
  it("save keeps closed: true in the file; a thread that is not closed has no closed field", () => {
    const { files, store } = setup();
    expect(store.save(thread("session-1", { closed: true })).closed).toBe(true);
    expect(JSON.parse(files.get(file("session-1"))!).closed).toBe(true);
    expect("closed" in store.save(thread("session-2"))).toBe(false);
    expect("closed" in store.save(thread("session-3", { closed: "yes" }))).toBe(false);
  });

  it("list leaves closed threads out, and the file stays on disk", () => {
    const { files, store } = setup();
    store.save(thread("session-1"));
    store.save(thread("session-2"));
    store.save(thread("session-1", { closed: true }));
    expect(store.list().map((t) => t.id)).toEqual(["session-2"]);
    expect(files.has(file("session-1"))).toBe(true);
  });

  it("a new session that reuses a closed thread's id keeps the closed thread beside it", () => {
    const { files, store } = setup();
    store.save(thread("session-2", { closed: true, messages: [{ id: "old", role: "grant", text: "old question", at: 1 }] }));
    store.save(thread("session-2"));
    const kept = [...files.keys()].filter((f) => /\/session-2\/thread-closed-\d+\.json$/.test(f));
    expect(kept).toHaveLength(1);
    expect(JSON.parse(files.get(kept[0])!).messages[0].text).toBe("old question");
    expect(store.list().map((t) => t.messages[0].text)).toEqual(["q"]);
  });
});
