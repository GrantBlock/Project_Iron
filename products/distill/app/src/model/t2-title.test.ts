// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseNote, titleOf, fileNameFor, newId, isValidId } from "./index";
import { utf8 } from "../../test/t2-helpers";

const t = (s: string, file = "Folder/File name.md") => titleOf(parseNote(utf8(s)), file);

describe("titleOf", () => {
  it("title key wins over H1 and file name", () => expect(t("---\ntitle: From key\n---\n# From H1\n")).toBe("From key"));
  it("else the first H1", () => expect(t("Intro\n# First\n# Second\n")).toBe("First"));
  it("H1 after front-matter without title", () => expect(t("---\nid: 01JF3Z8K6Q2W9X7V4T0RMB5N1C\n---\n\n## Not me\n# Me\n")).toBe("Me"));
  it("only an H1 outside code counts", () => expect(t("```\n# in code\n```\nplain\n", "A note.md")).toBe("A note"));
  it("H1 text: trimmed, closing hashes removed", () => expect(t("#   Spaced out  #\n")).toBe("Spaced out"));
  it("else the file name without .md", () => expect(t("just text\n", "Projects/Plant layout.md")).toBe("Plant layout"));
  it("file name given without a folder, and .MD case-insensitive", () => {
    expect(t("", "Plain.md")).toBe("Plain");
    expect(t("", "Upper.MD")).toBe("Upper");
  });
  it("only the last .md is stripped, other dots stay", () => expect(t("", "v1.2 report.md")).toBe("v1.2 report"));
  it("empty or blank title key falls through to H1", () => {
    expect(t("---\ntitle: \n---\n# Heading\n")).toBe("Heading");
    expect(t('---\ntitle: "   "\n---\n# Heading\n')).toBe("Heading");
  });
  it("non-string title key falls through", () => expect(t("---\ntitle: 42\n---\n", "x/Name.md")).toBe("Name"));
  it("title key is trimmed", () => expect(t('---\ntitle: "  Padded "\n---\n')).toBe("Padded"));
  it("CRLF note", () => expect(t("# Windows\r\ntext\r\n")).toBe("Windows"));
  it("empty file uses the file name", () => expect(t("", "Inbox/Blank.md")).toBe("Blank"));
});

describe("fileNameFor (returns the name without .md) (A)", () => {
  it("plain titles are unchanged", () => expect(fileNameFor("Conveyor retrofit")).toBe("Conveyor retrofit"));
  it("strips every illegal character", () => expect(fileNameFor('a\\b/c:d*e?f"g<h>i|j')).toBe("abcdefghij"));
  it("strips control characters", () => expect(fileNameFor("a\u0000b\u001fc\td")).toBe("abcd"));
  it("trims dots and spaces at both ends", () => expect(fileNameFor("  ..My. note.. ")).toBe("My. note"));
  it("keeps inner dots and spaces", () => expect(fileNameFor("v1.2 plan")).toBe("v1.2 plan"));
  it("keeps unicode", () => expect(fileNameFor("Café notes — 設計")).toBe("Café notes — 設計"));
  it("Windows reserved names get a _ suffix, any case", () => {
    for (const n of ["CON", "con", "PRN", "AUX", "NUL", "COM1", "com9", "LPT1", "Lpt9"]) expect(fileNameFor(n)).toBe(n + "_");
  });
  it("reserved names are matched on the part before the first dot; _ is appended to that part (A, Planner)", () => {
    expect(fileNameFor("CON")).toBe("CON_");
    expect(fileNameFor("con.txt")).toBe("con_.txt");
    expect(fileNameFor("nul.md")).toBe("nul_.md");
    expect(fileNameFor("com1.x")).toBe("com1_.x");
    expect(fileNameFor("Aux.anything.else")).toBe("Aux_.anything.else");
    expect(fileNameFor("Console")).toBe("Console");
    expect(fileNameFor("Console.txt")).toBe("Console.txt");
  });
  it("reserved check happens after cleaning", () => {
    expect(fileNameFor("Aux.")).toBe("Aux_");
    expect(fileNameFor(" nul ")).toBe("nul_");
    expect(fileNameFor("C:ON")).toBe("CON_");
  });
  it("names that merely contain or start with a reserved word are untouched", () => {
    for (const n of ["Console", "COM10", "Auxiliary power", "CON tract"]) expect(fileNameFor(n)).toBe(n);
  });
  it("at most 120 characters, and re-trimmed after cutting", () => {
    expect(fileNameFor("x".repeat(300))).toBe("x".repeat(120));
    expect(fileNameFor("y".repeat(119) + " tail")).toBe("y".repeat(119));
    expect(fileNameFor("z".repeat(119) + ". tail")).toBe("z".repeat(119));
    expect(fileNameFor("w".repeat(120))).toHaveLength(120);
  });
  it("a title that cleans to nothing becomes Untitled (A)", () => {
    for (const n of ["", "   ", "...", '/\\:*?"<>|']) expect(fileNameFor(n)).toBe("Untitled");
  });
});

describe("newId (ULID)", () => {
  it("26 Crockford characters", () => expect(newId()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/));
  it("valid per isValidId", () => expect(isValidId(newId())).toBe(true));
  it("1000 ids are unique and ascending (monotonic) (A)", () => {
    const ids = Array.from({ length: 1000 }, () => newId());
    expect(new Set(ids).size).toBe(1000);
    expect([...ids].sort()).toEqual(ids);
  });
  it("takes an optional time in ms: first 10 characters encode it", () => {
    expect(newId(0).slice(0, 10)).toBe("0000000000");
    expect(newId(1).slice(0, 10)).toBe("0000000001");
    expect(newId(32).slice(0, 10)).toBe("0000000010");
  });
  it("different times sort in time order", () => expect(newId(1_700_000_000_000) < newId(1_800_000_000_000)).toBe(true));
});
