// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseNote, titleOf, parseLinks, parseTags, collectTags, parseAliases, parseTasks, parseHeadings, parseHighlights, parseQuotes, parseCallouts,
} from "./index";
import { appDir, fixtureBytes, utf8 } from "../../test/t2-helpers";

type Json = Record<string, unknown>;
const expected = JSON.parse(readFileSync(join(appDir, "test", "fixtures", "expected.json"), "utf8")) as Record<string, Json>;
const paths = Object.keys(expected).filter((k) => !k.startsWith("_"));
const note = (s: string) => parseNote(utf8(s));

describe("10 hand-written fixtures", () => {
  it("there are exactly 10", () => expect(paths).toHaveLength(10));
  for (const p of paths) {
    describe(p, () => {
      const e = expected[p];
      const n = parseNote(fixtureBytes(p));
      const list = (k: string) => (e[k] as Json[] | undefined) ?? [];
      it("title", () => expect(titleOf(n, p)).toBe(e.title));
      it("aliases", () => expect(parseAliases(n)).toEqual((e.aliases as string[] | undefined) ?? []));
      it("tags merged with front-matter, case-insensitive dedupe", () => expect(collectTags(n)).toEqual((e.tags as string[] | undefined) ?? []));
      it("inline tags with lines", () => expect(parseTags(n)).toEqual(list("inlineTags")));
      it("links and embeds with lines", () =>
        expect(parseLinks(n).map(({ raw, ...rest }) => (void raw, rest))).toEqual(
          list("links").map((l) => ({ heading: null, block: null, label: null, ...l })),
        ));
      it("tasks", () => expect(parseTasks(n).map(({ text, done, line }) => ({ text, done, line }))).toEqual(list("tasks")));
      it("highlights", () => expect(parseHighlights(n)).toEqual(list("highlights")));
      it("quotes", () => expect(parseQuotes(n)).toEqual(list("quotes")));
      it("callouts", () => expect(parseCallouts(n)).toEqual(list("callouts").map((c) => ({ fold: null, ...c }))));
      it("headings", () => expect(parseHeadings(n)).toEqual(list("headings")));
    });
  }
});

describe("link syntax", () => {
  it("raw holds the exact source text of the link", () => {
    const l = parseLinks(note("a [[Note#Head|label]] b ![[x.png]] c [t](p.md)\n"));
    expect(l.map((x) => x.raw)).toEqual(["[[Note#Head|label]]", "![[x.png]]", "[t](p.md)"]);
  });
  it("links in document order, several per line", () => {
    expect(parseLinks(note("[[A]] [[B]]\n[[C]]\n")).map((l) => [l.target, l.line])).toEqual([["A", 1], ["B", 1], ["C", 2]]);
  });
  it("heading and label together; block ids", () => {
    const [l] = parseLinks(note("[[Note#Head|label]]\n"));
    expect(l).toMatchObject({ target: "Note", heading: "Head", label: "label", block: null });
    expect(parseLinks(note("[[Note#^abc-1]]\n"))[0]).toMatchObject({ target: "Note", heading: null, block: "abc-1" });
  });
  it("same-note links [[#Heading]] have an empty target", () => expect(parseLinks(note("[[#Intro]]\n"))[0]).toMatchObject({ target: "", heading: "Intro" }));
  it("markdown images are embeds; web, mailto and #-only links are not note links", () => {
    const l = parseLinks(note("![alt](pics/a.png) [w](https://example.com) [m](mailto:x@example.com) [h](#top)\n"));
    expect(l.map((x) => [x.type, x.embed, x.target])).toEqual([["markdown", true, "pics/a.png"]]);
  });
  it("percent-encoded markdown targets are decoded (A)", () => expect(parseLinks(note("[x](My%20Note.md)\n"))[0].target).toBe("My Note.md"));
  it("angle-bracket markdown targets with spaces", () => expect(parseLinks(note("[x](<My Note.md>)\n"))[0].target).toBe("My Note.md"));
  it("nothing in fenced or inline code", () => expect(parseLinks(note("`[[a]]`\n```\n[[b]]\n```\n[[c]]\n")).map((l) => l.target)).toEqual(["c"]));
  it("front-matter is not scanned for links", () => expect(parseLinks(note("---\nrelated: \"[[Hidden]]\"\n---\n[[Shown]]\n")).map((l) => [l.target, l.line])).toEqual([["Shown", 4]]));
  it("an unclosed [[ is not a link", () => expect(parseLinks(note("[[open and never closed\nnext\n"))).toEqual([]));
  it("accepts a plain string (body only, lines from 1)", () => expect(parseLinks("x\n[[A]]\n")[0]).toMatchObject({ target: "A", line: 2 }));
});

describe("tags", () => {
  it("nested, with - and _ and digits", () => expect(parseTags(note("#a/b/c #x-y #z_1 #q9\n")).map((t) => t.tag)).toEqual(["a/b/c", "x-y", "z_1", "q9"]));
  it("punctuation after a tag is not part of it", () => expect(parseTags(note("(#a), #b. #c: #d/ end\n")).map((t) => t.tag)).toEqual(["a", "b", "c", "d"]));
  it("not a tag: digits only, mid-word, heading marker, empty", () => expect(parseTags(note("# Head\n#12 abc#def # x ##\n"))).toEqual([]));
  it("not inside code, inline code or URLs", () =>
    expect(parseTags(note("`#no` https://e.example/p#no <https://e.example/#no>\n```\n#no\n```\n#yes\n")).map((t) => [t.tag, t.line])).toEqual([["yes", 5]]));
  it("tag at the very start of a line is a tag", () => expect(parseTags(note("#start\n")).map((t) => t.tag)).toEqual(["start"]));
  it("unicode letters allowed", () => expect(parseTags(note("#café #設計\n")).map((t) => t.tag)).toEqual(["café", "設計"]));
  it("front-matter lines are not scanned for inline tags", () => expect(parseTags(note("---\ntitle: x #notatag\n---\n#real\n"))).toEqual([{ tag: "real", line: 4 }]));
  it("collectTags merges front-matter first, dedupes case-insensitively keeping first spelling", () =>
    expect(collectTags(note("---\ntags: [Alpha, beta]\n---\n#alpha #Gamma #BETA #gamma #a/B #A/b\n"))).toEqual(["Alpha", "beta", "Gamma", "a/B"]));
  it("front-matter tags: block list, flow list, comma string, single string, leading #", () => {
    expect(collectTags(note("---\ntags:\n  - one\n  - two\n---\n"))).toEqual(["one", "two"]);
    expect(collectTags(note("---\ntags: [one, two]\n---\n"))).toEqual(["one", "two"]);
    expect(collectTags(note("---\ntags: one, two\n---\n"))).toEqual(["one", "two"]);
    expect(collectTags(note("---\ntags: solo\n---\n"))).toEqual(["solo"]);
    expect(collectTags(note("---\ntags: ['#hash', plain]\n---\n"))).toEqual(["hash", "plain"]);
  });
  it("flow and block lists in the fixtures", () => {
    expect(collectTags(parseNote(fixtureBytes("Odd/flow-list.md")))).toEqual(["alpha", "beta gamma", "Delta"]);
    expect(collectTags(parseNote(fixtureBytes("Odd/block-list.md")))).toEqual(["one", "two/nested"]);
  });
  it("aliases: flow, block, single string, none", () => {
    expect(parseAliases(parseNote(fixtureBytes("Odd/flow-list.md")))).toEqual(["Flow note", "fl"]);
    expect(parseAliases(parseNote(fixtureBytes("Odd/block-list.md")))).toEqual(["First alias", "Second alias"]);
    expect(parseAliases(note("---\naliases: Only\n---\n"))).toEqual(["Only"]);
    expect(parseAliases(note("plain\n"))).toEqual([]);
  });
});

describe("tasks, highlights, quotes, callouts, headings", () => {
  it("task fields: indent, status char, bullet kinds; uppercase X is done", () => {
    const t = parseTasks(note("- [ ] a\n  * [X] b\n\t+ [x] c\n"));
    expect(t.map((x) => [x.text, x.done, x.line])).toEqual([["a", false, 1], ["b", true, 2], ["c", true, 3]]);
  });
  it("only a space, x or X is a status; [-] and [/] are not tasks (A)", () => expect(parseTasks(note("- [-] no\n- [/] no\n- [] no\n"))).toEqual([]));
  it("tasks inside code or callouts: code excluded, callout tasks included (A)", () =>
    expect(parseTasks(note("```\n- [ ] in code\n```\n> [!todo]\n> - [ ] in callout\n")).map((t) => t.line)).toEqual([5]));
  it("highlights: several per line, not across lines, not empty, not in code", () =>
    expect(parseHighlights(note("==a== and ==b c==\n====\n==open\nend==\n`==x==`\n"))).toEqual([{ text: "a", line: 1 }, { text: "b c", line: 1 }]));
  it("quotes: a callout is not a quote; a blank line ends a quote", () =>
    expect(parseQuotes(note("> a\n>b\n\n> [!note]\n> c\n> d\n"))).toEqual([{ text: "a\nb", line: 1, endLine: 2 }]));
  it("callout type is lowercased; custom types allowed; no body gives empty body", () =>
    expect(parseCallouts(note("> [!My-Type] T\n"))).toEqual([{ type: "my-type", title: "T", fold: null, body: "", line: 1, endLine: 1 }]));
  it("callouts end at the first line without >", () =>
    expect(parseCallouts(note("> [!note]\n> in\nout\n> [!tip]\n> in2\n")).map((c) => [c.type, c.line, c.endLine])).toEqual([["note", 1, 2], ["tip", 4, 5]]));
  it("nested callouts are one outer callout (A)", () =>
    expect(parseCallouts(note("> [!note] Outer\n> > [!tip] Inner\n> > x\n")).map((c) => c.type)).toEqual(["note"]));
  it("headings: closing hashes stripped, needs a space, max level 6, setext ignored (A), not in code", () =>
    expect(parseHeadings(note("# A #\n##B\n####### x\nSetext\n---\n```\n# no\n```\n## ok\n")).map((h) => [h.level, h.text, h.line])).toEqual([[1, "A", 1], [2, "ok", 9]]));
  it("a heading marker without text is not a heading (A)", () => expect(parseHeadings(note("#\n##   \n"))).toEqual([]));
  it("CRLF lines carry no \\r in text", () => {
    const n = note("# H\r\n- [ ] t\r\n> [!n] T\r\n> b\r\n==h==\r\n[[L]]\r\n#tg\r\n");
    expect(parseHeadings(n)[0].text).toBe("H");
    expect(parseTasks(n)[0].text).toBe("t");
    expect(parseCallouts(n)[0]).toMatchObject({ title: "T", body: "b" });
    expect(parseHighlights(n)[0].text).toBe("h");
    expect(parseLinks(n)[0]).toMatchObject({ target: "L", line: 6 });
    expect(parseTags(n)).toEqual([{ tag: "tg", line: 7 }]);
  });
  it("line numbers count front-matter lines and ignore the BOM", () => {
    const n = parseNote(fixtureBytes("Odd/bom.md"));
    expect(parseHeadings(n)[0].line).toBe(7);
  });
  it("every fixture parses without throwing", () => {
    for (const p of ["Odd/empty.md", "Odd/whitespace-only.md", "Odd/unclosed-front-matter.md", "Odd/no-trailing-newline.md", "Odd/crlf-bom-no-fm.md"]) {
      const n = parseNote(fixtureBytes(p));
      for (const f of [parseLinks, parseTags, parseTasks, parseHeadings, parseHighlights, parseQuotes, parseCallouts]) expect(() => f(n)).not.toThrow();
    }
  });
  it("last line without a newline is still parsed", () => expect(parseTags(parseNote(fixtureBytes("Odd/no-trailing-newline.md")))).toEqual([{ tag: "word", line: 2 }]));
});
