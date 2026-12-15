// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { statusBarText, syncPillText } from "../src/shell/statusBar";

// T14 acceptance (Lydia, before the code): the texts of the sync pill and the status bar as pure functions, `src/shell/statusBar.ts`; the e2e tests
// then check them on screen. Ticket: pill "No Netting host / Synced / Syncing / Offline, n queued / Conflict"; status bar "scope badge · library/path ·
// Saved HH:MM · word count; during sync "Syncing…"; offline "Offline, n queued"". T8 wording kept: "Conflict · n", "Sign in again" (ISSUES 55).
// Contract: test/T14-CONTRACT.md "Status bar and pill".
const snap = (state: string, queued = 0, conflicts = 0) => ({ state, queued, conflicts: Array.from({ length: conflicts }, (_, i) => ({ library: "l", path: `N${i}.md`, mineRev: "r1", theirsRev: "r2", theirsPC: "pc-2", detectedAt: "2026-12-14T10:00:00.000Z" })) }) as never;
const saved = new Date(2026, 11, 14, 9, 5, 0); // local time: 09:05

describe("syncPillText", () => {
  it("the five states", () => {
    expect(syncPillText(snap("no-host"))).toBe("No Netting host");
    expect(syncPillText(snap("online"))).toBe("Synced");
    expect(syncPillText(snap("syncing"))).toBe("Syncing");
    expect(syncPillText(snap("offline", 3))).toBe("Offline, 3 queued");
    expect(syncPillText(snap("conflict", 0, 1))).toBe("Conflict · 1");
  });
  it("offline with nothing queued is 'Offline'; with one it is 'Offline, 1 queued'", () => {
    expect(syncPillText(snap("offline", 0))).toBe("Offline");
    expect(syncPillText(snap("offline", 1))).toBe("Offline, 1 queued");
  });
  it("a conflict counts the open conflicts", () => {
    expect(syncPillText(snap("conflict", 2, 2))).toBe("Conflict · 2");
  });
  it("a refused token says 'Sign in again' instead of the offline text (T8, ISSUES 55)", () => {
    expect(syncPillText(snap("offline", 2), { signIn: true })).toBe("Sign in again");
    expect(syncPillText(snap("online"), { signIn: true })).toBe("Synced");
  });
});

describe("statusBarText", () => {
  const base = { scope: "shared", libraryName: "Plant", path: "Projects/Conveyor retrofit.md", savedAt: saved, words: 412, sync: snap("online") } as const;
  it("scope badge · library/path · Saved HH:MM · word count", () => {
    expect(statusBarText(base as never)).toBe("SHARED · Plant/Projects/Conveyor retrofit.md · Saved 09:05 · 412 words");
    expect(statusBarText({ ...base, scope: "local", libraryName: "Shop notes" } as never)).toBe("LOCAL · Shop notes/Projects/Conveyor retrofit.md · Saved 09:05 · 412 words");
  });
  it("a note not saved yet says so; no 'Saved' until a save has landed; one word is '1 word'", () => {
    expect(statusBarText({ ...base, path: null, savedAt: null, words: 1 } as never)).toBe("Not saved yet · 1 word");
    expect(statusBarText({ ...base, savedAt: null } as never)).toBe("SHARED · Plant/Projects/Conveyor retrofit.md · 412 words");
    expect(statusBarText({ ...base, words: 0 } as never)).toMatch(/0 words$/);
  });
  it("an error stays in the line, after the path (T5: a failed rename shows in the status bar)", () => {
    expect(statusBarText({ ...base, error: "Rename failed (exists)." } as never)).toBe("SHARED · Plant/Projects/Conveyor retrofit.md · Rename failed (exists). · Saved 09:05 · 412 words");
  });
  it("during a sync it ends with 'Syncing…', offline with 'Offline, n queued'; synced, conflict and no host add nothing", () => {
    expect(statusBarText({ ...base, sync: snap("syncing") } as never)).toBe("SHARED · Plant/Projects/Conveyor retrofit.md · Saved 09:05 · 412 words · Syncing…");
    expect(statusBarText({ ...base, sync: snap("offline", 2) } as never)).toBe("SHARED · Plant/Projects/Conveyor retrofit.md · Saved 09:05 · 412 words · Offline, 2 queued");
    expect(statusBarText({ ...base, sync: snap("offline", 0) } as never)).toMatch(/ · Offline$/);
    for (const s of [snap("online"), snap("no-host"), snap("conflict", 0, 1)]) expect(statusBarText({ ...base, sync: s } as never)).toBe("SHARED · Plant/Projects/Conveyor retrofit.md · Saved 09:05 · 412 words");
  });
  it("with no note open: 'No note open', and the sync part if there is one", () => {
    const none = { scope: null, libraryName: null, path: null, savedAt: null, words: null } as const;
    expect(statusBarText({ ...none, sync: snap("online") } as never)).toBe("No note open");
    expect(statusBarText({ ...none, sync: snap("offline", 2) } as never)).toBe("No note open · Offline, 2 queued");
    expect(statusBarText({ ...none, sync: snap("syncing") } as never)).toBe("No note open · Syncing…");
  });
  it("a library that is gone shows the path alone", () => {
    expect(statusBarText({ ...base, libraryName: null } as never)).toBe("SHARED · Projects/Conveyor retrofit.md · Saved 09:05 · 412 words");
  });
  it("the saved time is local, 24 hours, two digits each; an ISO string works as well as a Date", () => {
    expect(statusBarText({ ...base, savedAt: new Date(2026, 11, 14, 0, 7).toISOString() } as never)).toContain("Saved 00:07");
    expect(statusBarText({ ...base, savedAt: new Date(2026, 11, 14, 23, 59).toISOString() } as never)).toContain("Saved 23:59");
  });
});
