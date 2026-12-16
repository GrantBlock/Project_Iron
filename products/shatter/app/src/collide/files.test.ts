import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseAnnotations } from "../../../../collide/app/src/io/markupStore";
import { annotationsJson } from "../../tests/fixtures/collide/make";
import { collideThreadKey, fileKind, isInsideFolder, saveTarget } from "./files";

// S2 acceptance (Lydia, written before the code): the pure file rules shared by the page and main. Contract: ../../../tickets/S2-CONTRACT.md section 2.

describe("S2 fileKind", () => {
  it("names the three things a Collide tab opens, case-insensitively", () => {
    expect(fileKind("board.collide")).toBe("collide");
    expect(fileKind("BOARD.COLLIDE")).toBe("collide");
    expect(fileKind("source.png")).toBe("png");
    expect(fileKind("Shot.PNG")).toBe("png");
    expect(fileKind("notes.md")).toBe("markdown");
    expect(fileKind("README.MD")).toBe("markdown");
  });
  it("anything else is null (no PDF in S2, no Markdown look-alikes)", () => {
    for (const n of ["a.pdf", "a.txt", "a.collide.exe", "a.md.exe", "collide", ".md", "a.jpg", ""]) expect(fileKind(n), n).toBeNull();
  });
});

describe("S2 saveTarget: where Save writes, and in which format", () => {
  it("a .collide file saves to itself as a Collide package", () => {
    expect(saveTarget("/s/x/clips/c1/board.collide")).toEqual({ file: "/s/x/clips/c1/board.collide", format: "collide" });
  });
  it("a Markdown file saves to itself as Markdown (never as a package)", () => {
    expect(saveTarget("/s/x/clips/c1/notes.md")).toEqual({ file: "/s/x/clips/c1/notes.md", format: "markdown" });
    expect(saveTarget("C:\\Docs\\Collide\\Markups\\notes.md")).toEqual({ file: "C:\\Docs\\Collide\\Markups\\notes.md", format: "markdown" });
  });
  it("a PNG snip saves as a .collide beside it (same folder, same name, new extension); the PNG is never the target", () => {
    expect(saveTarget("/s/x/clips/c1/source.png")).toEqual({ file: "/s/x/clips/c1/source.collide", format: "collide" });
    expect(saveTarget("C:\\Docs\\Collide\\Markups\\2026-12-16_board\\source.PNG")).toEqual({ file: "C:\\Docs\\Collide\\Markups\\2026-12-16_board\\source.collide", format: "collide" });
  });
  it("an unsupported name has no target", () => {
    expect(saveTarget("/s/x/a.pdf")).toBeNull();
    expect(saveTarget("/s/x/a")).toBeNull();
  });
});

describe("S2 collideThreadKey: Frag's thread key for a Collide tab (A)", () => {
  it("is collide:<file name>, from either separator", () => {
    expect(collideThreadKey("/s/x/clips/c1/board.collide")).toBe("collide:board.collide");
    expect(collideThreadKey("C:\\a\\b\\notes.md")).toBe("collide:notes.md");
    expect(collideThreadKey("plain.collide")).toBe("collide:plain.collide");
  });
});

describe("S2 isInsideFolder: the one containment rule main uses (text first; symlinks are main's second check)", () => {
  const posix = path.posix;
  const win = path.win32;
  it("a file in the folder or below it is inside", () => {
    expect(isInsideFolder(posix, "/save/s1", "/save/s1/clips/c1/a.collide")).toBe(true);
    expect(isInsideFolder(win, "C:\\save\\s1", "C:\\save\\s1\\clips\\c1\\a.collide")).toBe(true);
  });
  it("the folder itself is not a file inside it", () => {
    expect(isInsideFolder(posix, "/save/s1", "/save/s1")).toBe(false);
  });
  it("`..` that climbs out is outside, however it is spelled", () => {
    expect(isInsideFolder(posix, "/save/s1", "/save/s1/../s2/a.collide")).toBe(false);
    expect(isInsideFolder(posix, "/save/s1", "/save/s1/clips/../../../etc/a.collide")).toBe(false);
    expect(isInsideFolder(win, "C:\\save\\s1", "C:\\save\\s1\\..\\s2\\a.collide")).toBe(false);
    expect(isInsideFolder(posix, "/save/s1", "/save/s1/clips/../a.collide")).toBe(true); // stays inside
  });
  it("a sibling that merely shares the prefix is outside", () => {
    expect(isInsideFolder(posix, "/save/s1", "/save/s10/a.collide")).toBe(false);
    expect(isInsideFolder(win, "C:\\save\\s1", "C:\\save\\s10\\a.collide")).toBe(false);
  });
  it("another drive is outside (Windows)", () => {
    expect(isInsideFolder(win, "C:\\save\\s1", "D:\\save\\s1\\a.collide")).toBe(false);
    expect(isInsideFolder(win, "C:\\save\\s1", "\\\\server\\share\\save\\s1\\a.collide")).toBe(false);
  });
  it("Windows paths compare without case", () => {
    expect(isInsideFolder(win, "C:\\Save\\S1", "c:\\save\\s1\\a.collide")).toBe(true);
  });
  it("a relative path or an empty one is never inside", () => {
    expect(isInsideFolder(posix, "/save/s1", "a.collide")).toBe(false);
    expect(isInsideFolder(posix, "/save/s1", "")).toBe(false);
    expect(isInsideFolder(win, "C:\\save\\s1", "a.collide")).toBe(false);
  });
});

describe("S2 snip annotations: Collide's own parser reads what Shatter hands it (Planner S2 answer 1)", () => {
  it("the fixture annotations.json parses with Collide's parseAnnotations (imported read only) into the snip's shapes", () => {
    expect(parseAnnotations(annotationsJson(1)).shapes).toHaveLength(1);
    expect(parseAnnotations(annotationsJson(3)).shapes).toHaveLength(3);
    expect(parseAnnotations(annotationsJson(0)).shapes).toHaveLength(0);
  });
  it("a text Collide cannot parse throws Collide's MarkupError (the page shows its cause-and-fix text in the toast)", () => {
    expect(() => parseAnnotations("{ not json")).toThrow(/Could not open markup|JSON|annotations/i);
  });
});
