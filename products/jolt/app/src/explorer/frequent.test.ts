// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { FREQUENT_AUTO_MAX, HISTORY_MAX, emptyMemory, frequentList, historyList, isPinned, parseMemory, recordOpen, togglePin, type ExplorerMemory } from "./frequent";

// T3 acceptance (Lydia, written before the code): the sidebar's Frequent and History lists (README "Prototype layout", sizes:
// "Frequent adds up to 3 automatic folders; History keeps 12"). Folders only; a folder is any string key (the app uses its path,
// e.g. "netting://shared/Projects/Jolt"). Pure functions on immutable values. Contract: test/T3-CONTRACT.md "src/explorer/frequent.ts".

const k = (n: number) => `/f${String(n).padStart(2, "0")}`;
const open = (m: ExplorerMemory, ...keys: string[]) => keys.reduce(recordOpen, m);
/** /a opened 4 times, /b 3, /c 2, /d once: no ties. */
const counted = () => open(emptyMemory(), "/a", "/b", "/c", "/d", "/a", "/b", "/c", "/a", "/b", "/a");

describe("limits", () => {
  it("are 3 automatic folders and 12 history entries", () => {
    expect(FREQUENT_AUTO_MAX).toBe(3);
    expect(HISTORY_MAX).toBe(12);
  });
});

describe("history", () => {
  it("is empty at first", () => {
    expect(emptyMemory()).toEqual({ pins: [], counts: {}, history: [] });
    expect(historyList(emptyMemory())).toEqual([]);
    expect(frequentList(emptyMemory())).toEqual([]);
  });

  it("lists the opened folders newest first", () => {
    expect(historyList(open(emptyMemory(), "/a", "/b", "/c"))).toEqual(["/c", "/b", "/a"]);
  });

  it("an opened folder moves to the front instead of appearing twice", () => {
    expect(historyList(open(emptyMemory(), "/a", "/b", "/a"))).toEqual(["/a", "/b"]);
  });

  it("keeps the last 12", () => {
    const keys = Array.from({ length: 15 }, (_, i) => k(i + 1));
    const h = historyList(open(emptyMemory(), ...keys));
    expect(h).toHaveLength(12);
    expect(h[0]).toBe(k(15));
    expect(h[11]).toBe(k(4));
    expect(h).not.toContain(k(3));
  });

  it("holds exactly 12 when 12 distinct folders were opened", () => {
    expect(historyList(open(emptyMemory(), ...Array.from({ length: 12 }, (_, i) => k(i))))).toHaveLength(12);
  });
});

describe("frequent", () => {
  it("lists pinned folders first, in the order they were pinned, then automatic ones", () => {
    let m = open(emptyMemory(), "/a", "/a", "/b");
    m = togglePin(m, "/p2");
    m = togglePin(m, "/p1");
    expect(frequentList(m)).toEqual([
      { key: "/p2", pinned: true },
      { key: "/p1", pinned: true },
      { key: "/a", pinned: false },
      { key: "/b", pinned: false },
    ]);
  });

  it("a pinned folder that was never opened is still listed", () => {
    expect(frequentList(togglePin(emptyMemory(), "/never"))).toEqual([{ key: "/never", pinned: true }]);
  });

  it("adds at most 3 automatic folders, the most opened first", () => {
    const m = open(emptyMemory(), "/a", "/b", "/b", "/c", "/c", "/c", "/d", "/d", "/d", "/d", "/e");
    expect(frequentList(m)).toEqual([
      { key: "/d", pinned: false },
      { key: "/c", pinned: false },
      { key: "/b", pinned: false },
    ]);
  });

  it("the cap of 3 applies to automatic folders only, not to pins", () => {
    let m = counted();
    for (const p of ["/p1", "/p2", "/p3", "/p4"]) m = togglePin(m, p);
    const list = frequentList(m);
    expect(list.filter((e) => e.pinned).map((e) => e.key)).toEqual(["/p1", "/p2", "/p3", "/p4"]);
    expect(list.filter((e) => !e.pinned).map((e) => e.key)).toEqual(["/a", "/b", "/c"]);
    expect(list.slice(0, 4).every((e) => e.pinned)).toBe(true);
  });

  it("a pinned folder is never listed twice, and does not use up an automatic slot", () => {
    let m = counted();
    m = togglePin(m, "/a");
    const list = frequentList(m);
    expect(list.map((e) => e.key)).toEqual(["/a", "/b", "/c", "/d"]);
    expect(list[0]).toEqual({ key: "/a", pinned: true });
    expect(list.filter((e) => !e.pinned)).toHaveLength(3);
  });

  it("unpinning a folder that was opened returns it to the automatic ones", () => {
    let m = togglePin(open(emptyMemory(), "/a", "/a"), "/a");
    expect(isPinned(m, "/a")).toBe(true);
    m = togglePin(m, "/a");
    expect(isPinned(m, "/a")).toBe(false);
    expect(frequentList(m)).toEqual([{ key: "/a", pinned: false }]);
  });

  it("a folder opened once is automatic (count 1 is enough)", () => {
    expect(frequentList(open(emptyMemory(), "/a"))).toEqual([{ key: "/a", pinned: false }]);
  });

  it("equal counts: the folder opened more recently comes first (A)", () => {
    expect(frequentList(open(emptyMemory(), "/a", "/b", "/c")).map((e) => e.key)).toEqual(["/c", "/b", "/a"]);
    expect(frequentList(open(emptyMemory(), "/a", "/b", "/b", "/a")).map((e) => e.key)).toEqual(["/a", "/b"]);
  });

  it("counts keep growing after a folder leaves the history, so it can still be a frequent one", () => {
    let m = open(emptyMemory(), "/old", "/old", "/old");
    m = open(m, ...Array.from({ length: 14 }, (_, i) => k(i)));
    expect(historyList(m)).not.toContain("/old");
    expect(frequentList(m)[0]).toEqual({ key: "/old", pinned: false });
  });
});

describe("pins", () => {
  it("togglePin pins, then unpins", () => {
    const a = togglePin(emptyMemory(), "/a");
    expect(a.pins).toEqual(["/a"]);
    expect(isPinned(a, "/a")).toBe(true);
    expect(togglePin(a, "/a").pins).toEqual([]);
  });

  it("opening a pinned folder still counts and adds it to the history", () => {
    const m = open(togglePin(emptyMemory(), "/a"), "/a");
    expect(historyList(m)).toEqual(["/a"]);
    expect(m.counts["/a"]).toBe(1);
  });
});

describe("immutability", () => {
  it("recordOpen and togglePin return new values and leave the old one alone", () => {
    const m = open(emptyMemory(), "/a");
    const snapshot = JSON.stringify(m);
    recordOpen(m, "/b");
    togglePin(m, "/a");
    expect(JSON.stringify(m)).toBe(snapshot);
  });
});

describe("parseMemory (what is read back from the user-data folder or localStorage)", () => {
  it("round-trips through JSON", () => {
    const m = togglePin(open(emptyMemory(), "/a", "/b", "/a"), "/p");
    expect(parseMemory(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it.each([[null], [undefined], [42], ["text"], [[]], [{}], [{ pins: "x", counts: 3, history: {} }]])("bad input %j gives an empty memory", (bad) => {
    expect(parseMemory(bad)).toEqual(emptyMemory());
  });

  it("drops bad entries and keeps the good ones", () => {
    const m = parseMemory({
      pins: ["/a", 7, "/a", "", "/b"],
      counts: { "/a": 3, "/b": "x", "/c": -1, "/d": 0, "/e": 2.5, "/f": 4 },
      history: ["/x", null, "/y", "/x"],
    });
    expect(m.pins).toEqual(["/a", "/b"]);
    expect(m.counts).toEqual({ "/a": 3, "/f": 4 });
    expect(m.history).toEqual(["/x", "/y"]);
  });

  it("never returns more than 12 history entries", () => {
    const m = parseMemory({ pins: [], counts: {}, history: Array.from({ length: 30 }, (_, i) => k(i)) });
    expect(m.history).toHaveLength(12);
    expect(m.history[0]).toBe(k(0));
  });
});
