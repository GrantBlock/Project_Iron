// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as api from "../src/index";
import * as fx from "./fixtures";

type Schema = { safeParse: (v: unknown) => { success: boolean } };
const S = api as unknown as Record<string, Schema>;
const ok = (name: string, v: unknown) => S[name].safeParse(v).success;

// [schema name, valid fixture, optional top-level keys, keys whose value may be any type]
const models: Array<[string, Record<string, unknown>, string[], string[]]> = [
  ["User", fx.user, [], []],
  ["Device", fx.device, ["path", "agentVersion", "revokedAt"], []],
  ["DeviceReport", fx.deviceReport, [], []],
  ["AuthorizedRoot", fx.authorizedRoot, [], []],
  ["Item", fx.item, ["ownerApp", "sessionRef"], []],
  ["ItemVersion", fx.itemVersion, [], []],
  ["TrashEntry", fx.trashEntry, [], []],
  ["Upload", fx.upload, [], []],
  ["Clip", fx.clip, ["content", "blobRef"], []],
  ["PinnedClip", fx.pinnedClip, ["content", "blobRef", "label", "sessionRef"], []],
  ["SessionRecord", fx.sessionRecord, ["sharedId"], ["body"]],
  ["AiServiceConfig", fx.aiServiceConfig, ["endpoint"], []],
  ["AiRequest", fx.aiRequest, ["endedAt", "tokensIn", "tokensOut"], []],
  ["RemoteSession", fx.remoteSession, ["endedAt", "endReason"], []],
  ["Port", fx.port, ["proxyUrl"], []],
  ["FeedEvent", fx.feedEvent, [], ["payload"]],
  ["ApiError", fx.apiError, [], []],
];

describe("NT02 netting-api: schemas", () => {
  it("exports every named schema, the enums and the endpoints table", () => {
    for (const n of [...models.map((m) => m[0]), "Scope", "SourceApp", "Page", "Health", "PairResponse", "endpoints"]) {
      expect(api, n).toHaveProperty(n);
    }
  });

  for (const [name, fixture, optional, anyType] of models) {
    describe(name, () => {
      it("accepts the valid fixture", () => expect(ok(name, fixture)).toBe(true));
      it("rejects a missing required field (each one)", () => {
        for (const key of Object.keys(fixture).filter((k) => !optional.includes(k))) {
          const { [key]: _drop, ...rest } = fixture;
          void _drop;
          expect(ok(name, rest), `${name} without ${key}`).toBe(false);
        }
      });
      it("accepts the fixture without each optional field", () => {
        for (const key of optional.filter((k) => k in fixture)) {
          const { [key]: _drop, ...rest } = fixture;
          void _drop;
          expect(ok(name, rest), `${name} without optional ${key}`).toBe(true);
        }
      });
      it("rejects a wrong type in any field", () => {
        for (const key of Object.keys(fixture).filter((k) => !anyType.includes(k))) {
          expect(ok(name, { ...fixture, [key]: { wrong: true } }), `${name}.${key}`).toBe(false);
        }
      });
      it("rejects non-objects", () => {
        for (const v of [null, undefined, "x", 5, []]) expect(ok(name, v)).toBe(false);
      });
    });
  }

  it("Scope is exactly the eleven scopes of SPEC 2.1", () => {
    const want = ["status", "files:read", "files:write", "clips", "sessions", "ai", "voice", "schedules", "remote", "ports", "admin"];
    for (const s of want) expect(ok("Scope", s), s).toBe(true);
    for (const s of ["jolt:read", "frag", "root", "", 5, null]) expect(ok("Scope", s), String(s)).toBe(false);
    expect((api.Scope as unknown as { options: string[] }).options.slice().sort()).toEqual(want.slice().sort());
  });

  it("SourceApp is exactly the twelve apps of SPEC 4", () => {
    const want = ["shatter", "collide", "frag", "jolt", "distill", "burst", "hoard", "netting", "claude-app", "chatgpt-app", "claude-code", "other-app"];
    for (const s of want) expect(ok("SourceApp", s), s).toBe(true);
    for (const s of ["", "word", 5]) expect(ok("SourceApp", s), String(s)).toBe(false);
    expect((api.SourceApp as unknown as { options: string[] }).options.slice().sort()).toEqual(want.slice().sort());
  });

  it("rejects values outside the enums, ranges and formats", () => {
    expect(ok("User", { ...fx.user, role: "owner" })).toBe(false);
    expect(ok("User", { ...fx.user, quotaBytes: -1 })).toBe(false);
    expect(ok("User", { ...fx.user, createdAt: "yesterday" })).toBe(false);
    expect(ok("Device", { ...fx.device, kind: "toaster" })).toBe(false);
    expect(ok("Device", { ...fx.device, os: "beos" })).toBe(false);
    expect(ok("Device", { ...fx.device, tags: ["tag:admin"] })).toBe(false);
    expect(ok("Device", { ...fx.device, capabilities: ["teleport"] })).toBe(false);
    expect(ok("Device", { ...fx.device, scopes: ["root"] })).toBe(false);
    expect(ok("Device", { ...fx.device, path: "sideways" })).toBe(false);
    expect(ok("DeviceReport", { ...fx.deviceReport, cpuPct: 101 })).toBe(false);
    expect(ok("DeviceReport", { ...fx.deviceReport, cpuPct: -1 })).toBe(false);
    expect(ok("AuthorizedRoot", { ...fx.authorizedRoot, access: "write" })).toBe(false);
    expect(ok("Item", { ...fx.item, scope: "global" })).toBe(false);
    expect(ok("Item", { ...fx.item, kind: "link" })).toBe(false);
    expect(ok("Item", { ...fx.item, format: "docx" })).toBe(false);
    expect(ok("Item", { ...fx.item, size: -1 })).toBe(false);
    expect(ok("Item", { ...fx.item, sourceApp: "word" })).toBe(false);
    expect(ok("Item", { ...fx.item, ownerApp: "jolt" })).toBe(false);
    expect(ok("Item", { ...fx.item, ownerApp: "collide" })).toBe(true);
    expect(ok("Item", { ...fx.item, sha256: "xyz" })).toBe(false);
    expect(ok("ItemVersion", { ...fx.itemVersion, reason: "magic" })).toBe(false);
    expect(ok("TrashEntry", { ...fx.trashEntry, reason: "lost" })).toBe(false);
    expect(ok("Upload", { ...fx.upload, partSize: 1024 })).toBe(false);
    expect(ok("Clip", { ...fx.clip, type: "video" })).toBe(false);
    expect(ok("Clip", { ...fx.clip, filter: { status: "dirty" } })).toBe(false);
    expect(ok("Clip", { ...fx.clip, filter: { status: "masked", reason: "secret-pattern", rule: "[rule-1]" } })).toBe(true);
    expect(ok("Clip", { ...fx.clip, filter: { status: "blocked", reason: "boredom" } })).toBe(false);
    expect(ok("PinnedClip", { ...fx.pinnedClip, type: "video" })).toBe(false);
    expect(ok("SessionRecord", { ...fx.sessionRecord, kind: "chat" })).toBe(false);
    expect(ok("AiServiceConfig", { ...fx.aiServiceConfig, kind: "gemini" })).toBe(false);
    expect(ok("RemoteSession", { ...fx.remoteSession, protocol: "rdp" })).toBe(false);
    expect(ok("RemoteSession", { ...fx.remoteSession, mode: "god" })).toBe(false);
    expect(ok("RemoteSession", { ...fx.remoteSession, state: "paused" })).toBe(false);
    expect(ok("RemoteSession", { ...fx.remoteSession, state: "ended", endedAt: fx.ISO, endReason: "idle" })).toBe(true);
    expect(ok("RemoteSession", { ...fx.remoteSession, endReason: "bored" })).toBe(false);
    expect(ok("Port", { ...fx.port, port: 70000 })).toBe(false);
    expect(ok("Port", { ...fx.port, port: 0 })).toBe(false);
    expect(ok("Port", { ...fx.port, scheme: "ftp" })).toBe(false);
    expect(ok("Port", { ...fx.port, protocol: "ssh" })).toBe(false);
    expect(ok("Port", { ...fx.port, createdBy: "someone" })).toBe(false);
    expect(ok("Port", { ...fx.port, status: "sleeping" })).toBe(false);
    expect(ok("FeedEvent", { ...fx.feedEvent, id: "" })).toBe(false);
    expect(ok("FeedEvent", { ...fx.feedEvent, subject: { kind: "item" } })).toBe(false);
  });

  it("incomplete Error objects and other models are not accepted by the wrong schema", () => {
    expect(ok("ApiError", { code: "x" })).toBe(false);
    expect(ok("ApiError", { message: "x" })).toBe(false);
    expect(ok("Device", fx.user)).toBe(false);
    expect(ok("Item", fx.itemVersion)).toBe(false);
  });

  it("Page(schema) wraps a list with a cursor", () => {
    const P = (api.Page as unknown as (s: unknown) => Schema)(api.Item);
    expect(P.safeParse({ items: [fx.item], nextCursor: null }).success).toBe(true);
    expect(P.safeParse({ items: [fx.item], nextCursor: "c2" }).success).toBe(true);
    expect(P.safeParse({ items: [{ nope: 1 }], nextCursor: null }).success).toBe(false);
    expect(P.safeParse({ items: [] }).success).toBe(false);
  });

  it("Health and PairResponse", () => {
    expect(ok("Health", fx.health)).toBe(true);
    expect(ok("Health", { ...fx.health, version: 3 })).toBe(false);
    expect(ok("PairResponse", fx.pairResponse)).toBe(true);
    expect(ok("PairResponse", { ...fx.pairResponse, token: "" })).toBe(false);
    expect(ok("PairResponse", { ...fx.pairResponse, scopes: ["root"] })).toBe(false);
  });
});
