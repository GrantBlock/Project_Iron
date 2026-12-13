// T2 (Hrongar): the window's session backends and the Sidebar's filters.
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { buildSession } from "../native/session";
import { applyEvent, browserBackend, pickBackend, readStored, sampleSessions, SESSIONS_KEY, zipOf } from "./sessions";
import { filterSessions, tagsOf } from "./Sidebar";

afterEach(() => localStorage.clear());

describe("session backends", () => {
  it("the browser keeps sessions in localStorage; a bad entry is dropped", async () => {
    const b = browserBackend();
    const a = await b.create({ name: "My Session" });
    expect(a.slug).toBe("my-session");
    expect((await b.create({ name: "My Session" })).slug).toBe("my-session-2");
    expect(readStored(localStorage.getItem(SESSIONS_KEY)).map((s) => s.id)).toContain(a.id);
    await b.update(a.id, { state: "usable" });
    expect((await browserBackend().list()).find((s) => s.id === a.id)!.state).toBe("usable");
    await b.remove(a.id);
    expect((await browserBackend().list()).some((s) => s.id === a.id)).toBe(false);
    expect(readStored('[{"id":1},"x"]')).toEqual([]);
    expect(readStored("{not json")).toEqual([]);
  });

  it("?sample gives sample sessions in memory only", async () => {
    const b = pickBackend("?sample", undefined);
    expect(b.kind).toBe("sample");
    const list = await b.list();
    expect(list.length).toBeGreaterThan(0);
    for (const s of list) expect(s.tags).toContain("sample");
    await b.create({ name: "x" });
    expect(localStorage.getItem(SESSIONS_KEY)).toBeNull();
    expect(sampleSessions().length).toBe(list.length);
    expect(pickBackend("", undefined).kind).toBe("browser");
  });

  it("the zip has the four entries; events apply by id", () => {
    const s = buildSession({ name: "Z" }, "z", Date.UTC(2026, 0, 1), "id-z");
    const files = unzipSync(zipOf(s));
    expect(Object.keys(files).filter((k) => k !== "z/").sort()).toEqual(["z/clips/", "z/session.json", "z/shortcuts.json", "z/summaries/"]);
    expect(JSON.parse(strFromU8(files["z/session.json"]))).toEqual(s);
    const newer = { ...s, name: "Z2", lastActivity: new Date(Date.UTC(2026, 0, 2)).toISOString() };
    expect(applyEvent([], { type: "session-created", session: s })).toEqual([s]);
    expect(applyEvent([s], { type: "session-changed", session: newer })).toEqual([newer]);
    expect(applyEvent([newer], { type: "session-changed", session: s })).toEqual([newer]);
    expect(applyEvent([s], { type: "session-removed", id: s.id })).toEqual([]);
  });

  it("Search and Tags filter the list", () => {
    const a = buildSession({ name: "Kitchen remodel", tags: ["home"] }, "a", 1, "a");
    const b = buildSession({ name: "Garden", tags: ["home", "out"] }, "b", 1, "b");
    expect(filterSessions([a, b], "KITCH", null)).toEqual([a]);
    expect(filterSessions([a, b], "", "out")).toEqual([b]);
    expect(tagsOf([a, b])).toEqual(["home", "out"]);
  });
});
