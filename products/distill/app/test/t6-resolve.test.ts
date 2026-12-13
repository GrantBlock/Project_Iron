// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createLinkIndex, resolveAcross, type LinkRef } from "../src/index/links";
import { LIB_A, LIB_B, LIB_C, PUMP_TEXT, VAULT, lineOf } from "./t6-fixtures";

// T6 acceptance (Lydia, before the code): link resolution on the invented vault, as the ticket's first Acceptance bullet asks:
// name, alias, duplicate names in two folders (shortest path), heading and block links, unresolved. Pure functions, no disk.
// Contract: test/T6-CONTRACT.md "src/index/links.ts". The rules marked (A) there are the ticket's own where it has one,
// else the smallest that fits Obsidian.

const idx = createLinkIndex(VAULT);
const wiki = (target: string, extra: Partial<LinkRef> = {}): LinkRef => ({ target, type: "wiki", ...extra });
const md = (target: string, extra: Partial<LinkRef> = {}): LinkRef => ({ target, type: "markdown", ...extra });
const at = (from: string, link: LinkRef) => idx.resolve(from, link);
const PUMP = "Projects/Pump skid notes.md";

describe("by file name (case-insensitive)", () => {
  it("[[Name]] finds the note by its file name, from any folder", () => {
    for (const from of ["Index.md", "Archive/Old plan.md", "Projects/Deep/Wiring.md", PUMP]) {
      expect(at(from, wiki("Pump skid notes")), from).toMatchObject({ status: "resolved", path: PUMP, via: "name" });
    }
  });
  it("ignores case, and a trailing .md is allowed", () => {
    expect(at("Index.md", wiki("pump SKID notes"))).toMatchObject({ status: "resolved", path: PUMP, via: "name" });
    expect(at("Index.md", wiki("Pump skid notes.md"))).toMatchObject({ status: "resolved", path: PUMP, via: "name" });
    expect(at("Index.md", wiki("LINE 3 GUIDES"))).toMatchObject({ status: "resolved", path: "Line 3 guides.md" });
  });
  it("a dot inside a name is not an extension", () => {
    expect(at("Index.md", wiki("Rev 1.2"))).toMatchObject({ status: "resolved", path: "Rev 1.2.md", via: "name" });
  });
});

describe("by alias", () => {
  it("falls back to the aliases of the front matter, case-insensitive", () => {
    expect(at("Index.md", wiki("PSK"))).toMatchObject({ status: "resolved", path: PUMP, via: "alias" });
    expect(at("Index.md", wiki("psk"))).toMatchObject({ status: "resolved", path: PUMP, via: "alias" });
    expect(at("Index.md", wiki("CR retrofit"))).toMatchObject({ status: "resolved", path: "Projects/Conveyor retrofit.md", via: "alias" });
    expect(at("Index.md", wiki("Conveyor"))).toMatchObject({ status: "resolved", path: "Projects/Conveyor retrofit.md", via: "alias" });
    expect(at("Index.md", wiki("guides"))).toMatchObject({ status: "resolved", path: "Line 3 guides.md", via: "alias" });
  });
  it("a file name wins over an alias of another note", () => {
    // `Pump skid.md` exists and `Pump skid` is also an alias of the pump note: the file name wins (ticket: name, then alias).
    expect(at("Index.md", wiki("Pump skid"))).toMatchObject({ status: "resolved", path: "Pump skid.md", via: "name" });
  });
  it("two notes with the same alias: the one nearest the linking note, then fewest folders, then path order (A)", () => {
    expect(at("Index.md", wiki("Dup"))).toMatchObject({ path: "Alpha.md", via: "alias" });
    expect(at("Notes/Linker.md", wiki("Dup"))).toMatchObject({ path: "Alpha.md", via: "alias" });
  });
});

describe("duplicate names in two folders: shortest path (A)", () => {
  it("the note in the linking note's own folder wins", () => {
    expect(at("Projects/Standup.md", wiki("Meeting"))).toMatchObject({ path: "Projects/Meeting.md" });
    expect(at("Archive/Old plan.md", wiki("Meeting"))).toMatchObject({ path: "Archive/Meeting.md" });
  });
  it("else the note sharing the longest folder prefix with the linking note", () => {
    expect(at("Projects/Deep/Wiring.md", wiki("Meeting"))).toMatchObject({ path: "Projects/Meeting.md" });
  });
  it("else (no common folder) the path that sorts first; the same answer every time", () => {
    for (const from of ["Index.md", "Notes/Linker.md"]) expect(at(from, wiki("Meeting")), from).toMatchObject({ path: "Archive/Meeting.md" });
  });
  it("a folder part picks one: the end of the path matches, case-insensitive, with or without .md", () => {
    expect(at("Index.md", wiki("Projects/Meeting"))).toMatchObject({ path: "Projects/Meeting.md", via: "path" });
    expect(at("Index.md", wiki("Archive/Meeting"))).toMatchObject({ path: "Archive/Meeting.md", via: "path" });
    expect(at("Projects/Standup.md", wiki("archive/meeting.md"))).toMatchObject({ path: "Archive/Meeting.md", via: "path" });
    expect(at("Index.md", wiki("Deep/Wiring"))).toMatchObject({ path: "Projects/Deep/Wiring.md", via: "path" });
    expect(at("Index.md", wiki("Projects/Deep/Wiring"))).toMatchObject({ path: "Projects/Deep/Wiring.md", via: "path" });
  });
  it("a leading / is the library root: the exact path from there (how a note at the root is told apart from a namesake in a folder)", () => {
    expect(at("Projects/Standup.md", wiki("/Pump skid"))).toMatchObject({ path: "Pump skid.md", via: "path" });
    expect(at("Projects/Standup.md", wiki("/Projects/Meeting"))).toMatchObject({ path: "Projects/Meeting.md", via: "path" });
    expect(at("Index.md", wiki("/Meeting"))).toEqual({ status: "unresolved" });
    expect(at("Index.md", wiki("/Deep/Wiring"))).toEqual({ status: "unresolved" });
  });
  it("a folder part that matches no path end is unresolved", () => {
    expect(at("Index.md", wiki("Nope/Meeting"))).toEqual({ status: "unresolved" });
    expect(at("Index.md", wiki("Deep/Meeting"))).toEqual({ status: "unresolved" });
  });
});

describe("heading and block links", () => {
  const spacing = lineOf(PUMP_TEXT, "## Spacing rules");
  const wiring = lineOf(PUMP_TEXT, "## Wiring plan");
  const block = lineOf(PUMP_TEXT, "^b12");
  it("[[Note#Heading]] gives the heading's line (1-based, front matter counted), case-insensitive", () => {
    expect(at("Index.md", wiki("Pump skid notes", { heading: "Spacing rules" }))).toEqual({ status: "resolved", path: PUMP, via: "name", anchor: "found", line: spacing });
    expect(at("Index.md", wiki("Pump skid notes", { heading: "spacing RULES" }))).toMatchObject({ anchor: "found", line: spacing });
  });
  it("a closing ## of the heading is not part of its text; levels do not matter", () => {
    expect(at("Index.md", wiki("Pump skid notes", { heading: "Wiring plan" }))).toMatchObject({ anchor: "found", line: wiring });
    expect(at("Index.md", wiki("Pump skid notes", { heading: "Sub wiring" }))).toMatchObject({ anchor: "found", line: lineOf(PUMP_TEXT, "### Sub wiring") });
    expect(at("Index.md", wiki("Pump skid notes", { heading: "Pump skid notes" }))).toMatchObject({ anchor: "found", line: lineOf(PUMP_TEXT, "# Pump skid notes") });
  });
  it("[[Note#^id]] gives the line that ends with ^id", () => {
    expect(at("Index.md", wiki("Pump skid notes", { block: "b12" }))).toEqual({ status: "resolved", path: PUMP, via: "name", anchor: "found", line: block });
  });
  it("a heading or block the note does not have: the note still resolves, anchor is missing, line is null", () => {
    expect(at("Index.md", wiki("Pump skid notes", { heading: "Nope" }))).toEqual({ status: "resolved", path: PUMP, via: "name", anchor: "missing", line: null });
    expect(at("Index.md", wiki("Pump skid notes", { block: "zz9" }))).toEqual({ status: "resolved", path: PUMP, via: "name", anchor: "missing", line: null });
  });
  it("a heading of ANOTHER note is not found: the heading is looked up in the resolved note only", () => {
    expect(at("Index.md", wiki("Projects/Meeting", { heading: "Spacing rules" }))).toMatchObject({ path: "Projects/Meeting.md", anchor: "missing", line: null });
    expect(at("Index.md", wiki("Projects/Meeting", { heading: "Agenda" }))).toMatchObject({ path: "Projects/Meeting.md", anchor: "found", line: 3 });
  });
  it("[[#Heading]] (no note) is the linking note itself; the plain link without anchor has anchor none", () => {
    expect(at(PUMP, wiki("", { heading: "Spacing rules" }))).toMatchObject({ status: "resolved", path: PUMP, anchor: "found", line: spacing });
    expect(at(PUMP, wiki("", { block: "b12" }))).toMatchObject({ status: "resolved", path: PUMP, anchor: "found", line: block });
    expect(at("Index.md", wiki("Pump skid notes"))).toEqual({ status: "resolved", path: PUMP, via: "name", anchor: "none", line: null });
  });
  it("an alias link keeps its heading", () => {
    expect(at("Index.md", wiki("PSK", { heading: "Wiring plan" }))).toMatchObject({ path: PUMP, via: "alias", anchor: "found", line: wiring });
  });
});

describe("unresolved", () => {
  it("a name nobody has, an alias nobody has, an empty target without a note to point at", () => {
    expect(at("Index.md", wiki("Ghost note"))).toEqual({ status: "unresolved" });
    expect(at("Index.md", wiki("Ghost note", { heading: "Anything" }))).toEqual({ status: "unresolved" });
    expect(at("Index.md", wiki("Pump skid notes extra"))).toEqual({ status: "unresolved" });
  });
  it("a name that is only the beginning of another is not a match", () => {
    expect(at("Index.md", wiki("Pump"))).toEqual({ status: "unresolved" });
    expect(at("Index.md", wiki("Meet"))).toEqual({ status: "unresolved" });
  });
});

describe("standard Markdown links", () => {
  it("resolve relative to the linking note's folder, ../ included, and by an exact path from the library root", () => {
    expect(at("Projects/Standup.md", md("Meeting.md"))).toMatchObject({ path: "Projects/Meeting.md", via: "path" });
    expect(at("Projects/Standup.md", md("./Meeting.md"))).toMatchObject({ path: "Projects/Meeting.md", via: "path" });
    expect(at("Projects/Standup.md", md("../Archive/Meeting.md"))).toMatchObject({ path: "Archive/Meeting.md", via: "path" });
    expect(at("Projects/Standup.md", md("Deep/Wiring.md"))).toMatchObject({ path: "Projects/Deep/Wiring.md", via: "path" });
    expect(at("Index.md", md("Projects/Meeting.md"))).toMatchObject({ path: "Projects/Meeting.md", via: "path" });
    expect(at("Archive/Old plan.md", md("../Projects/Meeting.md"))).toMatchObject({ path: "Projects/Meeting.md" });
  });
  it("a relative path beats a note of the same name elsewhere", () => {
    expect(at("Archive/Old plan.md", md("Meeting.md"))).toMatchObject({ path: "Archive/Meeting.md", via: "path" });
  });
  it("a name without a folder falls back to the file name like [[Name]], as Obsidian does; ../ targets do not", () => {
    expect(at("Index.md", md("Line 3 guides.md"))).toMatchObject({ path: "Line 3 guides.md" });
    expect(at("Notes/Linker.md", md("Rev 1.2.md"))).toMatchObject({ path: "Rev 1.2.md" });
    expect(at("Projects/Standup.md", md("../Missing/Rev 1.2.md"))).toEqual({ status: "unresolved" });
  });
  it("a heading after # works as in a wiki link; a missing file is unresolved", () => {
    expect(at("Index.md", md("Projects/Pump skid notes.md", { heading: "Spacing rules" }))).toMatchObject({ path: PUMP, anchor: "found", line: lineOf(PUMP_TEXT, "## Spacing rules") });
    expect(at("Index.md", md("Projects/Missing.md"))).toEqual({ status: "unresolved" });
  });
});

describe("across libraries (T4's fallback, ISSUES 37)", () => {
  const libs = [
    { id: "lib-a", index: createLinkIndex(LIB_A) },
    { id: "lib-b", index: createLinkIndex(LIB_B) },
    { id: "lib-c", index: createLinkIndex(LIB_C) },
  ];
  const from = { library: "lib-a", path: "Home.md" };
  it("the note's own library first", () => {
    expect(resolveAcross(libs, from, wiki("Both"))).toMatchObject({ status: "resolved", library: "lib-a", path: "Both.md" });
    expect(resolveAcross(libs, { library: "lib-c", path: "Third.md" }, wiki("Only in B"))).toMatchObject({ library: "lib-c", path: "Only in B.md" });
  });
  it("then the other libraries in list order", () => {
    expect(resolveAcross(libs, from, wiki("Only in B"))).toMatchObject({ library: "lib-b", path: "Only in B.md" });
    expect(resolveAcross(libs, from, wiki("Third"))).toMatchObject({ library: "lib-b", path: "Sub/Third.md" });
    expect(resolveAcross([libs[2], libs[1], libs[0]], from, wiki("Third"))).toMatchObject({ library: "lib-c", path: "Third.md" });
  });
  it("a heading or block is looked up in the note that was found", () => {
    expect(resolveAcross(libs, from, wiki("Both", { heading: "Both" }))).toMatchObject({ library: "lib-a", anchor: "found" });
  });
  it("unresolved everywhere is unresolved; a library not in the list is not asked (an offline Shared library is left out)", () => {
    expect(resolveAcross(libs, from, wiki("Nowhere"))).toEqual({ status: "unresolved" });
    expect(resolveAcross([libs[0]], from, wiki("Only in B"))).toEqual({ status: "unresolved" });
  });
});
