// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment jsdom
// Coder tests (Hrongar, T6): the small helpers under the contract's modules. Lydia's acceptance tests are in test/t6-*.
import { describe, expect, it } from "vitest";
import { bodyLineOffset, frontMatterRange, refOf } from "../editor/workspace";
import { encodeMdPath, relativePath, uniqueForm } from "./forms";
import { isAttachmentTarget, normalizePath } from "./links";
import { buildTagTree, visibleRows } from "./tags";

const enc = (s: string) => new TextEncoder().encode(s);

describe("link forms", () => {
  const paths = ["A.md", "x/A.md", "y/x/A.md", "B.md"];
  it("shortest unique form, at least the asked folder parts, /path when no suffix is unique", () => {
    expect(uniqueForm(paths, "B.md")).toBe("B");
    expect(uniqueForm(paths, "B.md", 1)).toBe("B");
    expect(uniqueForm(paths, "y/x/A.md")).toBe("y/x/A");
    expect(uniqueForm(paths, "A.md")).toBe("/A");
    expect(uniqueForm(paths, "x/A.md")).toBe("/x/A");
  });
  it("relative paths and Markdown encoding", () => {
    expect(relativePath("a/b/N.md", "a/c/M.md")).toBe("../c/M.md");
    expect(relativePath("N.md", "a/M.md")).toBe("a/M.md");
    expect(encodeMdPath("a b/(c).md", false)).toBe("a%20b/%28c%29.md");
    expect(encodeMdPath("a b.md", true)).toBe("a b.md");
    expect(normalizePath("a/./b/../c")).toBe("a/c");
    expect(normalizePath("../x")).toBeNull();
  });
  it("attachment targets", () => {
    expect(isAttachmentTarget("pic.png")).toBe(true);
    expect(isAttachmentTarget("Rev 1.2")).toBe(false);
    expect(isAttachmentTarget("Note.md")).toBe(false);
    expect(isAttachmentTarget("Note")).toBe(false);
  });
});

describe("editor helpers", () => {
  it("refOf splits heading and block", () => {
    expect(refOf("Note#Head")).toEqual({ target: "Note", heading: "Head", block: null, type: "wiki" });
    expect(refOf("Note#^b1")).toEqual({ target: "Note", heading: null, block: "b1", type: "wiki" });
    expect(refOf(" Note ")).toEqual({ target: "Note", heading: null, block: null, type: "wiki" });
  });
  it("front matter range, even when it does not parse; body line offset", () => {
    expect(frontMatterRange("---\na: 1\n---\nbody")).toEqual({ start: 4, end: 9 });
    expect(frontMatterRange("---\na: [\n---\nbody")).toEqual({ start: 4, end: 9 });
    expect(frontMatterRange("no fm")).toBeNull();
    expect(bodyLineOffset(enc("---\na: 1\n---\n# H\n"))).toBe(3);
    expect(bodyLineOffset(enc("﻿---\r\na: 1\r\n---\r\n# H\r\n"))).toBe(3);
    expect(bodyLineOffset(enc("# H\n"))).toBe(0);
    expect(bodyLineOffset(null)).toBe(0);
  });
});

describe("tag rows", () => {
  it("children only under an expanded parent, in order, with depth", () => {
    const tree = buildTagTree([["a/b", "c"], ["a"]]);
    expect(visibleRows(tree, () => false).map((r) => [r.node.tag, r.depth])).toEqual([["a", 0], ["c", 0]]);
    expect(visibleRows(tree, (t) => t === "a").map((r) => [r.node.tag, r.depth, r.node.own])).toEqual([["a", 0, 1], ["a/b", 1, 1], ["c", 0, 1]]);
  });
});
