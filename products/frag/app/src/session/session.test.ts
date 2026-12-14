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

describe("sessions (the header tabs)", () => {
  it("opens with Session 1; + adds Session 2 in front; numbers are not reused", async () => {
    const { firstSessions, newSession, closeSession, activeSession, sessionTitle } = await import("./session");
    let s = firstSessions();
    expect(s.tabs.map(sessionTitle)).toEqual(["Session 1"]);
    s = newSession(s);
    expect(sessionTitle(activeSession(s))).toBe("Session 2");
    s = closeSession(s, "session-2");
    s = newSession(s);
    expect(s.tabs.map(sessionTitle)).toEqual(["Session 1", "Session 3"]);
  });

  it("each session keeps its own shots; closing the front one shows its neighbour; closing the last leaves a new empty one", async () => {
    const { firstSessions, newSession, closeSession, activeSession, updateActive, activateSession, sessionTitle } = await import("./session");
    let s = updateActive(firstSessions(), (x) => addShot(x, { dataUrl: "a", takenAt: "2026-12-11T16:00:00Z" }));
    s = newSession(s);
    expect(activeSession(s).session.items).toHaveLength(0);
    s = activateSession(s, "session-1");
    expect(activeSession(s).session.items).toHaveLength(1);
    s = closeSession(s, "session-1");
    expect(sessionTitle(activeSession(s))).toBe("Session 2");
    s = closeSession(s, "session-2");
    expect(s.tabs.map(sessionTitle)).toEqual(["Session 3"]);
  });
});
