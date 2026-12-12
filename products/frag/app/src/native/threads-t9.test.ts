// @vitest-environment node
// T9 (Lydia, written before the code): thread.json carries `documentRef` and shots[].pinned; list() keeps shots whose file is gone;
// the store lists every pinned capture path for retention.
//
// Contract for Hrongar (Coder), src/native/threads.ts:
//   Thread.documentRef?: string   The document the thread belongs to (D7): "file:<file name>:<size in bytes>" for an opened file,
//     "page:<URL.href>" for an opened web page (A, built by session.ts `documentRefOf`). 1-1024 characters; anything else
//     (not a string, "", longer) is dropped on save. Saved in thread.json, returned by list(). A thread without one has no key.
//   ThreadShot.pinned?: true      saved only when true (a false / missing / other value leaves the key out).
//   ThreadShot.missing?: true     only in list(): the shot's file could not be read (retention deleted it, A). The shot STAYS in
//     `shots` (id, name, path, takenAt, pinned) with no dataUrl and `missing: true`; `current` may still point at it. Never written.
//   ThreadStore.pinnedPaths(): string[]   every pinned shot path (shots and localShots) of EVERY thread file in Local/threads/*/
//     (thread.json and thread-closed-*.json, closed threads included), without duplicates. Unreadable files are skipped.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { createThreads } from "./threads";

const USER = "/ud";
const CAPS = `${USER}/Local/captures`;
const file = (id: string) => `${USER}/Local/threads/${id}/thread.json`;

function setup(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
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
  const store = createThreads({ fs, path: path.posix, userData: () => USER, ownerPc: () => "PC", now: () => new Date("2026-12-20T10:00:00Z"), readDataUrl: (f) => (f.endsWith("gone.png") ? null : `data:image/png;base64,${path.posix.basename(f)}`) });
  return { files, store };
}
const shot = (n: number, extra: Record<string, unknown> = {}) => ({ id: `s${n}`, name: `Shot ${n}`, path: `${CAPS}/snap-${n}.png`, takenAt: "2026-12-20T09:00:00.000Z", ...extra });
const thread = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id, scope: "local", current: null, shots: [], messages: [], ...extra });

describe("documentRef", () => {
  it("is saved in thread.json and comes back from list()", () => {
    const { store, files } = setup();
    const saved = store.save(thread("session-1", { documentRef: "file:notes.md:61" }));
    expect(saved.documentRef).toBe("file:notes.md:61");
    expect(JSON.parse(files.get(file("session-1"))!).documentRef).toBe("file:notes.md:61");
    store.save(thread("session-2", { documentRef: "page:https://example.com/pump-manual" }));
    expect(store.list().map((t) => [t.id, t.documentRef])).toEqual([
      ["session-1", "file:notes.md:61"],
      ["session-2", "page:https://example.com/pump-manual"],
    ]);
  });

  it("a thread without a document has no documentRef key; a bad one is dropped", () => {
    const { store, files } = setup();
    store.save(thread("session-1"));
    expect("documentRef" in JSON.parse(files.get(file("session-1"))!)).toBe(false);
    for (const bad of ["", 5, null, {}, "x".repeat(1025)]) {
      const t = store.save(thread("session-1", { documentRef: bad }));
      expect("documentRef" in t).toBe(false);
    }
    expect(store.save(thread("session-1", { documentRef: "x".repeat(1024) })).documentRef).toHaveLength(1024);
  });
});

describe("pinned shots", () => {
  it("pinned: true is saved and listed; false or missing leaves no key", () => {
    const { store, files } = setup();
    store.save(thread("session-1", { shots: [shot(1, { pinned: true }), shot(2, { pinned: false }), shot(3), shot(4, { pinned: "yes" })] }));
    const raw = JSON.parse(files.get(file("session-1"))!);
    expect(raw.shots.map((s: Record<string, unknown>) => s.pinned)).toEqual([true, undefined, undefined, undefined]);
    expect("pinned" in raw.shots[1]).toBe(false);
    expect(store.list()[0].shots.map((s) => s.pinned)).toEqual([true, undefined, undefined, undefined]);
  });

  it("pinnedPaths lists every pinned capture of every thread, closed ones and localShots too, once each", () => {
    const { store, files } = setup();
    store.save(thread("session-1", { shots: [shot(1, { pinned: true }), shot(2)] }));
    store.save(thread("session-2", { closed: true, shots: [shot(3, { pinned: true })] }));
    store.save(thread("session-3", { scope: "shared", localShots: [shot(4, { pinned: true }), shot(1, { pinned: true })] }));
    files.set(`${USER}/Local/threads/session-1/thread-closed-20261220.json`, JSON.stringify(thread("session-1", { closed: true, shots: [shot(5, { pinned: true })] })));
    files.set(`${USER}/Local/threads/broken/thread.json`, "{not json");
    expect([...store.pinnedPaths()].sort()).toEqual([1, 3, 4, 5].map((n) => `${CAPS}/snap-${n}.png`));
  });

  it("pinnedPaths is empty without threads", () => {
    expect(setup().store.pinnedPaths()).toEqual([]);
  });
});

describe("shots whose file was pruned", () => {
  it("stay in the thread as missing (no dataUrl), keep their pin and path, and the thread still lists", () => {
    const { store } = setup();
    const gone = `${CAPS}/gone.png`;
    store.save(thread("session-1", { current: "s1", shots: [shot(1, { path: gone }), shot(2)], messages: [{ id: "m1", role: "grant", text: "q", at: 1, imagePath: gone, imageName: "Shot 1" }] }));
    const [t] = store.list();
    expect(t.shots).toEqual([
      { id: "s1", name: "Shot 1", path: gone, takenAt: "2026-12-20T09:00:00.000Z", missing: true },
      { ...shot(2), dataUrl: "data:image/png;base64,snap-2.png" },
    ]);
    expect(t.current).toBe("s1");
    expect(t.messages[0].image).toBeUndefined();
  });

  it("a saved thread never gets the `missing` flag in its file", () => {
    const { store, files } = setup();
    store.save(thread("session-1", { shots: [shot(1, { missing: true })] }));
    expect(files.get(file("session-1"))).not.toContain("missing");
  });
});
