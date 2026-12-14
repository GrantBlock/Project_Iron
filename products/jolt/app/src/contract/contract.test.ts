// SPDX-License-Identifier: AGPL-3.0-only
// T2 (Coder's own tests beside Lydia's schemas.test.ts): details of the contract the review asked for.
import { describe, expect, it } from "vitest";
import { ClipSchema, EDITOR_APP, SourceAppSchema } from "./index";

const stub = {
  id: "clip-1",
  deviceId: "dev-1",
  sourceApp: "other-app",
  capturedAt: "2026-12-12T10:00:00.000Z",
  type: "image",
  preview: "[masked]",
  size: 40,
  sha256: "",
  filter: { status: "masked", reason: "secret-pattern" },
};

describe("contract details", () => {
  it("a masked or blocked clip carries no blobRef either; a clean one may", () => {
    expect(ClipSchema.safeParse(stub).success).toBe(true);
    expect(ClipSchema.safeParse({ ...stub, blobRef: "blob-1" }).success).toBe(false);
    expect(ClipSchema.safeParse({ ...stub, filter: { status: "blocked" }, blobRef: "blob-1" }).success).toBe(false);
    expect(ClipSchema.safeParse({ ...stub, filter: { status: "clean" }, blobRef: "blob-1" }).success).toBe(true);
  });

  it("the editor host app id is the plain SPEC id", () => {
    expect(SourceAppSchema.parse(EDITOR_APP)).toBe(EDITOR_APP);
    expect(EDITOR_APP).toMatch(/^[a-z]+$/);
  });
});
