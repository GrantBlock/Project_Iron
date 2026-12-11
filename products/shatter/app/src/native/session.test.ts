// T2 (Hrongar): the shared session model.
import { describe, expect, it } from "vitest";
import { buildSession, defaultName, isSafeSlug, patchSession, sortForList, uniqueSlug, type Session } from "./session";

const T = Date.UTC(2026, 11, 11, 9);
const s = (name: string, ago: number, pinned = false): Session => ({ ...buildSession({ name, pinned }, "x", T - ago, name), slug: "x" });

describe("session model", () => {
  it("buildSession fills the defaults and checks the input", () => {
    expect(buildSession({ name: " A " }, "a", T, "id1")).toEqual({ id: "id1", name: "A", slug: "a", state: "wip", tags: [], pinned: false, lastActivity: new Date(T).toISOString(), nodes: [], connections: [], shortcuts: [], shatterFile: "a/session.json" });
    expect(() => buildSession({ name: "" }, "a", T)).toThrow(/name/);
    expect(() => buildSession({ name: "x", state: "done" }, "a", T)).toThrow(/state/);
  });

  it("patchSession keeps id and slug and always moves lastActivity forward", () => {
    const a = buildSession({ name: "A" }, "a", T, "id1");
    const b = patchSession(a, { name: "B", tags: ["t"] }, T - 5000);
    expect(b).toMatchObject({ id: "id1", slug: "a", name: "B", tags: ["t"] });
    expect(Date.parse(b.lastActivity)).toBeGreaterThan(T);
    expect(() => patchSession(a, { pinned: "yes" }, T)).toThrow(/pinned/);
  });

  it("list order: pinned first, then newest first", () => {
    const list = [s("old", 3000), s("new", 1000), s("pinned-old", 5000, true)];
    expect(sortForList(list).map((x) => x.name)).toEqual(["pinned-old", "new", "old"]);
  });

  it("default names and unique slugs", () => {
    expect(defaultName([])).toBe("Session 1");
    expect(defaultName([{ name: "Session 2" }])).toBe("Session 3");
    expect(defaultName([{ name: "x" }, { name: "Session 2" }])).toBe("Session 3");
    expect(uniqueSlug("a", (x) => ["a", "a-2"].includes(x))).toBe("a-3");
    expect(isSafeSlug("a".repeat(81))).toBe(false);
  });
});
