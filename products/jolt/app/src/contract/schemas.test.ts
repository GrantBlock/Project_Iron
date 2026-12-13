// SPDX-License-Identifier: AGPL-3.0-only
// T2: the zod schemas in src/contract/index.ts accept the examples from SPEC "Data model" and reject bad ones (Lydia).
import { describe, expect, it } from "vitest";
import {
  ClipSchema,
  DeviceSchema,
  ItemSchema,
  PickRequestSchema,
  PickResultSchema,
  PinnedClipSchema,
  SourceAppSchema,
} from "./index";

const T = "2026-12-12T10:00:00.000Z";
const sha = "c".repeat(64);

const device = { id: "dev-1", name: "pc-1", os: "windows", agentVersion: "0.1.0", lastSeen: T, online: true };
const item = {
  id: "item-1",
  scope: "shared",
  name: "photo.png",
  kind: "file",
  mime: "image/png",
  size: 1234,
  sha256: sha,
  path: "/Projects/photo.png",
  sourceDevice: "dev-1",
  sourceApp: "frag",
  createdAt: T,
  modifiedAt: T,
  version: 3,
  trashed: false,
  tags: ["a"],
  format: "plain",
};
const clip = {
  id: "clip-1",
  deviceId: "dev-1",
  sourceApp: "shatter",
  capturedAt: T,
  type: "text",
  content: "hello",
  preview: "hello",
  size: 5,
  sha256: sha,
  filter: { status: "clean" },
};
const masked = {
  id: "clip-2",
  deviceId: "dev-1",
  sourceApp: "other-app",
  capturedAt: T,
  type: "text",
  preview: "[masked]",
  size: 40,
  sha256: sha,
  filter: { status: "masked", reason: "secret-pattern", rule: "aws-key" },
};
const pick = {
  requestId: "r-1",
  hostApp: "frag",
  purpose: "Add photo",
  mode: "pick",
  accept: ["image/*"],
  sources: ["recent", "clipboard", "local", "shared"],
  multiple: true,
  sessionRef: "s-1",
};

type Parser = { safeParse(v: unknown): { success: boolean } };
const ok = (s: Parser, v: unknown) => expect(s.safeParse(v).success).toBe(true);
const bad = (s: Parser, v: unknown) => expect(s.safeParse(v).success).toBe(false);
const without = (o: object, k: string): Record<string, unknown> => {
  const c = { ...o } as Record<string, unknown>;
  delete c[k];
  return c;
};

describe("DeviceSchema", () => {
  it("accepts a valid device, every os", () => {
    ok(DeviceSchema, device);
    for (const os of ["windows", "macos", "linux", "android", "ios"]) ok(DeviceSchema, { ...device, os });
  });
  it("rejects a bad os, a missing id and a non-boolean online", () => {
    bad(DeviceSchema, { ...device, os: "beos" });
    bad(DeviceSchema, without(device, "id"));
    bad(DeviceSchema, { ...device, online: "yes" });
  });
});

describe("SourceAppSchema", () => {
  it("accepts the nine apps and rejects others", () => {
    for (const a of ["collide", "shatter", "frag", "jolt", "hoard", "claude-app", "chatgpt-app", "claude-code", "other-app"]) ok(SourceAppSchema, a);
    bad(SourceAppSchema, "notepad");
  });
});

describe("ItemSchema", () => {
  it("accepts shared and local items, folders, and sessionRef", () => {
    ok(ItemSchema, item);
    ok(ItemSchema, { ...without(item, "version"), scope: "local", path: "C:/Users/pc-1/Documents/a.png" });
    ok(ItemSchema, { ...item, kind: "folder", mime: "inode/directory", size: 0, sha256: "" });
    ok(ItemSchema, { ...item, sessionRef: "s-9" });
  });
  it("accepts a .jolt item with its MIME, format jolt and ownerApp", () => {
    ok(ItemSchema, { ...item, name: "s.jolt", mime: "application/vnd.netting.jolt+zip", format: "jolt", ownerApp: "frag" });
    ok(ItemSchema, { ...item, name: "s.jolt", mime: "application/vnd.netting.jolt+zip", format: "jolt", ownerApp: "collide" });
  });
  it("rejects a wrong scope, a missing id, a bad format, a bad ownerApp and a bad kind", () => {
    bad(ItemSchema, { ...item, scope: "remote" });
    bad(ItemSchema, without(item, "id"));
    bad(ItemSchema, without(item, "format"));
    bad(ItemSchema, { ...item, format: "zip" });
    bad(ItemSchema, { ...item, ownerApp: "shatter" });
    bad(ItemSchema, { ...item, kind: "symlink" });
    bad(ItemSchema, { ...item, tags: "a" });
    bad(ItemSchema, { ...item, trashed: "no" });
  });
});

describe("ClipSchema", () => {
  it("accepts a clean text clip, a clean image clip with blobRef, and a masked or blocked stub without content", () => {
    ok(ClipSchema, clip);
    ok(ClipSchema, { ...without(clip, "content"), type: "image", blobRef: "blob-1" });
    ok(ClipSchema, masked);
    ok(ClipSchema, { ...masked, filter: { status: "blocked", reason: "os-private" } });
    for (const type of ["markdown", "file", "snip"]) ok(ClipSchema, { ...clip, type });
    for (const reason of ["os-private", "app-denylist", "secret-pattern", "size-limit"]) ok(ClipSchema, { ...masked, filter: { status: "masked", reason } });
  });
  it("rejects a masked or blocked clip that carries content", () => {
    bad(ClipSchema, { ...masked, content: "the secret" });
    bad(ClipSchema, { ...masked, filter: { status: "blocked", reason: "os-private" }, content: "x" });
  });
  it("rejects a missing id, a bad type, a bad filter status and a bad reason", () => {
    bad(ClipSchema, without(clip, "id"));
    bad(ClipSchema, { ...clip, type: "video" });
    bad(ClipSchema, { ...clip, filter: { status: "dirty" } });
    bad(ClipSchema, { ...masked, filter: { status: "masked", reason: "because" } });
    bad(ClipSchema, without(clip, "filter"));
    bad(ClipSchema, { ...clip, sourceApp: "notepad" });
  });
});

describe("PinnedClipSchema", () => {
  const pin = { id: "pin-1", clipId: "clip-1", type: "text", content: "hello", sourceDevice: "dev-1", sourceApp: "shatter", capturedAt: T, pinnedBy: "dev-1", pinnedAt: T };
  it("accepts a text pin, an image pin with blobRef, and label and sessionRef", () => {
    ok(PinnedClipSchema, pin);
    ok(PinnedClipSchema, { ...without(pin, "content"), type: "image", blobRef: "blob-1" });
    ok(PinnedClipSchema, { ...pin, label: "Keep", sessionRef: "s-1" });
  });
  it("rejects a missing pinnedBy, a missing clipId and a bad type", () => {
    bad(PinnedClipSchema, without(pin, "pinnedBy"));
    bad(PinnedClipSchema, without(pin, "clipId"));
    bad(PinnedClipSchema, { ...pin, type: "video" });
  });
});

describe("PickRequestSchema and PickResultSchema", () => {
  it("accepts a pick and a save request", () => {
    ok(PickRequestSchema, pick);
    ok(PickRequestSchema, { ...pick, mode: "save", saveAs: { name: "a.png", mime: "image/png", blobRef: "blob-1" } });
  });
  it("rejects a bad mode, a bad source, a missing requestId, a non-array accept and a bad hostApp", () => {
    bad(PickRequestSchema, { ...pick, mode: "open" });
    bad(PickRequestSchema, { ...pick, sources: ["cloud"] });
    bad(PickRequestSchema, without(pick, "requestId"));
    bad(PickRequestSchema, { ...pick, accept: "image/*" });
    bad(PickRequestSchema, { ...pick, hostApp: "notepad" });
  });
  it("accepts ok with items (item and clip entries), cancelled, and error", () => {
    ok(PickResultSchema, { requestId: "r-1", status: "ok", items: [{ kind: "item", item }, { kind: "clip", clip }], localPath: "/tmp/x.png" });
    ok(PickResultSchema, { requestId: "r-1", status: "cancelled" });
    ok(PickResultSchema, { requestId: "r-1", status: "error", error: { code: "denied", message: "no" } });
  });
  it("rejects a bad status, a missing requestId and an unknown entry kind", () => {
    bad(PickResultSchema, { requestId: "r-1", status: "done" });
    bad(PickResultSchema, { status: "cancelled" });
    bad(PickResultSchema, { requestId: "r-1", status: "ok", items: [{ kind: "blob", item }] });
  });
});
