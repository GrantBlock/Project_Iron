import { describe, expect, it } from "vitest";
import type { MobilePort } from "@hoard/netting-api";
import type { Client } from "@hoard/netting-client";
import { applyPortEvent, groupPorts, portsStore, startPorts } from "./store";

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

describe("startPorts: cache writes (review r1 must-fix 2)", () => {
  type Ev = Parameters<Parameters<Client["events"]["subscribe"]>[0]>[0];
  function fakeClient(answer: () => Promise<{ data: { items: MobilePort[]; nextCursor: null }; asOf: number; fromCache: boolean }>) {
    let emit: (e: Ev) => void = () => undefined;
    const writes: MobilePort[][] = [];
    const client = {
      ports: answer,
      nodes: async () => ({ data: { items: [], nextCursor: null }, asOf: 0, fromCache: false }),
      events: { subscribe: (fn: (e: Ev) => void) => ((emit = fn), () => undefined), lastEventId: null },
      cache: { putJson: async (_k: string, d: { items: MobilePort[] }) => void writes.push(d.items) },
    } as unknown as Client;
    return { client, writes, emit: (e: Ev) => emit(e) };
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("events before the first list wait and merge into it; nothing partial is saved", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const f = fakeClient(async () => {
      await gate;
      return { data: { items: [port("a", "p"), port("b", "p")], nextCursor: null }, asOf: 1, fromCache: false };
    });
    const stop = startPorts(f.client);
    f.emit({ id: "1", type: "port.status", data: { id: "a", status: "down", lastChecked: "2026-12-14T10:00:00.000Z" } });
    f.emit({ id: "2", type: "port.added", data: port("c", "q") });
    await settle();
    expect(f.writes).toEqual([]);
    expect(portsStore.get().ports).toEqual([]);
    release();
    await settle();
    await settle();
    expect(portsStore.get().ports.map((p) => `${p.id}:${p.status}`)).toEqual(["a:down", "b:up", "c:up"]);
    expect(f.writes.at(-1)?.map((p) => p.id)).toEqual(["a", "b", "c"]);
    stop();
  });

  it("a cached list (Netting not answering) is never written back, also not after events", async () => {
    const f = fakeClient(async () => ({ data: { items: [port("a", "p")], nextCursor: null }, asOf: 1, fromCache: true }));
    const stop = startPorts(f.client);
    await settle();
    await settle();
    expect(portsStore.get().fromCache).toBe(true);
    f.emit({ id: "1", type: "port.removed", data: { id: "a" } });
    expect(f.writes).toEqual([]);
    stop();
  });

  it("no list at all (offline, nothing cached): events never write the cache", async () => {
    const f = fakeClient(async () => Promise.reject(new Error("offline")));
    const stop = startPorts(f.client);
    await settle();
    f.emit({ id: "1", type: "port.added", data: port("a", "p") });
    expect(f.writes).toEqual([]);
    stop();
  });
});
