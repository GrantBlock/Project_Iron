// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findJoltLinks, newLocalJoltLinks } from "../src/sidebar/joltLinks";
import { compareItems, pushRecent, RECENT_MAX, sidebarKey, splitSidebarKey } from "../src/sidebar/model";

// T4 acceptance (Lydia): the pure helpers of the sidebar. Contract: test/T4-CONTRACT.md ("Behaviour" 8 and 9; names below).
//   src/sidebar/model.ts      sidebarKey(library, path), splitSidebarKey(key), compareItems(a, b), pushRecent(list, key), RECENT_MAX = 20
//   src/sidebar/joltLinks.ts  findJoltLinks(text), newLocalJoltLinks(before, after)

describe("sidebar keys", () => {
  it("join a library id and a path with a colon and split back; a library root has an empty path", () => {
    expect(sidebarKey("lib-local", "Projects/Pump.md")).toBe("lib-local:Projects/Pump.md");
    expect(sidebarKey("lib-local", "")).toBe("lib-local:");
    expect(splitSidebarKey("lib-local:Projects/Pump.md")).toEqual({ library: "lib-local", path: "Projects/Pump.md" });
    expect(splitSidebarKey("lib-shared:")).toEqual({ library: "lib-shared", path: "" });
  });
});

describe("item order: folders first, then notes, each case-insensitive by name", () => {
  it("sorts a mixed list", () => {
    const items = [
      { name: "Index.md", kind: "file" as const },
      { name: "zeta", kind: "dir" as const },
      { name: "apple.md", kind: "file" as const },
      { name: "Projects", kind: "dir" as const },
      { name: "Archive", kind: "dir" as const },
      { name: "Line 3 guides.md", kind: "file" as const },
    ];
    expect([...items].sort(compareItems).map((i) => i.name)).toEqual(["Archive", "Projects", "zeta", "apple.md", "Index.md", "Line 3 guides.md"]);
  });
});

describe("recent list", () => {
  it("puts the newest first, never repeats a key, keeps at most 20", () => {
    expect(RECENT_MAX).toBe(20);
    let list: string[] = [];
    for (let i = 1; i <= 25; i++) list = pushRecent(list, `lib:N${i}.md`);
    expect(list).toHaveLength(20);
    expect(list[0]).toBe("lib:N25.md");
    expect(list.at(-1)).toBe("lib:N6.md");
    expect(pushRecent(list, "lib:N10.md").slice(0, 2)).toEqual(["lib:N10.md", "lib:N25.md"]);
    expect(pushRecent(list, "lib:N10.md")).toHaveLength(20);
  });
  it("does not change the list it is given", () => {
    const list = ["a:1.md"];
    pushRecent(list, "a:2.md");
    expect(list).toEqual(["a:1.md"]);
  });
});

describe("Jolt links (O4)", () => {
  const text = "A [drawing](jolt://local/C/Specs/drawing.pdf) and [sheet](jolt://shared/Plant/sheet.xlsx) and [web](https://example.com/x) and [[Wiki]].";
  it("finds jolt:// links with their scope, target, label and position", () => {
    const links = findJoltLinks(text);
    expect(links.map((l) => [l.scope, l.target, l.label])).toEqual([
      ["local", "jolt://local/C/Specs/drawing.pdf", "drawing"],
      ["shared", "jolt://shared/Plant/sheet.xlsx", "sheet"],
    ]);
    for (const l of links) expect(text.slice(l.from, l.to)).toContain(l.target);
  });
  it("finds nothing in text without them, and not inside inline code", () => {
    expect(findJoltLinks("no links [x](https://example.com)")).toEqual([]);
    expect(findJoltLinks("code `[a](jolt://local/x.pdf)` here")).toEqual([]);
  });
  it("newLocalJoltLinks returns only the Local links that the new text added", () => {
    const before = "see [a](jolt://local/one.pdf)";
    const after = "see [a](jolt://local/one.pdf) and [b](jolt://local/two.pdf) and [c](jolt://shared/three.pdf)";
    expect(newLocalJoltLinks(before, after).map((l) => l.target)).toEqual(["jolt://local/two.pdf"]);
    expect(newLocalJoltLinks(after, after)).toEqual([]);
    expect(newLocalJoltLinks("", "plain")).toEqual([]);
  });
});
