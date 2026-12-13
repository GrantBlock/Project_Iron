// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { ACCENT, hexColour, installHook, refState, type ShellSnapshot } from "./refState";

const snap = (over: Partial<ShellSnapshot> = {}): ShellSnapshot => ({
  theme: "aura",
  aura: "lichen",
  accent: null,
  openCollapsed: false,
  clipboardCollapsed: false,
  tabs: [{ id: "tab-1", title: "Shared", path: "netting://shared/" }],
  activeTab: 0,
  netting: "connecting",
  ...over,
});

describe("refState (version 1)", () => {
  it("has the T1 fields", () => {
    expect(refState(snap())).toEqual({
      version: 1,
      theme: "aura",
      aura: "lichen",
      accent: "#E25822",
      columns: { open: "expanded", clipboard: "expanded" },
      tabs: [{ id: "tab-1", title: "Shared", path: "netting://shared/" }],
      activeTab: 0,
      netting: "connecting",
      // T3: the explorer's fields, with no explorer in the snapshot
      activePath: "netting://shared/",
      selection: [],
      view: "list",
      frequent: [],
      history: [],
      // T4: the key-file log (J8), empty
      keyfileLog: [],
      // T9b: no archive on screen
      archive: null,
      // T6: the Clipboard panel, with no clips in the snapshot
      clips: { count: 0, filter: "all" },
      // T7: no pins and no other PCs' clips in the snapshot
      pins: { pinned: [], peers: [] },
    });
    expect(refState(snap({ clips: { count: 3, filter: "code" } })).clips).toEqual({ count: 3, filter: "code" });
    expect(refState(snap({ netting: "unreachable" })).netting).toBe("unreachable");
    expect(refState(snap({ openCollapsed: true, clipboardCollapsed: true })).columns).toEqual({ open: "collapsed", clipboard: "collapsed" });
  });

  it("reports the computed accent as #RRGGBB, never hiding a wrong one", () => {
    expect(ACCENT).toBe("#E25822");
    expect(hexColour(" #e25822 ")).toBe("#E25822");
    expect(hexColour("#abc")).toBe("#AABBCC");
    expect(hexColour("")).toBe(ACCENT);
    expect(hexColour(null)).toBe(ACCENT);
    expect(hexColour("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)");
  });

  it("installs a frozen hook that returns a fresh copy each call, and removes it", () => {
    const s = snap();
    const target = {} as Window;
    const remove = installHook(() => s, target);
    const hook = (target as unknown as { __jolt: { state(): ReturnType<typeof refState> } }).__jolt;
    expect(Object.isFrozen(hook)).toBe(true);
    const a = hook.state();
    a.tabs.push({ id: "x", title: "x", path: "" });
    a.columns.open = "collapsed";
    expect(hook.state().tabs).toHaveLength(1);
    expect(hook.state().columns.open).toBe("expanded");
    expect(s.tabs).toHaveLength(1);
    remove();
    expect((target as unknown as { __jolt?: unknown }).__jolt).toBeUndefined();
  });
});
