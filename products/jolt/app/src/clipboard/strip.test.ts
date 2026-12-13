// SPDX-License-Identifier: AGPL-3.0-only
// T6 (Coder, review r1 nits 1 and 3): the stub allow-list of strip.ts as a table. A non-clean clip keeps only id, type,
// capturedAt, deviceId, sourceApp, filter.status and filter.reason; size and sha256 are placeholders. Synthetic data only;
// the secret-shaped value is assembled at run time.
import { describe, expect, it } from "vitest";
import type { Clip } from "../contract";
import { STUB_SHA256, STUB_SIZE, clipChangeOf, stripChange, stripClip, stripClipList } from "./strip";

const SECRET = ["s", "k", "-", "STRIP", "-", "y".repeat(20)].join("");
const clean: Clip = {
  id: "c1",
  deviceId: "dev-1",
  sourceApp: "claude-code",
  capturedAt: "2026-12-13T10:00:00.000Z",
  type: "text",
  content: "hello",
  preview: "hello",
  size: 5,
  sha256: "a".repeat(64),
  filter: { status: "clean" },
};
const hostile = (status: string, reason?: string) => ({
  ...clean,
  id: `s-${status}`,
  content: SECRET,
  blobRef: `blob-${SECRET}`,
  preview: SECRET,
  size: 1234,
  sha256: "b".repeat(64),
  filter: { status, ...(reason ? { reason } : {}), rule: "rule-id" },
  extra: SECRET,
  nested: { deep: SECRET },
});

describe("stripClip: the stub allow-list", () => {
  it("keeps a clean clip whole (and drops unknown extra fields)", () => {
    expect(stripClip({ ...clean, extra: "x" })).toEqual(clean);
  });

  for (const [status, reason] of [
    ["masked", "secret-pattern"],
    ["blocked", "os-private"],
    ["blocked", "app-denylist"],
    ["blocked", "size-limit"],
    ["masked", undefined],
    ["blocked", undefined],
  ] as const) {
    it(`${status} ${reason ?? "(no reason)"}: only id, type, time, device, app, status and reason survive`, () => {
      const s = stripClip(hostile(status, reason))!;
      expect(s).toEqual({
        id: `s-${status}`,
        deviceId: "dev-1",
        sourceApp: "claude-code",
        capturedAt: clean.capturedAt,
        type: "text",
        preview: "",
        size: STUB_SIZE,
        sha256: STUB_SHA256,
        filter: reason ? { status, reason } : { status },
      });
      const text = JSON.stringify(s);
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain("rule-id");
      expect(text).not.toContain("b".repeat(64));
      expect(text).not.toContain("1234");
    });
  }

  it("keeps a stub's type (image stays image) with no blob", () => {
    const s = stripClip({ ...hostile("blocked", "os-private"), type: "image" })!;
    expect(s.type).toBe("image");
    expect(s.blobRef).toBeUndefined();
  });

  it("drops a clip whose status or reason is unknown, or which is not a clip at all (fail closed)", () => {
    for (const bad of [hostile("strange"), hostile("blocked", "strange"), { ...hostile("masked"), filter: undefined }, { ...hostile("masked"), id: "" }, null, undefined, 1, "x", [], [clean]]) {
      expect(stripClip(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("strips each clip of a list answer and the clip of a captured change", () => {
    const list = stripClipList({ clips: [clean, hostile("masked", "secret-pattern"), hostile("strange"), 7] });
    expect(list.map((c) => c.id)).toEqual(["c1", "s-masked"]);
    expect(JSON.stringify(list)).not.toContain(SECRET);
    expect(stripClipList(null)).toEqual([]);
    expect(stripClipList({ clips: "x" })).toEqual([]);
    for (const change of [clipChangeOf({ type: "clip.captured", clip: hostile("masked") }), stripChange({ type: "captured", clip: hostile("blocked", "os-private") })]) {
      expect(change?.type).toBe("captured");
      expect(JSON.stringify(change)).not.toContain(SECRET);
      expect(JSON.stringify(change)).not.toContain("b".repeat(64));
    }
    expect(stripChange({ type: "deleted", id: "c1", extra: SECRET })).toEqual({ type: "deleted", id: "c1" });
    expect(stripChange({ type: "captured", clip: hostile("strange") })).toBeNull();
    expect(stripChange({ type: "other" })).toBeNull();
  });
});
