// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as api from "@hoard/netting-api";
import { clip, device, fileEntry, fragItem, fragSession, health, mobilePort, nodeStatus, sseData, ISO } from "./fixtures";

// H2: zod schemas of the contract (TEST-CONTRACT "H2 test contract", netting-api exports).
type Schema = { safeParse: (v: unknown) => { success: boolean } };
const S = api as unknown as Record<string, Schema & ((...a: unknown[]) => Schema)>;
const ok = (name: string, v: unknown) => S[name].safeParse(v).success;

const cases: Array<[string, Record<string, unknown>, string[]]> = [
  // [schema name, valid fixture, optional keys]
  ["Device", device, []],
  ["NodeStatus", nodeStatus, []],
  ["FileEntry", fileEntry, []],
  ["Clip", clip, []],
  ["FragSession", fragSession, ["summary"]],
  ["FragItem", fragItem, []],
  ["MobilePort", mobilePort, []],
  ["Health", health, []],
];

describe("H2 netting-api: schemas", () => {
  it("exports every schema of the contract", () => {
    for (const n of ["Device", "NodeStatus", "FileEntry", "Clip", "FragSession", "FragItem", "MobilePort", "Health", "ApiError", "SseEvent", "Page", "SseEventTypes"]) {
      expect(api, n).toHaveProperty(n);
    }
  });

  for (const [name, fixture, optional] of cases) {
    describe(name, () => {
      it("accepts the valid fixture", () => {
        expect(ok(name, fixture)).toBe(true);
      });
      it("rejects a missing required field (each one)", () => {
        for (const key of Object.keys(fixture).filter((k) => !optional.includes(k))) {
          const { [key]: _drop, ...rest } = fixture;
          void _drop;
          expect(ok(name, rest), `${name} without ${key}`).toBe(false);
        }
      });
      it("rejects a wrong type in any field", () => {
        for (const key of Object.keys(fixture).filter((k) => !(name === "Health" && k === "relay"))) {
          expect(ok(name, { ...fixture, [key]: { wrong: true } }), `${name}.${key}`).toBe(false);
        }
      });
      it("rejects non-objects", () => {
        for (const v of [null, undefined, "x", 5, []]) expect(ok(name, v)).toBe(false);
      });
    });
  }

  it("rejects values outside the enums and ranges", () => {
    expect(ok("NodeStatus", { ...nodeStatus, path: "sideways" })).toBe(false);
    expect(ok("FileEntry", { ...fileEntry, kind: "link" })).toBe(false);
    expect(ok("FileEntry", { ...fileEntry, size: -1 })).toBe(false);
    expect(ok("Clip", { ...clip, type: "video" })).toBe(false);
    expect(ok("FragItem", { ...fragItem, kind: "tweet" })).toBe(false);
    expect(ok("Device", { ...device, scopes: ["root"] })).toBe(false);
    expect(ok("MobilePort", { ...mobilePort, port: 70000 })).toBe(false);
    expect(ok("MobilePort", { ...mobilePort, status: "sideways" })).toBe(false);
    expect(ok("MobilePort", { ...mobilePort, createdBy: "someone" })).toBe(false);
    expect(ok("Health", { ...health, path: "teleport" })).toBe(false);
    expect(ok("NodeStatus", { ...nodeStatus, lastSeen: "not a date" })).toBe(false);
    expect(ok("Clip", { ...clip, createdAt: "yesterday" })).toBe(false);
  });

  it("accepts lastSeen null (a computer never seen) and an ISO date", () => {
    expect(ok("NodeStatus", { ...nodeStatus, lastSeen: null })).toBe(true);
    expect(ok("NodeStatus", { ...nodeStatus, lastSeen: ISO })).toBe(true);
  });

  it("ApiError is { code, message }", () => {
    expect(ok("ApiError", { code: "unauthorized", message: "no" })).toBe(true);
    expect(ok("ApiError", { code: "unauthorized" })).toBe(false);
    expect(ok("ApiError", { message: "no" })).toBe(false);
    expect(ok("ApiError", { code: 401, message: "no" })).toBe(false);
  });

  it("Page(schema) is { items, nextCursor: string | null }", () => {
    const page = S.Page(S.NodeStatus as unknown as never);
    expect(page.safeParse({ items: [nodeStatus], nextCursor: null }).success).toBe(true);
    expect(page.safeParse({ items: [nodeStatus], nextCursor: "c2" }).success).toBe(true);
    expect(page.safeParse({ items: [{ id: "x" }], nextCursor: null }).success).toBe(false);
    expect(page.safeParse({ items: [nodeStatus], nextCursor: 5 }).success).toBe(false);
    expect(page.safeParse({ items: [nodeStatus] }).success).toBe(false);
  });
});

describe("H2 netting-api: SseEvent union", () => {
  const types = Object.keys(sseData);
  it("SseEventTypes lists the twelve SPEC events", () => { // Planner, ISSUES 46
    expect([...(api as unknown as { SseEventTypes: string[] }).SseEventTypes].sort()).toEqual([...types].sort());
    expect(types).toHaveLength(12); // Planner, ISSUES 46
  });
  it.each(types)("accepts %s with its payload", (type) => {
    expect(ok("SseEvent", { id: "7", type, data: sseData[type] })).toBe(true);
  });
  it("rejects an unknown type, a missing id, and a payload of the wrong event", () => {
    expect(ok("SseEvent", { id: "7", type: "node.exploded", data: {} })).toBe(false);
    expect(ok("SseEvent", { type: "node.status", data: nodeStatus })).toBe(false);
    expect(ok("SseEvent", { id: "7", type: "node.status", data: clip })).toBe(false);
    expect(ok("SseEvent", { id: "7", type: "port.removed", data: {} })).toBe(false);
  });
});
