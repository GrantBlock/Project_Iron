// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import {
  activeNav,
  backActive,
  canBack,
  canForward,
  closeTab,
  createNav,
  createTabs,
  forwardActive,
  goBack,
  goForward,
  navigate,
  navigateActive,
  openTab,
  selectTab,
} from "./history";

// T3 acceptance (Lydia, written before the code): per-tab Back/Forward history (README "Prototype layout": each tab is its own
// path with its own Back/Forward history; ✕ closes a tab, + opens one on Shared root). Pure functions on immutable values,
// generic in the location type L. Contract: test/T3-CONTRACT.md "src/explorer/history.ts".

const ROOT = "/";

describe("Nav (one tab's history)", () => {
  it("starts at the given location with nothing to go back or forward to", () => {
    const n = createNav(ROOT);
    expect(n).toEqual({ current: ROOT, back: [], forward: [] });
    expect(canBack(n)).toBe(false);
    expect(canForward(n)).toBe(false);
  });

  it("navigate pushes the current location on back (oldest first) and clears forward", () => {
    let n = createNav(ROOT);
    n = navigate(n, "/a");
    n = navigate(n, "/a/b");
    expect(n.current).toBe("/a/b");
    expect(n.back).toEqual([ROOT, "/a"]);
    expect(n.forward).toEqual([]);
    expect(canBack(n)).toBe(true);
  });

  it("goBack and goForward walk the history and are no-ops at either end", () => {
    let n = navigate(navigate(createNav(ROOT), "/a"), "/a/b");
    n = goBack(n);
    expect(n).toEqual({ current: "/a", back: [ROOT], forward: ["/a/b"] });
    n = goBack(n);
    expect(n).toEqual({ current: ROOT, back: [], forward: ["/a/b", "/a"] }); // both lists: the nearest entry is last
    expect(goBack(n)).toEqual(n);
    n = goForward(n);
    expect(n.current).toBe("/a");
    n = goForward(n);
    expect(n.current).toBe("/a/b");
    expect(canForward(n)).toBe(false);
    expect(goForward(n)).toEqual(n);
  });

  it("navigating after going back drops the forward entries", () => {
    let n = navigate(navigate(createNav(ROOT), "/a"), "/b");
    n = goBack(n);
    expect(canForward(n)).toBe(true);
    n = navigate(n, "/c");
    expect(n.forward).toEqual([]);
    expect(n.back).toEqual([ROOT, "/a"]);
    expect(n.current).toBe("/c");
  });

  it("navigating to the current location changes nothing (also with a custom equality)", () => {
    const n = navigate(createNav(ROOT), "/a");
    expect(navigate(n, "/a")).toEqual(n);
    const objs = navigate(createNav({ p: "/" }), { p: "/x" });
    expect(navigate(objs, { p: "/x" }, (a, b) => a.p === b.p)).toEqual(objs);
    expect(navigate(objs, { p: "/x" }).back).toHaveLength(2); // without it, a new object is a new location
  });

  it("never changes its input", () => {
    const n = createNav(ROOT);
    const frozen = Object.freeze({ ...n, back: Object.freeze([...n.back]), forward: Object.freeze([...n.forward]) });
    expect(() => navigate(frozen, "/a")).not.toThrow();
    expect(() => goBack(navigate(frozen, "/a"))).not.toThrow();
    expect(frozen).toEqual({ current: ROOT, back: [], forward: [] });
  });
});

describe("Tabs (each tab with its own history)", () => {
  it("starts with one tab, active 0", () => {
    const t = createTabs(ROOT);
    expect(t.tabs).toHaveLength(1);
    expect(t.active).toBe(0);
    expect(activeNav(t)).toEqual(createNav(ROOT));
  });

  it("openTab appends a tab with an empty history and makes it the active one", () => {
    let t = createTabs(ROOT);
    t = navigateActive(t, "/a");
    t = openTab(t, ROOT);
    expect(t.tabs).toHaveLength(2);
    expect(t.active).toBe(1);
    expect(activeNav(t)).toEqual(createNav(ROOT));
    expect(t.tabs[0]!.current).toBe("/a"); // the first tab is untouched
  });

  it("each tab keeps its own back and forward through tab switches", () => {
    let t = createTabs(ROOT);
    t = navigateActive(t, "/a"); // tab 0: root -> /a
    t = openTab(t, ROOT); // tab 1
    t = navigateActive(t, "/b");
    t = navigateActive(t, "/b/c"); // tab 1: root -> /b -> /b/c
    t = backActive(t); // tab 1 at /b, forward has /b/c
    t = selectTab(t, 0);
    expect(activeNav(t)).toEqual({ current: "/a", back: [ROOT], forward: [] });
    t = backActive(t);
    expect(activeNav(t).current).toBe(ROOT);
    t = selectTab(t, 1);
    expect(activeNav(t)).toEqual({ current: "/b", back: [ROOT], forward: ["/b/c"] });
    t = forwardActive(t);
    expect(activeNav(t).current).toBe("/b/c");
    // tab 0 still where we left it
    expect(t.tabs[0]).toEqual({ current: ROOT, back: [], forward: ["/a"] });
  });

  it("selectTab ignores an index that does not exist", () => {
    const t = createTabs(ROOT);
    expect(selectTab(t, 5)).toEqual(t);
    expect(selectTab(t, -1)).toEqual(t);
  });

  it("closeTab removes that tab; the tab in front stays in front (the prototype's rule)", () => {
    let t = createTabs(ROOT);
    t = openTab(navigateActive(t, "/a"), "/b"); // tabs: /a, /b ; active 1
    t = openTab(t, "/c"); // tabs: /a, /b, /c ; active 2
    expect(t.tabs.map((x) => x.current)).toEqual(["/a", "/b", "/c"]);

    // closing a tab left of the active one: the same tab stays active (its index drops by one)
    const left = closeTab(t, 0, ROOT);
    expect(left.tabs.map((x) => x.current)).toEqual(["/b", "/c"]);
    expect(left.active).toBe(1);
    expect(activeNav(left).current).toBe("/c");

    // closing the active (last) tab: the one before it comes to the front
    const last = closeTab(t, 2, ROOT);
    expect(last.tabs.map((x) => x.current)).toEqual(["/a", "/b"]);
    expect(last.active).toBe(1);

    // closing a tab right of the active one leaves active alone
    const mid = closeTab(selectTab(t, 0), 2, ROOT);
    expect(mid.active).toBe(0);
    expect(mid.tabs).toHaveLength(2);
  });

  it("closing the only tab leaves one new tab on the fallback location", () => {
    let t = navigateActive(createTabs(ROOT), "/a");
    t = closeTab(t, 0, ROOT);
    expect(t.tabs).toHaveLength(1);
    expect(t.active).toBe(0);
    expect(activeNav(t)).toEqual(createNav(ROOT));
  });

  it("closeTab with an unknown index changes nothing", () => {
    const t = openTab(createTabs(ROOT), ROOT);
    expect(closeTab(t, 9, ROOT)).toEqual(t);
  });
});
