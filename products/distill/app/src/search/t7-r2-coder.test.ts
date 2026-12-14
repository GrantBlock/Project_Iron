// SPDX-License-Identifier: AGPL-3.0-only
// Coder tests (Hrongar, T7 round 2): review r1 should-fix 2 (match lines only when read) and nit 1 (dotted İ highlight).
// Lydia's acceptance tests are in test/t7-*.
import { describe, expect, it } from "vitest";
import { createSearchIndex } from "./engine";

describe("T7 round 2 (coder)", () => {
  it("Quick open marks the typed letters of a title with a letter whose lower case is longer (İ)", () => {
    const ix = createSearchIndex();
    ix.update({ library: "l", path: "İstanbul notes.md", scope: "local" }, "# İstanbul notes\n\nbody\n");
    const h = ix.quickOpen("stan").hits[0]!;
    expect(h.via).toBe("title");
    expect(h.ranges).toEqual([[1, 5]]);
    expect(h.title.slice(1, 5)).toBe("stan");
    // Without such a letter the range is as before.
    ix.update({ library: "l", path: "Istanbul.md", scope: "local" }, "# Istanbul\n");
    expect(ix.quickOpen("istanbul").hits.find((x) => x.path === "Istanbul.md")!.ranges).toEqual([[0, 8]]);
  });

  it("a hit's match lines are the same whether read first or late, and equal a plain copy", () => {
    const ix = createSearchIndex();
    for (let i = 0; i < 300; i++) ix.update({ library: "l", path: `n${i}.md`, scope: "local" }, `# Note ${i}\n\npump one\nother\npump two ${i}\n`);
    const hits = ix.search("pump");
    expect(hits).toHaveLength(300);
    const late = hits[250]!;
    expect(late.matchCount).toBe(2);
    expect(late.matches.map((m) => m.text)).toEqual(["pump one", `pump two ${late.path.slice(1, -3)}`]);
    expect(late.matches[0]!.line).toBe(3);
    expect(JSON.parse(JSON.stringify(hits[0]))).toEqual({ ...hits[0] });
  });
});
