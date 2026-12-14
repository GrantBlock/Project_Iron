// SPDX-License-Identifier: AGPL-3.0-only
// B05 unit tests (Hrongar): month grid, month stepping, start params, lanes layout, view switching.
import { describe, expect, it } from "vitest";
import { addMonths, monthGrid } from "./time";
import { laneIds, layoutInLanes, type Block } from "./blocks";
import { applyStart, parseStart } from "../shell/url";
import { defaultState, rangeOf, viewPatch } from "../shell/store";

const blk = (id: string, agentId: string, deviceId: string, minute: number, minutes: number): Block => ({
  id, run: null, status: "succeeded", agentId, deviceId, start: 0, end: 0, date: "2026-12-14", minute, minutes, lane: 0, lanes: 1,
});

describe("B05 views", () => {
  it("month grid: Mon-start whole weeks covering the month", () => {
    const g = monthGrid("2026-12-16");
    expect(g[0]).toBe("2026-11-30");
    expect(g[g.length - 1]).toBe("2027-01-03");
    expect(g.length).toBe(35);
    expect(monthGrid("2027-02-10").length).toBe(28);
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-12-16", -1)).toBe("2026-11-16");
  });

  it("start params: view, date and lanes; date sets the week", () => {
    const p = parseStart("?view=day&date=2026-12-16&lanes=device&now=2026-12-16T15:00:00Z");
    expect(p).toMatchObject({ view: "day", date: "2026-12-16", lanes: "device" });
    expect(parseStart("?view=year&lanes=x&date=2026-02-30")).toEqual({ week: null, now: null });
    const s = applyStart(defaultState("light", "2026-12-16T15:00:00Z", true), parseStart("?week=2026-12-23"));
    expect([s.week, s.date]).toEqual(["2026-12-21", "2026-12-21"]);
    expect(rangeOf({ ...s, view: "month" })).toEqual({ first: "2026-11-30", last: "2027-01-03" });
  });

  it("view switch from Week: now's date when in the week, else the Monday", () => {
    const s = defaultState("light", "2026-12-16T15:00:00Z", true);
    expect(viewPatch(s, "day")).toMatchObject({ view: "day", date: "2026-12-16" });
    expect(viewPatch({ ...s, week: "2026-12-21" }, "day")).toMatchObject({ date: "2026-12-21", week: "2026-12-21" });
    expect(viewPatch({ ...s, view: "day", date: "2026-12-24" }, "week")).toEqual({ view: "week", week: "2026-12-21" });
  });

  it("lanes: sorted ids; overlap within one lane goes side by side, across lanes does not", () => {
    const bs = [blk("a", "ag1", "d1", 60, 30), blk("b", "ag2", "d1", 70, 30), blk("c", "ag1", "d2", 70, 30)];
    expect(laneIds(bs, "device")).toEqual(["d1", "d2"]);
    const byDev = layoutInLanes(bs, "device", laneIds(bs, "device"));
    expect(byDev.find((b) => b.id === "a")!.lanes).toBe(2);
    expect(byDev.find((b) => b.id === "c")!.lanes).toBe(1);
    const byAgent = layoutInLanes(bs, "agent", laneIds(bs, "agent"));
    expect(byAgent.find((b) => b.id === "b")!.lanes).toBe(1);
    expect(bs[0].lanes).toBe(1); // copies, the input is not changed
  });
});
