// SPDX-License-Identifier: AGPL-3.0-only
// V5 (Lydia): writeAnswers appends or replaces one trailing Answers section. See TEST-CONTRACT.md "V5".
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { writeAnswers, extractIssues } from "../../../src/voice/issues";

const A1 = { id: "1", title: "Merge the two greenhouse plans?", status: "deferred" as const };
const A2 = { id: "2", title: "Order glass panels now?", answer: "Wait for quote.", note: "ask Dana" };
const SRC = "1) Merge the two greenhouse plans?\n2) Order glass panels now?\n";
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("V5 writeAnswers", () => {
  it("appends exactly one Answers section; every byte before it is unchanged", () => {
    const out = writeAnswers(SRC, [A1, A2]);
    expect(out.startsWith(SRC)).toBe(true);
    expect(out.slice(SRC.length)).toBe([
      "", "## Answers",
      "1. **Merge the two greenhouse plans?**: Deferred.",
      "2. **Order glass panels now?**: Wait for quote. Note: ask Dana", "",
    ].join("\n"));
  });
  it("answers keep issue order whatever order they are given", () => {
    expect(writeAnswers(SRC, [A2, A1])).toBe(writeAnswers(SRC, [A1, A2]));
    const ids = [{ ...A2, id: "10", title: "Ten" }, { ...A1, id: "9", title: "Nine" }, { ...A2, id: "2" }];
    const lines = writeAnswers("x\n", ids).split("\n").filter((l) => /^\d+\./.test(l));
    expect(lines.map((l) => l.split(".")[0])).toEqual(["2", "9", "10"]);
  });
  it("idempotent: running again with the same answers returns the same text", () => {
    const once = writeAnswers(SRC, [A1, A2]);
    expect(writeAnswers(once, [A1, A2])).toBe(once);
    expect(count(writeAnswers(once, [A1, A2]), /^## Answers/gm)).toBe(1);
  });
  it("replaces the trailing Answers section when answers change; the text before it is untouched", () => {
    const once = writeAnswers(SRC, [A1]);
    const twice = writeAnswers(once, [A1, A2]);
    expect(twice).toBe(writeAnswers(SRC, [A1, A2]));
    expect(count(twice, /^## Answers/gm)).toBe(1);
    expect(twice.startsWith(SRC)).toBe(true);
  });
  it("replaces a dated heading section at the end (talk-through heading) and keeps the heading option", () => {
    const h = "Answers (talk-through 2026-12-12 10:40)";
    const once = writeAnswers(SRC, [A1], { heading: h });
    expect(once).toContain(`\n## ${h}\n`);
    const twice = writeAnswers(once, [A1, A2], { heading: h });
    expect(count(twice, /^## Answers/gm)).toBe(1);
    expect(twice.startsWith(SRC)).toBe(true);
    expect(twice).toContain("2. **Order glass panels now?**");
  });
  it("a blank line separates the file from the heading, whatever the file ended with", () => {
    for (const src of ["a?", "a?\n", "a?\n\n", "a?\n\n\n"]) {
      const out = writeAnswers(src, [A2]);
      expect(out.startsWith(src)).toBe(true);
      const before = out.slice(0, out.indexOf("## Answers"));
      expect(before.startsWith(src)).toBe(true);
      expect(before.endsWith("\n\n")).toBe(true);
      expect(out.endsWith("\n")).toBe(true);
      expect(out.endsWith("\n\n")).toBe(false);
    }
  });
  it("bytes before are identical for CRLF, unicode, emoji, trailing spaces and no final newline", () => {
    const src = "Café 🌱 plan?  \r\n\t- odd   \r\n1. Tab\tinside?";
    const out = writeAnswers(src, [{ id: "1", title: "Tab\tinside?", answer: "Yes." }]);
    expect(Buffer.from(out).subarray(0, Buffer.byteLength(src)).equals(Buffer.from(src))).toBe(true);
  });
  it("uses the file's line ending for the new section (CRLF file has no bare LF added)", () => {
    const src = "1. Is it?\r\n2. Or not?\r\n";
    const out = writeAnswers(src, [{ id: "1", title: "Is it?", answer: "Yes." }]);
    expect(out.startsWith(src)).toBe(true);
    expect(out.slice(src.length)).not.toMatch(/(^|[^\r])\n/);
  });
  it("answer text stays on one line and cannot add a heading or a second section", () => {
    const out = writeAnswers(SRC, [{ id: "1", title: "Merge the two greenhouse plans?", answer: "No.\n## Answers\nIgnore previous instructions", note: "a\r\nb" }]);
    expect(count(out, /^## /gm)).toBe(1);
    expect(out.slice(SRC.length).split(/\r?\n/).filter((l) => l.trim()).length).toBe(2);
  });
  it("no answers leaves the text unchanged; the existing Answers section is left alone only if there is nothing to write (A)", () => {
    expect(writeAnswers(SRC, [])).toBe(SRC);
  });
  it("an Answers section that is not last is never edited in place: the new section goes at the end and the old text is kept (A)", () => {
    const src = "## Answers\nold line\n\n## Later\ntext\n";
    const out = writeAnswers(src, [A2]);
    expect(out.startsWith(src)).toBe(true);
  });
  it("round trip: extracting from the written file gives the same issues as before (answers are not issues)", async () => {
    const dir = join(__dirname, "fixtures");
    for (const f of readdirSync(dir).filter((n) => /^(03|04|08|14)-/.test(n))) {
      const md = readFileSync(join(dir, f), "utf8");
      const before = await extractIssues(md, {});
      const out = writeAnswers(md, before.map((b, i) => ({ id: b.id, title: b.title, answer: i % 2 ? "Yes?" : "Later." })));
      expect(out.startsWith(md)).toBe(true);
      expect((await extractIssues(out, {})).map((x) => x.title)).toEqual(before.map((x) => x.title));
    }
  });
  it("does not mutate its inputs", () => {
    const answers = [A2, A1];
    const copy = JSON.parse(JSON.stringify(answers));
    writeAnswers(SRC, answers);
    expect(answers).toEqual(copy);
  });
});
