// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { clipAge, clipImageName, fragBlock, fragNoteBody, fragSource, joltLink, joltTarget, listableClips, summaryQuote } from "../src/integrations/model";
import { findJoltLinks } from "../src/sidebar/joltLinks";
import { JAM_QUOTE, JAM_SUMMARY, LINK_LOCAL, LINK_SHARED, PICK_LOCAL, PICK_SHARED } from "./t9-fixtures";

// T9 acceptance (Lydia, before the code): the pure helpers of `src/integrations/model.ts` (test/T9-CONTRACT.md "Pure helpers"). No DOM, no bridge.

describe("Jolt links (O4): a link to the Jolt path, never a copy", () => {
  it("joltTarget is jolt://<scope>/<path> with each path segment percent-encoded and the slashes kept", () => {
    expect(joltTarget("shared", "Drawings/Line 3/Line3_infeed_layout.pdf")).toBe("jolt://shared/Drawings/Line%203/Line3_infeed_layout.pdf");
    expect(joltTarget("local", "pc-1/Desktop/guide-measurements.xlsx")).toBe("jolt://local/pc-1/Desktop/guide-measurements.xlsx");
    expect(joltTarget("shared", "A/B (rev 2)/x [1] #2 100%.pdf")).toBe("jolt://shared/A/B%20%28rev%202%29/x%20%5B1%5D%20%232%20100%25.pdf");
  });

  it("joltLink is [name](target) for the two picks of the fixtures", () => {
    expect(joltLink(PICK_SHARED)).toBe(LINK_SHARED);
    expect(joltLink(PICK_LOCAL)).toBe(LINK_LOCAL);
  });

  it("the label keeps the name but never breaks the link: [ ] are escaped, a line break becomes a space", () => {
    expect(joltLink({ scope: "shared", path: "A/x.pdf", name: "plan [rev 2].pdf" })).toBe("[plan \\[rev 2\\].pdf](jolt://shared/A/x.pdf)");
    expect(joltLink({ scope: "shared", path: "A/x.pdf", name: "two\nlines.pdf" })).toBe("[two lines.pdf](jolt://shared/A/x.pdf)");
  });

  it("T4's finder reads every link the helper writes: scope, target and one link per call, also for awkward names", () => {
    for (const pick of [PICK_SHARED, PICK_LOCAL, { scope: "local" as const, path: "pc-1/Desktop/B (1)/a [x] #1.pdf", name: "a [x] #1.pdf" }]) {
      const links = findJoltLinks(`before ${joltLink(pick)} after`);
      expect(links, pick.path).toHaveLength(1);
      expect(links[0].scope).toBe(pick.scope);
      expect(links[0].target).toBe(joltTarget(pick.scope, pick.path));
    }
  });
});

describe("clips: secrets are never listed", () => {
  const clips = [{ id: "a" }, { id: "b", secret: true }, { id: "c", secret: false }, { id: "d" }, { id: "e", secret: "yes" }, { id: "f", secret: 1 }];
  it("listableClips drops every clip whose `secret` is set to anything but false or absent (defence in depth, A), in order, and does not change its input", () => {
    const before = JSON.stringify(clips);
    expect(listableClips(clips).map((c) => c.id)).toEqual(["a", "c", "d"]);
    expect(JSON.stringify(clips)).toBe(before);
    expect(listableClips([])).toEqual([]);
  });
});

describe("clipImageName: a clip image is saved as clip-YYYY-MM-DD-HHMM[-n].<ext> (A)", () => {
  const at = new Date(2026, 11, 14, 9, 5);
  it("local time, minute resolution, png by default", () => {
    expect(clipImageName(at, [], "image/png")).toBe("clip-2026-12-14-0905.png");
    expect(clipImageName(at, [])).toBe("clip-2026-12-14-0905.png");
  });
  it("a taken name gets -2, -3; the first has no number", () => {
    expect(clipImageName(at, ["clip-2026-12-14-0905.png"], "image/png")).toBe("clip-2026-12-14-0905-2.png");
    expect(clipImageName(at, ["clip-2026-12-14-0905.png", "clip-2026-12-14-0905-2.png"], "image/png")).toBe("clip-2026-12-14-0905-3.png");
  });
  it("the extension follows the clip's type like T5's paste: jpeg -> jpg, webp, gif; unknown -> png", () => {
    expect(clipImageName(at, [], "image/jpeg")).toBe("clip-2026-12-14-0905.jpg");
    expect(clipImageName(at, [], "image/webp")).toBe("clip-2026-12-14-0905.webp");
    expect(clipImageName(at, [], "image/gif")).toBe("clip-2026-12-14-0905.gif");
    expect(clipImageName(at, [], "application/octet-stream")).toBe("clip-2026-12-14-0905.png");
  });
});

describe("clipAge: the card's age text, as design's '12 min', '5 h', '2 d'", () => {
  const now = Date.parse("2026-12-14T12:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();
  it("under a minute 'now'; minutes; hours; days", () => {
    expect(clipAge(ago(20_000), now)).toBe("now");
    expect(clipAge(ago(12 * 60_000), now)).toBe("12 min");
    expect(clipAge(ago(59 * 60_000), now)).toBe("59 min");
    expect(clipAge(ago(60 * 60_000), now)).toBe("1 h");
    expect(clipAge(ago(5 * 3600_000 + 59_000), now)).toBe("5 h");
    expect(clipAge(ago(24 * 3600_000), now)).toBe("1 d");
    expect(clipAge(ago(2 * 24 * 3600_000 + 3600_000), now)).toBe("2 d");
  });
  it("a time in the future or a bad date is 'now', never NaN", () => {
    expect(clipAge(new Date(now + 60_000).toISOString(), now)).toBe("now");
    expect(clipAge("not a date", now)).toBe("now");
  });
});

describe("Frag: the summary is a quote block, the front matter names the session", () => {
  it("summaryQuote prefixes every line with '> ' and a blank line with '>'; no trailing newline; CRLF input becomes LF", () => {
    expect(summaryQuote(JAM_SUMMARY)).toBe(JAM_QUOTE);
    expect(summaryQuote("One line.")).toBe("> One line.");
    expect(summaryQuote("a\r\n\r\nb")).toBe("> a\n>\n> b");
    expect(summaryQuote("  indented\n\n\nafter two blanks\n")).toBe(">   indented\n>\n>\n> after two blanks");
  });

  it("fragSource is { app: 'frag', ref: <session id> }", () => {
    expect(fragSource("L3-jam")).toEqual({ app: "frag", ref: "L3-jam" });
  });

  it("fragBlock: the shots' embeds first (one per line), a blank line, then the quote; each part alone has no blank lines around it", () => {
    const shots = ["jam-shot-1.png", "jam-shot-2.png"];
    expect(fragBlock({ notePath: "Projects/Conveyor retrofit.md", shots, summary: JAM_SUMMARY })).toBe(
      ["![[Conveyor retrofit.assets/jam-shot-1.png]]", "![[Conveyor retrofit.assets/jam-shot-2.png]]", "", JAM_QUOTE].join("\n"),
    );
    expect(fragBlock({ notePath: "A.md", shots, summary: null })).toBe("![[A.assets/jam-shot-1.png]]\n![[A.assets/jam-shot-2.png]]");
    expect(fragBlock({ notePath: "A.md", shots: [], summary: "Short." })).toBe("> Short.");
    expect(fragBlock({ notePath: "A.md", shots: [], summary: null })).toBe("");
  });

  it("fragNoteBody (New note from Frag session): '# <title>', a blank line, the quote, a final newline; no shots", () => {
    expect(fragNoteBody({ title: "Line 3 jam review", summary: JAM_SUMMARY })).toBe(`# Line 3 jam review\n\n${JAM_QUOTE}\n`);
    expect(fragNoteBody({ title: "Drive sizing", summary: "" })).toBe("# Drive sizing\n");
  });
});
