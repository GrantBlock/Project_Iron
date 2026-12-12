// T9 (Hrongar, Coder's test): openDocument's edges beyond Lydia's contract, and a Settings save without retentionDays.
// @vitest-environment node
import { describe, expect, it } from "vitest";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import * as nodeFs from "node:fs";
import { tmpdir } from "node:os";
import { createSettings } from "../native/settings";
import { addFile, addShot, firstSessions, markRemoved, newSession, openDocument, updateActive, updateTab, type Sessions } from "./session";

const REF = "file:notes.md:10";
const add = (s: Parameters<typeof addFile>[0]) => addFile(s, { fileName: "notes.md", doc: "markdown", text: "x", takenAt: "2026-12-20T10:00:00.000Z", size: 10 });
const withThread = (): Sessions => {
  const s = updateTab(firstSessions(), "session-1", (t) => ({ ...t, documentRef: REF, messages: [{ id: "m1", role: "grant", text: "q", at: 1 }] }));
  return newSession(s);
};

describe("openDocument (T9)", () => {
  it("a session with a shot but no message is kept; the thread's tab comes to the front with the document", () => {
    const s = updateActive(withThread(), (x) => addShot(x, { dataUrl: "data:,", path: "/ud/Local/captures/a.png", takenAt: "2026-12-20T10:00:00.000Z" }));
    const r = openDocument(s, REF, add);
    expect(r.tabs.map((t) => t.id)).toEqual(["session-1", "session-2"]);
    expect(r.active).toBe("session-1");
    expect(r.tabs[0].session.items.map((i) => i.name)).toEqual(["File · notes.md"]);
    expect(r.tabs[1].session.items).toHaveLength(1);
  });

  it("an adopted empty session's unsaved items go with it into the thread's tab", () => {
    const s = updateActive(withThread(), (x) => addFile(x, { fileName: "other.md", doc: "markdown", text: "y", takenAt: "t", size: 3 }));
    const r = openDocument(s, REF, add);
    expect(r.tabs.map((t) => t.id)).toEqual(["session-1"]);
    expect(r.tabs[0].session.items.map((i) => i.name)).toEqual(["File · other.md", "File · notes.md"]);
  });

  it("no ref or no match: the document goes into the session in front", () => {
    const r = openDocument(withThread(), "file:x.md:1", add);
    expect(r.active).toBe("session-2");
    expect(r.tabs[1].session.items).toHaveLength(1);
    expect(openDocument(withThread(), null, add).tabs[1].session.items).toHaveLength(1);
  });
});

describe("Settings save without retentionDays (T9, A)", () => {
  it("keeps the saved value", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "frag-t9c-"));
    const store = createSettings({ fs: nodeFs, path, userData: () => dir });
    store.save({ mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 30 });
    expect(store.save({ mode: "connected", port: 3611, host: "h", nettingHost: "", claudePath: "" }).retentionDays).toBe(30);
    expect(store.get().retentionDays).toBe(30);
  });
});

describe("review round 1", () => {
  it("openDocument never adopts into a Shared tab or one synced from another PC (item 2)", () => {
    for (const over of [{ scope: "shared" as const }, { key: "session-1:synced" }]) {
      const s = updateTab(withThread(), "session-1", (t) => ({ ...t, ...over }));
      const r = openDocument(s, REF, add);
      expect(r.tabs.map((t) => t.id)).toEqual(["session-1", "session-2"]);
      expect(r.active).toBe("session-2");
      expect(r.tabs[1].session.items).toHaveLength(1);
    }
  });

  it("markRemoved: a deleted shot becomes missing (no picture); an opened file loses its capture path (item 6)", () => {
    let s = updateActive(firstSessions(), (x) => addShot(x, { dataUrl: "data:,a", path: "/c/a.png", takenAt: "t" }));
    s = updateActive(s, (x) => ({ ...add(x), items: add(x).items.map((i) => (i.kind === "file" ? { ...i, path: "/c/view-1.png" } : i)) }));
    s = updateActive(s, (x) => addShot(x, { dataUrl: "data:,b", path: "/c/b.png", takenAt: "t" }));
    const r = markRemoved(s, ["/c/a.png", "/c/view-1.png"]);
    const items = r.tabs[0].session.items;
    expect(items.map((i) => [i.kind, i.path, !!i.missing, i.dataUrl])).toEqual([
      ["shot", "/c/a.png", true, ""],
      ["file", undefined, false, ""],
      ["shot", "/c/b.png", false, "data:,b"],
    ]);
    expect(markRemoved(s, [])).toBe(s);
  });
});
