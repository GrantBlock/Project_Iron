// SPDX-License-Identifier: AGPL-3.0-only
// T8 (Hrongar): the Picker's pure rules.
import { describe, expect, it } from "vitest";
import type { Clip, Item, PinnedClip } from "../contract";
import { accepts, cardMeta, clipEntry, clipMime, itemEntry, mimeMatches, okResult, pickerTitle, pinEntry, saveNameOk, selectionText, sourcesOf } from "./model";

const NOW = Date.parse("2026-12-13T10:00:00.000Z");
const item: Item = {
  id: "i-1",
  scope: "shared",
  name: "shot.png",
  kind: "file",
  mime: "image/png",
  size: 4,
  sha256: "",
  path: "/T8/shot.png",
  sourceDevice: "dev-1",
  sourceApp: "frag",
  createdAt: "2026-12-13T09:58:00.000Z",
  modifiedAt: "2026-12-13T09:58:00.000Z",
  trashed: false,
  tags: [],
  format: "plain",
};
const clip = (over: Partial<Clip> = {}): Clip =>
  ({ id: "c-1", deviceId: "dev-2", sourceApp: "other-app", capturedAt: "2026-12-13T09:00:00.000Z", type: "text", content: "synthetic", preview: "synthetic", size: 9, sha256: "", filter: { status: "clean" }, ...over }) as Clip;

describe("picker model", () => {
  it("a long purpose is cut so the host's name stays in view", () => {
    const t = pickerTitle({ hostApp: "frag", purpose: "x".repeat(200), mode: "pick" });
    expect(t.startsWith("Jolt — choose for Frag: ")).toBe(true);
    expect(Array.from(t.slice("Jolt — choose for Frag: ".length))).toHaveLength(80);
  });

  it("titles name the host by its label and the purpose; save says save", () => {
    expect(pickerTitle({ hostApp: "frag", purpose: "Add photo", mode: "pick" })).toBe("Jolt — choose for Frag: Add photo");
    expect(pickerTitle({ hostApp: "shatter", purpose: "Pin", mode: "save" })).toBe("Jolt — save for Shatter: Pin");
  });

  it("accept globs: */*, type/*, exact; empty takes everything", () => {
    expect(mimeMatches("*/*", "text/plain")).toBe(true);
    expect(mimeMatches("image/*", "image/png")).toBe(true);
    expect(mimeMatches("image/*", "imagex/png")).toBe(false);
    expect(mimeMatches("text/markdown", "text/markdown")).toBe(true);
    expect(mimeMatches("text/markdown", "text/plain")).toBe(false);
    expect(accepts([], "application/zip")).toBe(true);
    expect(accepts(["text/markdown", "image/png"], "image/png")).toBe(true);
  });

  it("clips count as image/png, text/plain, text/markdown or octet-stream", () => {
    expect(clipMime("image")).toBe("image/png");
    expect(clipMime("snip")).toBe("image/png");
    expect(clipMime("text")).toBe("text/plain");
    expect(clipMime("markdown")).toBe("text/markdown");
    expect(clipMime("file")).toBe("application/octet-stream");
  });

  it("a masked or blocked clip never becomes an entry", () => {
    expect(clipEntry(clip({ filter: { status: "masked", reason: "secret-pattern" }, content: undefined }))).toBeNull();
    expect(clipEntry(clip({ filter: { status: "blocked", reason: "os-private" }, content: undefined }))).toBeNull();
    expect(clipEntry(clip())).toMatchObject({ kind: "clip", scope: "clip", mime: "text/plain", name: "synthetic" });
  });

  it("card meta and the selection line read like the prototype's", () => {
    const names = new Map([["dev-1", "pc-1"]]);
    const e = itemEntry(item);
    expect(cardMeta(e, names, NOW)).toBe("pc-1 · frag · 2 min");
    expect(selectionText(e, names)).toBe("shot.png · Shared · from pc-1");
    expect(selectionText(null, names)).toBe("Nothing selected");
    expect(selectionText(clipEntry(clip()), names)).toBe("synthetic · Clipboard · from dev-2");
  });

  it("a pin is a clip entry named by its label", () => {
    const pin: PinnedClip = { id: "p-1", clipId: "c-1", type: "text", content: "x", sourceDevice: "dev-1", sourceApp: "jolt", capturedAt: item.createdAt, pinnedBy: "dev-1", pinnedAt: item.createdAt, label: "keep" };
    expect(pinEntry(pin)).toMatchObject({ kind: "clip", id: "p-1", name: "keep", at: item.createdAt });
  });

  it("save names: not empty, no slash or backslash, not . or ..", () => {
    for (const bad of ["", "  ", "a/b", "a\\b", ".", "..", "con.txt", "NUL", "com1.log", "x.txt:s", "name.", "name ", "a\u0000b", "a*b", "a\u202eb.txt"]) expect(saveNameOk(bad), bad).toBe(false);
    for (const good of ["snip (2).png", "console.txt", "com10.txt", "a.b.txt", "Résumé.md"]) expect(saveNameOk(good), good).toBe(true);
  });

  it("the result carries one entry; sources keep the host's order without repeats", () => {
    expect(okResult("r-1", itemEntry(item))).toEqual({ requestId: "r-1", status: "ok", items: [{ kind: "item", item }] });
    expect(sourcesOf({ sources: ["shared", "recent", "shared"] })).toEqual(["shared", "recent"]);
    expect(sourcesOf({ sources: [] })).toEqual(["recent", "clipboard", "local", "shared"]);
  });
});
