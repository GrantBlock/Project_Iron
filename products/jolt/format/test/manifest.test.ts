// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { ManifestSchema, kindOf } from "../src/index";
import { manifestOf } from "./rawzip";

// T9b (Lydia): the manifest zod schema. Contract: test/CONTRACT.md "Manifest". Gaps in .jolt rev 3 (not in the repo) are marked (A).

const ok = (m: unknown) => ManifestSchema.safeParse(m).success;

describe("ManifestSchema", () => {
  it("accepts a generic and an app-session manifest", () => {
    expect(ok(manifestOf())).toBe(true);
    expect(ok(manifestOf({ ownerApp: "collide", sessionRef: "s-1", primary: "content/main.md" }))).toBe(true);
    expect(ok(manifestOf({ ownerApp: "frag" }))).toBe(true);
  });

  it("returns the parsed fields", () => {
    const m = ManifestSchema.parse(manifestOf({ ownerApp: "collide", sessionRef: "s-1", items: [{ path: "assets/a.png", kind: "photo", title: "a.png", addedAt: "2026-01-02T00:00:00.000Z" }] }));
    expect(m).toMatchObject({ formatVersion: 1, id: "jolt-test-0001", ownerApp: "collide", sourceDevice: "pc-1", sessionRef: "s-1", version: 1 });
    expect(m.items[0]).toEqual({ path: "assets/a.png", kind: "photo", title: "a.png", addedAt: "2026-01-02T00:00:00.000Z" });
  });

  it.each([
    ["no id", { id: undefined }],
    ["empty id", { id: "" }],
    ["no title", { title: undefined }],
    ["no sourceDevice", { sourceDevice: undefined }],
    ["ownerApp other than collide or frag", { ownerApp: "shatter" }],
    ["created not an ISO date", { created: "yesterday" }],
    ["modified not an ISO date", { modified: "2026-13-45" }],
    ["modified missing", { modified: undefined }],
    ["formatVersion 2 (newer than this reader, A)", { formatVersion: 2 }],
    ["formatVersion missing", { formatVersion: undefined }],
    ["version 0", { version: 0 }],
    ["version 1.5", { version: 1.5 }],
    ["version a string", { version: "1" }],
    ["items not an array", { items: "assets/a.png" }],
    ["an item without a path", { items: [{ kind: "photo" }] }],
    ["an item with an unsafe path", { items: [{ path: "../a.png" }] }],
    ["primary with an unsafe path", { primary: "/etc/passwd" }],
    ["primary with a backslash", { primary: "content\\a.md" }],
  ])("refuses %s", (_label, patch) => {
    expect(ok({ ...manifestOf(), ...patch })).toBe(false);
  });

  it("items default to an empty list when the key is absent (A: older writers)", () => {
    const m = manifestOf() as Record<string, unknown>;
    delete m.items;
    const parsed = ManifestSchema.safeParse(m);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.items).toEqual([]);
  });

  it("keeps unknown keys (A: newer writers)", () => {
    const parsed = ManifestSchema.parse({ ...manifestOf(), future: 1 }) as Record<string, unknown>;
    expect(parsed.future).toBe(1);
  });

  it("kindOf: ownerApp present = app-session, absent = generic", () => {
    expect(kindOf(ManifestSchema.parse(manifestOf({ ownerApp: "collide" })))).toBe("app-session");
    expect(kindOf(ManifestSchema.parse(manifestOf()))).toBe("generic");
  });
});
