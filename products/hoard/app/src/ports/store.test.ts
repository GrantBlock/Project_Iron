import { describe, expect, it } from "vitest";
import type { MobilePort } from "@hoard/netting-api";
import { applyPortEvent, groupPorts } from "./store";

// H7 (Coder unit tests): live updates and grouping of the mobile ports list.
const port = (id: string, project: string, extra: Partial<MobilePort> = {}): MobilePort => ({
  id, label: id, project, nodeId: "pc-1", port: 3000, scheme: "http", path: "/", showOnPhones: true, createdBy: "shatter",
  status: "up", lastChecked: "2026-12-14T09:00:00.000Z", proxyUrl: `http://${id}.ports.localhost:4318/`, ...extra,
});

describe("applyPortEvent", () => {
  it("adds once, updates status, removes; hidden ports never enter", () => {
    let list = applyPortEvent([], { id: "1", type: "port.added", data: port("a", "p") });
    list = applyPortEvent(list, { id: "2", type: "port.added", data: port("a", "p") });
    expect(list).toHaveLength(1);
    list = applyPortEvent(list, { id: "3", type: "port.status", data: { id: "a", status: "down", lastChecked: "2026-12-14T10:00:00.000Z" } });
    expect(list[0].status).toBe("down");
    expect(applyPortEvent(list, { id: "4", type: "port.added", data: port("h", "p", { showOnPhones: false }) })).toHaveLength(1);
    expect(applyPortEvent(list, { id: "5", type: "port.removed", data: { id: "a" } })).toEqual([]);
  });
});

describe("groupPorts", () => {
  it("groups by project, sorted by project name, rows in order", () => {
    const g = groupPorts([port("x", "[project-3]"), port("a", "[project-1]"), port("b", "[project-1]")]);
    expect(g.map((x) => x.project)).toEqual(["[project-1]", "[project-3]"]);
    expect(g[0].ports.map((p) => p.id)).toEqual(["a", "b"]);
  });
});
