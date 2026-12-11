// The session model: shots and photos, the one shown.
import { describe, expect, it } from "vitest";
import { addPhoto, addShot, currentItem, emptySession, select } from "./session";

describe("session", () => {
  it("numbers shots, shows the newest, keeps them all", () => {
    let s = addShot(emptySession, { dataUrl: "a", path: "/a.png", takenAt: "2026-12-11T16:00:00Z" });
    s = addShot(s, { dataUrl: "b", takenAt: "2026-12-11T16:01:00Z" });
    expect(s.items.map((i) => i.name.split(" · ")[0])).toEqual(["Shot 1", "Shot 2"]);
    expect(currentItem(s)?.dataUrl).toBe("b");
  });

  it("photos are added for context, shown, and don't count as shots", () => {
    let s = addPhoto(emptySession, { dataUrl: "p", fileName: "panel.jpg", takenAt: "2026-12-11T16:00:00Z" });
    expect(currentItem(s)).toMatchObject({ kind: "photo", name: "Photo · panel.jpg" });
    s = addShot(s, { dataUrl: "a", takenAt: "2026-12-11T16:00:00Z" });
    expect(currentItem(s)?.name).toMatch(/^Shot 1 · /);
  });

  it("select shows another item; an unknown id changes nothing", () => {
    let s = addShot(emptySession, { dataUrl: "a", takenAt: "2026-12-11T16:00:00Z" });
    s = addShot(s, { dataUrl: "b", takenAt: "2026-12-11T16:01:00Z" });
    expect(currentItem(select(s, s.items[0].id))?.dataUrl).toBe("a");
    expect(select(s, "nope")).toBe(s);
  });
});
