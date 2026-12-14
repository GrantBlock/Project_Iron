// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import type { Agent, Item } from "../model";
import { applyFilters, defaultFilters, pruneFilters, setHidden } from "./filters";
import { monthGrid } from "./MiniMonth";
import { pickThisDevice } from "./thisDevice";
import { localStorageBackend, settingsOf, startPersist, withSettings } from "../shell/persist";
import { createStore, defaultState, snapshot } from "../shell/store";

const agents = [{ id: "a", kind: "iron" }, { id: "b", kind: "frag" }] as Agent[];
const run = (id: string, agentId: string, deviceId: string, status: string) => ({ id, agentId, deviceId, status }) as unknown as Item;
const occ = (agentId: string, deviceId: string) => ({ scheduleId: "s", agentId, deviceId, plannedStart: "2026-12-14T00:00:00Z", plannedEnd: "2026-12-14T00:10:00Z", status: "planned" }) as unknown as Item;
const items = [run("1", "a", "d1", "succeeded"), run("2", "b", "d2", "failed"), occ("a", "d1")];
const ids = (xs: Item[]) => xs.map((i) => ("id" in i ? i.id : "occ"));

describe("filters (B06)", () => {
  const base = { filters: defaultFilters(), scope: "shared" as const, thisDeviceId: "d1", agents };
  it("hides by agent, kind, device, status, and solo", () => {
    expect(ids(applyFilters(items, base))).toEqual(["1", "2", "occ"]);
    expect(ids(applyFilters(items, { ...base, filters: { ...defaultFilters(), hiddenAgents: ["a"] } }))).toEqual(["2"]);
    expect(ids(applyFilters(items, { ...base, filters: { ...defaultFilters(), hiddenKinds: ["frag"] } }))).toEqual(["1", "occ"]);
    expect(ids(applyFilters(items, { ...base, filters: { ...defaultFilters(), hiddenDevices: ["d2"] } }))).toEqual(["1", "occ"]);
    expect(ids(applyFilters(items, { ...base, filters: { ...defaultFilters(), hiddenStatuses: ["planned"] } }))).toEqual(["1", "2"]);
    expect(ids(applyFilters(items, { ...base, filters: { ...defaultFilters(), solo: "b" } }))).toEqual(["2"]);
  });
  it("Local keeps only runs on this device", () => {
    expect(ids(applyFilters(items, { ...base, scope: "local" }))).toEqual(["1"]);
  });
  it("setHidden adds and removes once", () => {
    expect(setHidden(["x"], "y", true)).toEqual(["x", "y"]);
    expect(setHidden(["x", "y"], "x", false)).toEqual(["y"]);
    expect(setHidden(["x"], "x", true)).toEqual(["x"]);
  });
});

describe("mini month and this device (B06)", () => {
  it("covers December 2026 with whole Mon–Sun weeks", () => {
    const g = monthGrid("2026-12");
    expect(g[0]).toBe("2026-11-30");
    expect(g.at(-1)).toBe("2027-01-03");
    expect(g.length % 7).toBe(0);
  });
  it("?thisDevice= wins, then the shell, then the env", () => {
    expect(pickThisDevice({ search: "?thisDevice=pc-1", shell: "x", env: "y" })).toBe("pc-1");
    expect(pickThisDevice({ search: "", shell: "x", env: "y" })).toBe("x");
    expect(pickThisDevice({ search: "?thisDevice=bad id!", env: "y" })).toBe("y");
    expect(pickThisDevice({ search: "" })).toBe("");
  });
});

describe("persistence (B06)", () => {
  it("saves on change to localStorage and restores", async () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) } as unknown as Storage;
    const backend = localStorageBackend(() => storage);
    const store = createStore(defaultState());
    startPersist(store, backend);
    store.set({ view: "month", scope: "local", filters: { ...defaultFilters(), hiddenAgents: ["a"] } });
    const saved = await backend.load();
    expect(saved).toEqual(settingsOf(store.get()));
    const restored = withSettings(defaultState(), saved);
    expect(snapshot(restored).filters.hiddenAgents).toEqual(["a"]);
    expect(restored.view).toBe("month");
  });
  it("survives storage that throws", async () => {
    const backend = localStorageBackend(() => { throw new Error("blocked"); });
    expect(await backend.load()).toBeNull();
    expect(() => backend.save(settingsOf(defaultState()))).not.toThrow();
  });
});

describe("pruneFilters (B06 r1)", () => {
  it("drops saved solo / hidden ids the loaded agents and devices do not hold", () => {
    const f = { ...defaultFilters(), solo: "gone", hiddenAgents: ["a", "gone"], hiddenDevices: ["d1", "old"], hiddenStatuses: ["failed"] };
    expect(pruneFilters(f, ["a", "b"], ["d1"])).toEqual({ ...f, solo: null, hiddenAgents: ["a"], hiddenDevices: ["d1"] });
    const keep = { ...defaultFilters(), solo: "a" };
    expect(pruneFilters(keep, ["a"], [])).toBe(keep);
  });
});
