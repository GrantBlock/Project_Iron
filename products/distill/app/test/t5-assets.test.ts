// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assetEmbed, assetFileName, assetsFolderOf, pasteImageName } from "../src/editor/assets";

// T5 acceptance (Lydia, before the code): attachment names and links. Contract: test/T5-CONTRACT.md "src/editor/assets.ts".
// `now` is a Date; the stamp is the PC's local time (A), so the tests build it from local parts.
const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi, 30);

describe("pasteImageName: paste-YYYY-MM-DD-HHMM[-n].png", () => {
  it("formats the local date and time, zero padded", () => {
    expect(pasteImageName(at(2026, 12, 13, 9, 5), [])).toBe("paste-2026-12-13-0905.png");
    expect(pasteImageName(at(2027, 1, 2, 23, 59), [])).toBe("paste-2027-01-02-2359.png");
    expect(pasteImageName(at(2026, 12, 13, 0, 0), [])).toBe("paste-2026-12-13-0000.png");
  });

  it("adds -2, -3 when the name is taken in the same folder (A: the first has no number)", () => {
    const now = at(2026, 12, 12, 9, 12);
    expect(pasteImageName(now, ["paste-2026-12-12-0912.png"])).toBe("paste-2026-12-12-0912-2.png");
    expect(pasteImageName(now, ["paste-2026-12-12-0912.png", "paste-2026-12-12-0912-2.png"])).toBe("paste-2026-12-12-0912-3.png");
  });

  it("ignores other names and other minutes", () => {
    const now = at(2026, 12, 12, 9, 12);
    expect(pasteImageName(now, ["paste-2026-12-12-0913.png", "other.png", "paste-2026-12-12-0912.jpg"])).toBe("paste-2026-12-12-0912.png");
  });

  it("matches the pattern the spec names", () => {
    expect(pasteImageName(at(2026, 12, 12, 9, 12), ["paste-2026-12-12-0912.png"])).toMatch(/^paste-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.png$/);
  });
});

describe("assetFileName: other dropped files keep their name (A)", () => {
  it("keeps a plain name", () => {
    expect(assetFileName("Line3_infeed_layout.pdf", [])).toBe("Line3_infeed_layout.pdf");
    expect(assetFileName("photo 1.png", [])).toBe("photo 1.png");
  });

  it("a taken name gets -2 before the extension", () => {
    expect(assetFileName("spec.pdf", ["spec.pdf"])).toBe("spec-2.pdf");
    expect(assetFileName("spec.pdf", ["spec.pdf", "spec-2.pdf"])).toBe("spec-3.pdf");
    expect(assetFileName("README", ["README"])).toBe("README-2");
  });

  it("removes characters a file name cannot hold and any folder part", () => {
    expect(assetFileName("a:b*c?.png", [])).toBe("abc.png");
    expect(assetFileName("C:\\Users\\x\\scan.png", [])).toBe("scan.png");
    expect(assetFileName("../../up.png", [])).toBe("up.png");
  });

  it("never returns an empty name", () => {
    expect(assetFileName("???", [])).not.toBe("");
    expect(assetFileName("", [])).not.toBe("");
  });
});

describe("assetsFolderOf and assetEmbed", () => {
  it("the folder sits beside the note, `<note minus .md>.assets`", () => {
    expect(assetsFolderOf("Pump skid notes.md")).toBe("Pump skid notes.assets");
    expect(assetsFolderOf("Projects/Conveyor retrofit.md")).toBe("Projects/Conveyor retrofit.assets");
  });

  it("the embed is the Obsidian form with the link relative to the note's folder: ![[<note>.assets/<file>]] (A)", () => {
    expect(assetEmbed("Pump skid notes.md", "paste-2026-12-13-0912.png")).toBe("![[Pump skid notes.assets/paste-2026-12-13-0912.png]]");
    expect(assetEmbed("Projects/Conveyor retrofit.md", "spec.pdf")).toBe("![[Conveyor retrofit.assets/spec.pdf]]");
  });
});
