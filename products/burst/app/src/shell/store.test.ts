// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { ACCENT, createStore, defaultState, installHook, snapshot } from "./store";

describe("shell store and hook", () => {
  it("defaults to week, shared, lanes off, both columns expanded", () => {
    expect(snapshot(defaultState("light", "2026-12-16T15:00:00.000Z", true))).toEqual({
      version: 1, app: "Burst", accent: ACCENT, theme: "light", view: "week", lanes: "off", scope: "shared",
      columns: { left: "expanded", right: "expanded" },
      week: { start: "2026-12-14" }, date: "2026-12-16", blocks: {}, selectedRunId: null, live: null,
      thisDeviceId: "", filters: { hiddenAgents: [], solo: null, hiddenKinds: [], hiddenDevices: [], hiddenStatuses: [] },
    });
  });

  it("state() is a fresh object each call and follows set()", () => {
    const store = createStore(defaultState());
    installHook(store);
    const hook = (window as unknown as { __burst: { state: () => ReturnType<typeof snapshot> } }).__burst;
    const a = hook.state();
    expect(hook.state()).not.toBe(a);
    expect(hook.state().columns).not.toBe(a.columns);
    a.columns.left = "collapsed";
    expect(hook.state().columns.left).toBe("expanded");
    store.set({ view: "month", columns: { left: "collapsed", right: "expanded" } });
    expect(hook.state().view).toBe("month");
    expect(hook.state().columns.left).toBe("collapsed");
  });
});
