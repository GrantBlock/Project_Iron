// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatWordCount, savedLabel, wordCount } from "../src/editor/stats";

// T5 acceptance (Lydia, before the code): the status bar's "Saved HH:MM" and word count. Contract: test/T5-CONTRACT.md.
describe("wordCount: whitespace-separated tokens with a letter or digit in them (A); Markdown marks alone are not words", () => {
  it("counts plain words", () => {
    expect(wordCount("")).toBe(0);
    expect(wordCount("   \n\n ")).toBe(0);
    expect(wordCount("one")).toBe(1);
    expect(wordCount("one two  three\nfour\tfive")).toBe(5);
  });

  it("does not count heading, list and task marks or rules", () => {
    expect(wordCount("# Pump skid notes\n\nCheck the drive")).toBe(6);
    expect(wordCount("- [ ] do it\n- item\n---")).toBe(3);
    expect(wordCount("> [!note] Shutdown window")).toBe(3);
  });

  it("**bold** and ==marked== words count once each; numbers count", () => {
    expect(wordCount("Plain **bold** and ==marked== 42 ft/min")).toBe(6);
  });

  it("counts a body without its front matter (the editor passes the body)", () => {
    expect(wordCount("alpha beta gamma delta")).toBe(4);
  });
});

describe("formatWordCount", () => {
  it("is '<n> words', and '1 word' for one (A)", () => {
    expect(formatWordCount(0)).toBe("0 words");
    expect(formatWordCount(1)).toBe("1 word");
    expect(formatWordCount(412)).toBe("412 words");
  });
});

describe("savedLabel: Saved HH:MM, 24 h, the PC's local time", () => {
  it("zero pads", () => {
    expect(savedLabel(new Date(2026, 11, 13, 9, 5, 59))).toBe("Saved 09:05");
    expect(savedLabel(new Date(2026, 11, 13, 15, 20, 0))).toBe("Saved 15:20");
    expect(savedLabel(new Date(2026, 11, 13, 0, 0, 0))).toBe("Saved 00:00");
  });
});
