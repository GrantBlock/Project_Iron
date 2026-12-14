// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createLinkIndex } from "../src/index/links";
import { planRename, type RenamePlan } from "../src/index/rename";
import { maskLinks } from "./t6-fixtures";

// T6 acceptance (Lydia, before the code): the pure part of "renaming a note updates links in every note of the library".
// `planRename(files, from, to)` says which notes change and how; the app applies it as one batch (e2e/t6-links.spec.ts).
// The byte diff is limited to link text: every edit's `after` equals its `before` once the links are blanked (`maskLinks`).
// Contract: test/T6-CONTRACT.md "src/index/rename.ts".

const L = (...l: string[]) => l.join("\n");
const REN: Record<string, string> = {
  "Projects/Pump.md": L("---", "aliases: [PSK]", "---", "# Pump", "", "## Spacing", "", "Self: [[Pump#Spacing|me]] and [here](Pump.md#Spacing) and `[[Pump]]`.", "Sibling: [[Sibling]] and [sib](Sibling.md).", ""),
  "Projects/Sibling.md": "# Sibling\n\nBack: [[Pump]]\n",
  "Archive/Sibling.md": "# Sibling\n\nArchive copy. [[Pump]]\n",
  "Projects/Meeting.md": "# Meeting\n",
  "Index.md": "# Index\r\n\r\n[[Pump]] [[pump|label]] [[Pump#Spacing]] [[Pump#^blk|blk]] ![[Pump]] [[PSK]] [[Projects/Pump]] [[Pump.md]]\r\n[md](Projects/Pump.md) [enc](<Projects/Pump.md#Spacing>) [ghost](Projects/Ghost.md)\r\n```\r\n[[Pump]]\r\n```\r\n",
  "Archive/Plan.md": "# Plan\n\nBack: [[Pump]] and [p](../Projects/Pump.md) and [[Other]]\n",
  "Other.md": "# Other\n\n[[Plan]]\n",
  "Bom.md": "﻿# Bom\n\n[[Pump]]\n",
};

const edits = (p: RenamePlan) => Object.fromEntries(p.edits.map((e) => [e.path, e]));
const afterOf = (p: RenamePlan, path: string) => p.edits.find((e) => e.path === path)!.after;

describe("rename Projects/Pump.md to Projects/Pump skid.md", () => {
  const plan = planRename(REN, "Projects/Pump.md", "Projects/Pump skid.md");
  it("names the notes that change, by their path after the move, sorted; notes without a link to it are not in the list", () => {
    expect(plan.from).toBe("Projects/Pump.md");
    expect(plan.to).toBe("Projects/Pump skid.md");
    expect(plan.edits.map((e) => e.path)).toEqual(["Archive/Plan.md", "Archive/Sibling.md", "Bom.md", "Index.md", "Projects/Pump skid.md", "Projects/Sibling.md"]);
  });
  it("[[Old]] becomes [[New]]; |label, #heading and #^block stay; the case the link was written in does not matter; ![[embed]] and [[Old.md]] follow", () => {
    expect(afterOf(plan, "Index.md")).toBe(
      "# Index\r\n\r\n[[Pump skid]] [[Pump skid|label]] [[Pump skid#Spacing]] [[Pump skid#^blk|blk]] ![[Pump skid]] [[PSK]] [[Projects/Pump skid]] [[Pump skid.md]]\r\n[md](Projects/Pump%20skid.md) [enc](<Projects/Pump skid.md#Spacing>) [ghost](Projects/Ghost.md)\r\n```\r\n[[Pump]]\r\n```\r\n",
    );
  });
  it("an alias link is not touched (the alias still resolves); neither is a link in code, a link to nothing, or the front matter", () => {
    const a = afterOf(plan, "Index.md");
    expect(a).toContain("[[PSK]]");
    expect(a).toContain("```\r\n[[Pump]]\r\n```");
    expect(a).toContain("[ghost](Projects/Ghost.md)");
    expect(afterOf(plan, "Projects/Pump skid.md")).toContain("aliases: [PSK]");
    expect(afterOf(plan, "Projects/Pump skid.md")).toContain("`[[Pump]]`");
  });
  it("relative Markdown links are updated too: the new file name is percent-encoded (spaces), the #heading and the <angle form> are kept; ../ stays", () => {
    expect(afterOf(plan, "Archive/Plan.md")).toBe("# Plan\n\nBack: [[Pump skid]] and [p](../Projects/Pump%20skid.md) and [[Other]]\n");
  });
  it("the renamed note's own links to itself follow; its other links stay (still the same notes from the same folder)", () => {
    expect(afterOf(plan, "Projects/Pump skid.md")).toBe(L("---", "aliases: [PSK]", "---", "# Pump", "", "## Spacing", "", "Self: [[Pump skid#Spacing|me]] and [here](Pump%20skid.md#Spacing) and `[[Pump]]`.", "Sibling: [[Sibling]] and [sib](Sibling.md).", ""));
  });
  it("CRLF and a BOM are kept byte for byte", () => {
    expect(afterOf(plan, "Index.md").split("\r\n").length).toBe(REN["Index.md"].split("\r\n").length);
    expect(afterOf(plan, "Index.md").replace(/\r\n/g, "")).not.toContain("\n");
    expect(afterOf(plan, "Bom.md")).toBe("﻿# Bom\n\n[[Pump skid]]\n");
  });
  it("the byte diff is limited to link text: with the links blanked, before and after are the same", () => {
    for (const e of plan.edits) {
      expect(e.before, e.path).toBe(e.path === plan.to ? REN[plan.from] : REN[e.path]);
      expect(maskLinks(e.after), e.path).toBe(maskLinks(e.before));
      expect(e.after, e.path).not.toBe(e.before);
    }
  });
  it("`changes` counts the links rewritten in each note", () => {
    const e = edits(plan);
    expect(e["Index.md"].changes).toBe(9);
    expect(e["Projects/Pump skid.md"].changes).toBe(2);
    expect(e["Archive/Plan.md"].changes).toBe(2);
    expect(e["Projects/Sibling.md"].changes).toBe(1);
    expect(e["Bom.md"].changes).toBe(1);
  });
});

describe("move Projects/Pump.md to Archive/Pump.md (same name, other folder)", () => {
  const plan = planRename(REN, "Projects/Pump.md", "Archive/Pump.md");
  it("only what no longer resolves is rewritten: bare names that are still unique stay byte for byte", () => {
    expect(plan.edits.map((e) => e.path)).toEqual(["Archive/Plan.md", "Archive/Pump.md", "Index.md"]);
    const a = afterOf(plan, "Index.md");
    expect(a).toContain("[[Pump]] [[pump|label]] [[Pump#Spacing]] [[Pump#^blk|blk]] ![[Pump]] [[PSK]]");
    expect(a).toContain("[[Pump.md]]");
  });
  it("a link that named the folder gets the new folder; so do the Markdown links, angle form kept", () => {
    expect(afterOf(plan, "Index.md")).toContain("[[Archive/Pump]]");
    expect(afterOf(plan, "Index.md")).toContain("[md](Archive/Pump.md) [enc](<Archive/Pump.md#Spacing>) [ghost](Projects/Ghost.md)");
    expect(afterOf(plan, "Archive/Plan.md")).toBe("# Plan\n\nBack: [[Pump]] and [p](Pump.md) and [[Other]]\n");
  });
  it("the moved note's own links keep pointing at the same notes: [[Sibling]] and (Sibling.md) meant Projects/Sibling, which is no longer next to it", () => {
    expect(afterOf(plan, "Archive/Pump.md")).toBe(L("---", "aliases: [PSK]", "---", "# Pump", "", "## Spacing", "", "Self: [[Pump#Spacing|me]] and [here](Pump.md#Spacing) and `[[Pump]]`.", "Sibling: [[Projects/Sibling]] and [sib](../Projects/Sibling.md).", ""));
  });
  it("a bare name that is still unique in the library is not rewritten, so notes that only said [[Pump]] are not in the list", () => {
    expect(plan.edits.map((e) => e.path)).not.toContain("Projects/Sibling.md");
    expect(plan.edits.map((e) => e.path)).not.toContain("Archive/Sibling.md");
    expect(plan.edits.map((e) => e.path)).not.toContain("Bom.md");
  });
  it("byte diff limited to link text", () => {
    for (const e of plan.edits) expect(maskLinks(e.after), e.path).toBe(maskLinks(e.before));
  });
});

describe("the new name already exists in another folder: the shortest path that is unique (A)", () => {
  const plan = planRename(REN, "Archive/Plan.md", "Archive/Meeting.md");
  it("[[Plan]] becomes [[Archive/Meeting]], not an ambiguous [[Meeting]]", () => {
    expect(plan.edits.map((e) => e.path)).toEqual(["Other.md"]);
    expect(afterOf(plan, "Other.md")).toBe("# Other\n\n[[Archive/Meeting]]\n");
  });
});

describe("nothing to do", () => {
  it("renaming only the case: every link still resolves, so no note changes", () => {
    expect(planRename(REN, "Projects/Pump.md", "Projects/pump.md").edits).toEqual([]);
  });
  it("renaming to the same path changes nothing", () => {
    expect(planRename(REN, "Projects/Pump.md", "Projects/Pump.md").edits).toEqual([]);
  });
  it("a note nobody links to: no edits; a note with links of its own: they stay unless the move breaks them", () => {
    expect(planRename(REN, "Other.md", "Other 2.md").edits.map((e) => e.path)).toEqual(["Archive/Plan.md"]);
    expect(planRename(REN, "Bom.md", "Bom 2.md").edits).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A property over a little web of notes with the same names in several folders: whatever is renamed or moved, every link
// to it still lands on it, the moved note's own links still land on the same notes, and no other link's text changes.
// ---------------------------------------------------------------------------------------------------------------------
describe("every rename and move of a small web keeps every link pointing at the same note", () => {
  const PATHS = ["X.md", "a/X.md", "b/X.md", "a/Y.md", "c/d/Y.md", "b/Z.md", "W.md"];
  const rel = (from: string, to: string): string => {
    const f = from.split("/").slice(0, -1);
    const t = to.split("/");
    let i = 0;
    while (i < f.length && i < t.length - 1 && f[i] === t[i]) i++;
    return [...f.slice(i).map(() => ".."), ...t.slice(i)].join("/");
  };
  const stemOf = (p: string) => p.split("/").pop()!.replace(/\.md$/, "");
  const folderOf = (p: string) => p.split("/").slice(0, -1).join("/");
  const web = (): Record<string, string> => {
    const files: Record<string, string> = {};
    for (const p of PATHS) {
      const names = [...new Set(PATHS.map(stemOf))].map((n) => `[[${n}]]`).join(" ");
      const qualified = PATHS.filter((q) => q.includes("/")).map((q) => `[[${q.replace(/\.md$/, "")}]]`).join(" ");
      const partial = "[[d/Y]] [[Y]] [[Wally|alias]]";
      const mds = PATHS.filter((q) => q !== p).map((q) => `[m](${rel(p, q)})`).join(" ");
      const rooted = PATHS.map((q) => `[r](${q})`).join(" ");
      files[p] = L(p === "W.md" ? "---\naliases: [Wally]\n---" : "---\ntags: [t]\n---", `# ${stemOf(p)}`, "", names, qualified, partial, mds, rooted, "");
    }
    return files;
  };
  const apply = (files: Record<string, string>, plan: RenamePlan) => {
    const out = { ...files };
    const text = out[plan.from];
    delete out[plan.from];
    out[plan.to] = text;
    for (const e of plan.edits) out[e.path] = e.after;
    return out;
  };
  const cases: [string, string][] = [];
  for (const p of PATHS) {
    for (const name of ["X", "Y", "Z", "V", "W"]) {
      const to = (folderOf(p) ? folderOf(p) + "/" : "") + name + ".md";
      if (to !== p && !PATHS.includes(to)) cases.push([p, to]);
    }
    for (const folder of ["", "a", "b", "c/d", "e", "a/b"]) {
      const to = (folder ? folder + "/" : "") + stemOf(p) + ".md";
      if (to !== p && !PATHS.includes(to)) cases.push([p, to]);
    }
  }
  it("covers a few dozen plans", () => {
    expect(cases.length).toBeGreaterThan(30);
  });
  it.each(cases)("%s -> %s", (from, to) => {
    const files = web();
    const plan = planRename(files, from, to);
    const after = apply(files, plan);
    const before = createLinkIndex(files);
    const next = createLinkIndex(after);
    for (const e of plan.edits) {
      expect(e.before).toBe(e.path === to ? files[from] : files[e.path]);
      expect(maskLinks(e.after), `${e.path}: only link text may differ`).toBe(maskLinks(e.before));
      expect(e.after).not.toBe(e.before);
    }
    expect(next.counts().links, "no link added or lost").toBe(before.counts().links);
    for (const n of before.notes()) {
      const q = n.path === from ? to : n.path;
      const m = next.note(q)!;
      expect(m.links).toHaveLength(n.links.length);
      n.links.forEach((l, i) => {
        const was = before.resolve(n.path, l);
        const now = next.resolve(q, m.links[i]);
        const meantMoved = was.status === "resolved" && was.path === from;
        if (was.status === "resolved") {
          const sameNote = was.path === from ? to : was.path;
          if (meantMoved || n.path === from) expect({ link: l.raw, in: n.path, now: now.status === "resolved" ? now.path : null }).toEqual({ link: l.raw, in: n.path, now: sameNote });
        }
        const changed = m.links[i].raw !== l.raw;
        if (was.status === "unresolved") expect(changed, `${n.path}: ${l.raw} pointed nowhere and is left alone`).toBe(false);
        if (changed) expect(meantMoved || n.path === from, `${n.path}: the link ${l.raw} changed but did not need to`).toBe(true);
        if (changed && was.status === "resolved") {
          // minimal churn: a link whose old text still reaches the right note from its new place is left as it was
          const stillThere = next.resolve(q, { target: l.target, heading: l.heading, block: l.block, type: l.type });
          expect(stillThere.status === "resolved" && stillThere.path === (was.path === from ? to : was.path), `${n.path}: ${l.raw} still resolved, so it was not to be rewritten`).toBe(false);
        }
      });
    }
  });
});
