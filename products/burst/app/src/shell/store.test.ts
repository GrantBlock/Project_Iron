// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { ACCENT, createStore, defaultState, installHook, shownConflicts, snapshot } from "./store";
import type { Conflict, Run } from "../model";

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

describe("shownConflicts (B09 review r2 nit 1)", () => {
  const run = (id: string, agentId: string, deviceId: string): Run =>
    ({ id, agentId, deviceId, status: "succeeded", trigger: "schedule", plannedStart: "2026-12-16T15:00:00Z", logRef: id }) as Run;
  const c = (id: string, runIds: string[]): Conflict =>
    ({ id, kind: "device", runIds, window: { start: "2026-12-16T15:00:00Z", end: "2026-12-16T15:10:00Z" }, rule: "device-concurrency", severity: "warning" });
  const base = defaultState("light", "2026-12-16T15:00:00.000Z", true);
  const data = { ...base.data, runs: [run("a", "iron-1", "pc"), run("b", "iron-2", "pc"), run("x", "iron-3", "mac")], conflicts: [c("c1", ["a", "b"]), c("c2", ["x"])] };
  it("lists every conflict with no filter, and hides those whose runs are all hidden", () => {
    expect(shownConflicts({ ...base, data }).map((x) => x.id)).toEqual(["c1", "c2"]);
    const f = (p: object) => ({ ...base, data, filters: { ...base.filters, ...p } });
    expect(shownConflicts(f({ hiddenAgents: ["iron-1"] })).map((x) => x.id)).toEqual(["c1", "c2"]);
    expect(shownConflicts(f({ hiddenAgents: ["iron-1", "iron-2"] })).map((x) => x.id)).toEqual(["c2"]);
    expect(shownConflicts(f({ hiddenDevices: ["mac"] })).map((x) => x.id)).toEqual(["c1"]);
    expect(shownConflicts({ ...base, data, scope: "local", thisDeviceId: "mac" }).map((x) => x.id)).toEqual(["c2"]);
  });
});
