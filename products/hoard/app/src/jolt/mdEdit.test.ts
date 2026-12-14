// H8 (Hrongar): the toolbar's edits and the new file's name.
import { describe, expect, it, vi } from "vitest";
vi.mock("../client", () => ({ getClient: () => ({}) }));
import { applyTool, newMdName, plainEtag } from "./mdEdit";

const T = "alpha beta\nitem\nlast";

describe("applyTool", () => {
  it("bold and link wrap the selection", () => {
    expect(applyTool("bold", T, 6, 10).text).toBe("alpha **beta**\nitem\nlast");
    expect(applyTool("link", T, 6, 10)).toEqual({ text: "alpha [beta](url)\nitem\nlast", start: 13, end: 16 });
  });
  it("without a selection they insert a placeholder at the caret, selected", () => {
    expect(applyTool("bold", "ab", 1)).toEqual({ text: "a**bold**b", start: 3, end: 7 });
    expect(applyTool("link", "ab", 2).text).toBe("ab[text](url)");
  });
  it("heading, list and checkbox mark the caret's line", () => {
    expect(applyTool("heading", T, 13).text).toBe("alpha beta\n## item\nlast");
    expect(applyTool("list", T, 13).text).toBe("alpha beta\n- item\nlast");
    expect(applyTool("checkbox", T, 13).text).toBe("alpha beta\n- [ ] item\nlast");
    expect(applyTool("heading", T, 0).text).toBe("## " + T);
    expect(applyTool("list", T, 11).text).toBe("alpha beta\n- item\nlast"); // caret at the line's start
    expect(applyTool("list", "", 0)).toEqual({ text: "- ", start: 2, end: 2 });
  });
  it("a reversed or out-of-range selection is clamped", () => {
    expect(applyTool("bold", "abc", 99, 1).text).toBe("a**bc**");
  });
});

describe("newMdName", () => {
  it("adds .md once, trims, and replaces slashes", () => {
    expect(newMdName(" meeting ")).toBe("meeting.md");
    expect(newMdName("second.md")).toBe("second.md");
    expect(newMdName("Second.MD")).toBe("Second.MD");
    expect(newMdName("a/b")).toBe("a_b.md");
    expect(newMdName("   ")).toBe("");
  });
});

it("plainEtag strips W/ and quotes", () => {
  expect(plainEtag('W/"etag-3"')).toBe("etag-3");
  expect(plainEtag(null)).toBe("");
});
