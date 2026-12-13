// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import type { Clip, PinnedClip } from "../contract";
import { LABEL_MAX, canPin, mergeClipboard, normalizeLabel, pinAsClip, pinRequest, stripPeer } from "./pins";

// T7 acceptance (Lydia, written before the code): the pure logic of Pinned, Recent and Other PCs in the Clipboard panel (SPEC
// screen 3, terms "Pinned clip" and "Peer pull", J4, J5). Contract: test/T7-CONTRACT.md section 7. Synthetic data only.

const HASH = "0".repeat(64);
const ME = "dev-1";
let n = 0;
function clip(o: Partial<Clip> & { content?: string } = {}): Clip {
  n += 1;
  const content = o.content;
  return {
    id: `c${n}`,
    deviceId: ME,
    sourceApp: "other-app",
    capturedAt: "2026-12-13T10:00:00.000Z",
    type: "text",
    ...(content !== undefined ? { content } : {}),
    preview: content ?? "",
    size: content?.length ?? 0,
    sha256: HASH,
    filter: { status: "clean" },
    ...o,
  } as Clip;
}
function pin(o: Partial<PinnedClip> & { clipId: string }): PinnedClip {
  n += 1;
  return {
    id: `p${n}`,
    type: "text",
    content: `content of ${o.clipId}`,
    sourceDevice: ME,
    sourceApp: "other-app",
    capturedAt: "2026-12-13T10:00:00.000Z",
    pinnedBy: ME,
    pinnedAt: "2026-12-13T10:05:00.000Z",
    ...o,
  } as PinnedClip;
}
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("normalizeLabel", () => {
  it("trims, and gives undefined for nothing (no label key is sent for an empty field)", () => {
    expect(normalizeLabel("  Pump curve notes  ")).toBe("Pump curve notes");
    expect(normalizeLabel("")).toBeUndefined();
    expect(normalizeLabel("   \t ")).toBeUndefined();
  });
  it("squeezes runs of white space and drops control characters", () => {
    expect(normalizeLabel("a   b\t\tc")).toBe("a b c");
    expect(normalizeLabel("a\u0000b\u001fc")).toBe("abc");
    expect(normalizeLabel("line1\nline2")).toBe("line1 line2");
  });
  it(`cuts at ${LABEL_MAX} characters and trims again`, () => {
    expect(LABEL_MAX).toBe(80);
    expect(normalizeLabel("x".repeat(200))).toBe("x".repeat(80));
    expect(normalizeLabel(`${"x".repeat(79)} yyyy`)).toBe("x".repeat(79));
  });
});

describe("canPin", () => {
  it("is true for a clean text or markdown clip with content, and a clean image or snip with a blob, while connected", () => {
    expect(canPin(clip({ content: "hello" }), "connected")).toBe(true);
    expect(canPin(clip({ type: "markdown", content: "# t" }), "connected")).toBe(true);
    expect(canPin(clip({ type: "image", blobRef: "b1" }), "connected")).toBe(true);
    expect(canPin(clip({ type: "snip", blobRef: "b2" }), "connected")).toBe(true);
  });
  it("is false while Netting is unreachable or not yet connected (J2: pins are on Netting core)", () => {
    expect(canPin(clip({ content: "hello" }), "unreachable")).toBe(false);
    expect(canPin(clip({ content: "hello" }), "connecting")).toBe(false);
  });
  it("is false for every masked, blocked or unknown-status clip (SPEC Security)", () => {
    for (const f of [
      { status: "masked", reason: "secret-pattern", rule: "r" },
      { status: "blocked", reason: "os-private" },
      { status: "blocked", reason: "app-denylist" },
      { status: "blocked", reason: "size-limit" },
      { status: "weird" },
    ]) {
      expect(canPin(clip({ filter: f as Clip["filter"] }), "connected")).toBe(false);
      expect(canPin(clip({ content: "sneaky", filter: f as Clip["filter"] }), "connected")).toBe(false);
    }
  });
  it("is false for a text clip without content, an image without a blob, and a file clip (A: files are not pinned in Run 1)", () => {
    expect(canPin(clip({ type: "text" }), "connected")).toBe(false);
    expect(canPin(clip({ type: "markdown", content: "" }), "connected")).toBe(false);
    expect(canPin(clip({ type: "image" }), "connected")).toBe(false);
    expect(canPin(clip({ type: "file", blobRef: "b3" }), "connected")).toBe(false);
  });
});

describe("pinRequest (the body of POST /v1/pins)", () => {
  it("is { clip, pinnedBy } for a clean text clip, with the label only when there is one", () => {
    const c = clip({ content: "hello" });
    expect(pinRequest(c, ME)).toEqual({ clip: c, pinnedBy: ME });
    expect(Object.keys(pinRequest(c, ME)).sort()).toEqual(["clip", "pinnedBy"]);
    expect(pinRequest(c, ME, "Pump curve")).toEqual({ clip: c, pinnedBy: ME, label: "Pump curve" });
  });
  it("normalizes the label and leaves it out when it is empty", () => {
    const c = clip({ content: "hello" });
    expect(pinRequest(c, ME, "  spaced   out ").label).toBe("spaced out");
    expect("label" in pinRequest(c, ME, "   ")).toBe(false);
    expect("label" in pinRequest(c, ME, undefined)).toBe(false);
  });
  it("carries an image's bytes as blobBase64", () => {
    const c = clip({ type: "image", blobRef: "b1" });
    expect(pinRequest(c, ME, undefined, "AAEC").blobBase64).toBe("AAEC");
    expect("blobBase64" in pinRequest(clip({ content: "t" }), ME)).toBe(false);
  });
  it("throws for a clip that cannot be pinned, whatever else is passed (nothing is built for a stub)", () => {
    expect(() => pinRequest(clip({ filter: { status: "masked", reason: "secret-pattern", rule: "r" } }), ME)).toThrow();
    expect(() => pinRequest(clip({ filter: { status: "blocked", reason: "os-private" } }), ME, "label")).toThrow();
    expect(() => pinRequest(clip({ type: "text" }), ME)).toThrow();
  });
  it("does not change the clip it was given", () => {
    const c = clip({ content: "hello" });
    const before = JSON.stringify(c);
    pinRequest(c, ME, "x");
    expect(JSON.stringify(c)).toBe(before);
  });
});

describe("pinAsClip (a pin as the filters and rows see it)", () => {
  it("maps the pin to a clean Clip: id is the clip's id, device is the source device, preview is the first 200 characters", () => {
    const long = "L".repeat(300);
    const p = pin({ id: "pin-9", clipId: "clip-9", content: long, sourceDevice: "dev-2", sourceApp: "claude-code", capturedAt: "2026-12-13T09:00:00.000Z" });
    const c = pinAsClip(p);
    expect(c.id).toBe("clip-9");
    expect(c.deviceId).toBe("dev-2");
    expect(c.sourceApp).toBe("claude-code");
    expect(c.capturedAt).toBe("2026-12-13T09:00:00.000Z");
    expect(c.type).toBe("text");
    expect(c.content).toBe(long);
    expect(c.preview).toBe("L".repeat(200));
    expect(c.filter).toEqual({ status: "clean" });
  });
  it("keeps the blob reference of an image pin and has no content", () => {
    const c = pinAsClip(pin({ clipId: "i1", type: "image", content: undefined, blobRef: "pinblob-1" }));
    expect(c.type).toBe("image");
    expect(c.blobRef).toBe("pinblob-1");
    expect("content" in c).toBe(false);
  });
});

describe("mergeClipboard", () => {
  it("puts pins in Pinned (newest pin first), this PC's clips in Recent (newest capture first) and other PCs' clips in peers", () => {
    const a = clip({ id: "a", capturedAt: "2026-12-13T10:00:00.000Z", content: "a" });
    const b = clip({ id: "b", capturedAt: "2026-12-13T10:02:00.000Z", content: "b" });
    const p1 = pin({ id: "p-old", clipId: "x1", pinnedAt: "2026-12-12T08:00:00.000Z" });
    const p2 = pin({ id: "p-new", clipId: "x2", pinnedAt: "2026-12-13T08:00:00.000Z" });
    const q1 = clip({ id: "q1", deviceId: "dev-2", capturedAt: "2026-12-13T09:00:00.000Z", preview: "" });
    const q2 = clip({ id: "q2", deviceId: "dev-3", capturedAt: "2026-12-13T09:30:00.000Z", preview: "" });
    const r = mergeClipboard({ recent: [a, b], pins: [p1, p2], peers: [q1, q2], thisDeviceId: ME });
    expect(ids(r.pinned)).toEqual(["p-new", "p-old"]);
    expect(ids(r.recent)).toEqual(["b", "a"]);
    expect(ids(r.peers)).toEqual(["q2", "q1"]);
  });
  it("shows a clip that is both recent and pinned once, in Pinned (the prototype moves it)", () => {
    const a = clip({ id: "a", content: "a" });
    const b = clip({ id: "b", content: "b" });
    const r = mergeClipboard({ recent: [a, b], pins: [pin({ id: "pa", clipId: "a" })], peers: [], thisDeviceId: ME });
    expect(ids(r.pinned)).toEqual(["pa"]);
    expect(ids(r.recent)).toEqual(["b"]);
  });
  it("keeps one pinned row per clip: the newest pin wins when two PCs pinned the same clip", () => {
    const older = pin({ id: "p1", clipId: "same", pinnedAt: "2026-12-13T08:00:00.000Z" });
    const newer = pin({ id: "p2", clipId: "same", pinnedAt: "2026-12-13T08:30:00.000Z" });
    const r = mergeClipboard({ recent: [], pins: [older, newer], peers: [], thisDeviceId: ME });
    expect(ids(r.pinned)).toEqual(["p2"]);
  });
  it("lists a pin whose source clip is gone from the history (pins never expire, J5)", () => {
    const r = mergeClipboard({ recent: [], pins: [pin({ id: "p1", clipId: "gone" })], peers: [], thisDeviceId: ME });
    expect(ids(r.pinned)).toEqual(["p1"]);
    expect(r.recent).toEqual([]);
  });
  it("leaves a peer clip out when it is pinned, when it is this PC's own, when it is listed twice, and when it is a stub", () => {
    const pinnedPeer = clip({ id: "pp", deviceId: "dev-2", preview: "" });
    const own = clip({ id: "own", deviceId: ME, preview: "" });
    const dup1 = clip({ id: "dup", deviceId: "dev-2", capturedAt: "2026-12-13T09:00:00.000Z", preview: "" });
    const dup2 = clip({ id: "dup", deviceId: "dev-2", capturedAt: "2026-12-13T09:00:00.000Z", preview: "" });
    const stub = clip({ id: "stub", deviceId: "dev-3", filter: { status: "masked", reason: "secret-pattern", rule: "r" }, preview: "" });
    const ok = clip({ id: "ok", deviceId: "dev-3", preview: "" });
    const r = mergeClipboard({ recent: [], pins: [pin({ id: "p-pp", clipId: "pp", sourceDevice: "dev-2" })], peers: [pinnedPeer, own, dup1, dup2, stub, ok], thisDeviceId: ME });
    expect(ids(r.peers).sort()).toEqual(["dup", "ok"]);
    expect(ids(r.pinned)).toEqual(["p-pp"]);
  });
  it("does not change its inputs and returns new arrays", () => {
    const recent = [clip({ id: "a", content: "a" })];
    const pins = [pin({ id: "p1", clipId: "z" })];
    const peers = [clip({ id: "q", deviceId: "dev-2", preview: "" })];
    const snapshot = JSON.stringify({ recent, pins, peers });
    const r = mergeClipboard({ recent, pins, peers, thisDeviceId: ME });
    expect(JSON.stringify({ recent, pins, peers })).toBe(snapshot);
    expect(r.recent).not.toBe(recent);
    expect(r.pinned).not.toBe(pins);
    expect(r.peers).not.toBe(peers);
  });
  it("copes with empty input", () => {
    expect(mergeClipboard({ recent: [], pins: [], peers: [], thisDeviceId: ME })).toEqual({ pinned: [], recent: [], peers: [] });
  });
});

describe("stripPeer (what the page keeps of another PC's clip before Pull)", () => {
  it("drops content, blobRef and preview, keeps the metadata", () => {
    const raw = clip({ id: "q", deviceId: "dev-2", sourceApp: "shatter", content: "SECRET-BODY", blobRef: "blob-q", preview: "SECRET-BODY", size: 11 });
    const s = stripPeer(raw);
    expect(s).not.toBeNull();
    expect(JSON.stringify(s)).not.toContain("SECRET-BODY");
    expect(s).toMatchObject({ id: "q", deviceId: "dev-2", sourceApp: "shatter", type: "text", size: 11, preview: "", filter: { status: "clean" } });
    expect("content" in s!).toBe(false);
    expect("blobRef" in s!).toBe(false);
  });
  it("gives null for a masked, blocked or unknown-status clip and for anything that is not a clip (never listed, never pulled)", () => {
    expect(stripPeer(clip({ filter: { status: "masked", reason: "secret-pattern", rule: "r" } }))).toBeNull();
    expect(stripPeer(clip({ filter: { status: "blocked", reason: "os-private" } }))).toBeNull();
    expect(stripPeer({ nope: 1 } as unknown as Clip)).toBeNull();
    expect(stripPeer(null as unknown as Clip)).toBeNull();
  });
  it("does not change its input", () => {
    const raw = clip({ id: "q", deviceId: "dev-2", content: "body" });
    stripPeer(raw);
    expect(raw.content).toBe("body");
  });
});
