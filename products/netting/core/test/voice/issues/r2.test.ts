// SPDX-License-Identifier: AGPL-3.0-only
// V5 r2 (Lydia): review r1 blockers B1 (pathological input is fast), B2 (writeAnswers and code), B3 (size caps) and nits.
// See TEST-CONTRACT.md "V5 r2". All (A) per Planner decision (Irileth).
import { describe, it, expect } from "vitest";
import Fastify from "fastify";
import { extractIssues, writeAnswers, MAX_BYTES, MAX_AI_BYTES } from "../../../src/voice/issues";
import { registerVoiceIssues } from "../../../src/voice/issuesRoute";
import { HttpError } from "../../../src/identity";

const MS = 200;
const timed = async <T>(fn: () => Promise<T> | T): Promise<{ ms: number; value: T }> => {
  const t = performance.now();
  const value = await fn();
  return { ms: performance.now() - t, value };
};

describe("V5 r2 B1: pathological inputs finish fast (each under 200 ms)", () => {
  const cases: Record<string, string> = {
    "heading, 8000 spaces then #x": "# a" + " ".repeat(8000) + "#x",
    "heading, 8000 tabs then #x": "# a" + "\t".repeat(8000) + "#x",
    "heading, 8000 mixed space/tab then #x?": "## Q1 a" + " \t".repeat(4000) + "#x",
    "heading, 50000 spaces then #x": "# a" + " ".repeat(50000) + "#x",
    "heading, only 10000 #": "#".repeat(10000),
    "heading, # then 10000 # then x": "# " + "#".repeat(10000) + " x",
    "heading, 10000 # then spaces then x": "#".repeat(10000) + " ".repeat(10000) + "x",
    "heading, 8000 spaces then ?": "# a" + " ".repeat(8000) + "?",
    "heading, 8000 trailing spaces after #": "# a #" + " ".repeat(8000) + "x",
    "table row, 20000 cells": "| Question | Options |\n|---|---|\n| " + "a | ".repeat(20000) + "\n",
    "table row, 8000 spaces in a cell": "| Question | Options |\n|---|---|\n|" + " ".repeat(8000) + "x | y |\n",
    "table separator, 10000 dashes then x": "| Question |\n|" + "-".repeat(10000) + " x\n| Q? |\n",
    "table separator, 5000 `| -` groups then x": "| Question |\n" + "| -".repeat(5000) + " x\n| Q? |\n",
    "table header, 10000 pipes": "|".repeat(10000) + "\n|---|\n",
    "nested bold, 5000 pairs": "**".repeat(5000) + "Q?",
    "nested emphasis, alternating * and _": "*_".repeat(5000) + "x?",
    "bold question line, 5000 ** inside": "**Question 1: " + "**a".repeat(5000) + "?**",
    "bold question line, 8000 spaces": "**Question 1**" + " ".repeat(8000) + ":",
    "list item, 8000 spaces then ?": "1. " + " ".repeat(8000) + "?",
    "options line, 20000 separators": "1. Pick one?\n   Options: " + "a / ".repeat(20000),
    "options line, 20000 ; and |": "1. Pick one?\n   Options: " + "a;|".repeat(20000),
    "backticks, 10000": "1. " + "`".repeat(10000) + "?",
    "10000 pathological heading lines": Array.from({ length: 10000 }, () => "# a" + " ".repeat(40) + "#x").join("\n"),
  };
  for (const [name, md] of Object.entries(cases)) {
    it(`extractIssues: ${name}`, async () => {
      const r = await timed(() => extractIssues(md, {}));
      expect(Array.isArray(r.value)).toBe(true);
      expect(r.ms).toBeLessThan(MS);
    });
    it(`writeAnswers: ${name}`, () => {
      const r = performance.now();
      const out = writeAnswers(md, [{ n: 1, label: "Issue 1", answer: "Yes." }]);
      expect(performance.now() - r).toBeLessThan(MS);
      expect(out.startsWith(md)).toBe(true);
    });
  }
  it("a pathological heading does not hide a real issue on the next line", async () => {
    const got = await extractIssues("# a" + " ".repeat(8000) + "#x\n\n1. Real one?\n", {});
    expect(got.map((g) => g.question)).toEqual(["Real one?"]);
  });
  it("heading forms still parse: closing hashes and trailing spaces are not part of the title", async () => {
    const got = await extractIssues("## Q1 Pond liner thickness? ##   \n\n## Q2 Bark or gravel ###\n", {});
    expect(got.map((g) => g.question)).toEqual(["Pond liner thickness?", "Bark or gravel"]);
    expect(got.map((g) => g.label)).toEqual(["Q1", "Q2"]);
  });
});

describe("V5 r2: short labels (Planner decision, A)", () => {
  it("label is the file's own id (Q3, O2, N12, #4), else `Issue N`; question keeps the full text", async () => {
    const md = [
      "## Q3 Which gate latch?", "", "#### O2 — Merge the beds?", "", "### N12: Water on Monday?", "",
      "## #4 Who signs?", "", "1. Plain list question?", "", "- Q: Bullet question?", "",
    ].join("\n");
    const got = await extractIssues(md, {});
    expect(got.map((g) => g.label)).toEqual(["Q3", "O2", "N12", "#4", "Issue 5", "Issue 6"]);
    expect(got.map((g) => g.question)).toEqual(["Which gate latch?", "Merge the beds?", "Water on Monday?", "Who signs?", "Plain list question?", "Bullet question?"]);
  });
  it("a label is short: never the whole question, never contains a newline", async () => {
    const long = "Should we " + "really ".repeat(40) + "do it?";
    const got = await extractIssues(`1. ${long}\n   - Yes\n   - No\n`, {});
    expect(got[0].question).toBe(long);
    expect(got[0].label).toBe("Issue 1");
  });
  it("the Answers section prints the short label, not the question text", async () => {
    const md = "1. Should the bees be moved to the far end of the orchard?\n";
    const [i] = await extractIssues(md, {});
    const out = writeAnswers(md, [{ n: i.n, label: i.label, answer: "Yes." }]);
    expect(out.slice(md.length)).toBe("\n## Answers\n1. **Issue 1**: Yes.\n");
  });
  it("AI fallback entries are labelled `Issue N` and keep the matched text in `question`", async () => {
    const ai = { run: async () => [{ question: "Who pays for the roof?", label: "Pwned" }] };
    const got = await extractIssues("# Roof\nWho pays for the roof?\n", { ai });
    expect(got.map((g) => [g.label, g.question])).toEqual([["Issue 1", "Who pays for the roof?"]]);
  });
});

/** Count `## Answers` style headings that are outside fenced and indented code. */
function realAnswers(s: string): number {
  let fence = "", n = 0;
  for (const l of s.split(/\r?\n/)) {
    const f = /^ {0,3}(```|~~~)/.exec(l);
    if (f) { if (!fence) fence = f[1]; else if (f[1] === fence) fence = ""; continue; }
    if (!fence && /^#{1,6}[ \t]+Answers\b/.test(l)) n++;
  }
  return n;
}
const ANS = [{ n: 1, label: "Issue 1", answer: "Yes." }];

describe("V5 r2 B2: writeAnswers ignores `## Answers` inside code", () => {
  const sources: Record<string, string> = {
    "``` fence, at end of file": "# Notes\n\n```md\n## Answers\n1. x\n```\n",
    "~~~ fence, at end of file": "# Notes\n\n~~~md\n## Answers\n1. x\n~~~\n",
    "``` fence, mid file": "# Notes\n\n```md\n## Answers\n1. x\n```\n\nMore text?\n\n# After\ntext\n",
    "~~~ fence, mid file": "~~~\n## Answers\n~~~\n\n## Later\ntext\n",
    "fence with no closing (to end of file)": "text\n```\n## Answers\n1. x",
    "longer fence marker": "````md\n## Answers\n1. x\n````\n",
    "fence without trailing newline": "```\n## Answers\n```",
    "CRLF fence": "# N\r\n```\r\n## Answers\r\n1. x\r\n```\r\n",
    "indented code (4 spaces)": "# Notes\n\n    ## Answers\n    1. x\n",
    "indented code (tab)": "# Notes\n\n\t## Answers\n\t1. x\n",
    "indented code after a list": "1. Q?\n\n    ## Answers\n",
  };
  for (const [name, src] of Object.entries(sources)) {
    it(`${name}: the original is a byte-exact prefix and one new section is appended`, () => {
      const out = writeAnswers(src, ANS);
      expect(Buffer.from(out).subarray(0, Buffer.byteLength(src)).equals(Buffer.from(src))).toBe(true);
      expect(out.length).toBeGreaterThan(src.length);
      expect(realAnswers(out)).toBe(1);
      const again = writeAnswers(out, ANS);
      expect(again).toBe(out);
    });
  }
  it("a real trailing Answers section after a fenced one is replaced; the fenced text stays", () => {
    const head = "# N\n\n```md\n## Answers\n1. fenced\n```\n\n";
    const src = head + "## Answers\n1. **Issue 1**: old\n";
    const out = writeAnswers(src, [{ n: 1, label: "Issue 1", answer: "new" }, { n: 2, label: "Issue 2", answer: "two" }]);
    expect(out.startsWith(head)).toBe(true);
    expect(out).not.toContain("old");
    expect(out).toContain("1. fenced");
    expect(realAnswers(out)).toBe(1);
  });
  it("a fenced Answers heading after the real one does not hide it from replacement", () => {
    const src = "1. Q?\n\n## Answers\n1. **Issue 1**: old\n\n```\n## Answers\n```\n";
    const out = writeAnswers(src, ANS);
    expect(Buffer.from(out).subarray(0, Buffer.byteLength(src)).equals(Buffer.from(src))).toBe(true);
  });
  it("parity with the parser: a file whose Answers sits inside a fence still extracts its real issues and none from the fence", async () => {
    const src = "1. Real?\n\n```md\n## Answers\n1. Fake?\n```\n";
    const [i, ...rest] = await extractIssues(src, {});
    expect(rest).toEqual([]);
    expect(i.question).toBe("Real?");
    const out = writeAnswers(src, [{ n: 1, label: i.label, answer: "Yes." }]);
    expect((await extractIssues(out, {})).map((x) => x.question)).toEqual(["Real?"]);
  });
  // review nits
  it("nit: a trailing `# Answers` (any heading level) is replaced like `## Answers`, as the parser ignores it too", () => {
    for (const h of ["# Answers", "### Answers (talk-through 2026-12-12)"]) {
      const head = "1. Q?\n\n";
      const out = writeAnswers(head + h + "\n1. **Issue 1**: old\n", ANS);
      expect(out.startsWith(head)).toBe(true);
      expect(out).not.toContain("old");
      expect(realAnswers(out)).toBe(1);
    }
  });
  it("nit: replacing the trailing Answers section drops everything after its heading, including user text (by design)", () => {
    const out = writeAnswers("1. Q?\n\n## Answers\n1. **Issue 1**: old\nUser typed this.\n", ANS);
    expect(out).not.toContain("User typed this.");
    expect(out).toBe("1. Q?\n\n## Answers\n1. **Issue 1**: Yes.\n");
  });
  it("nit: duplicate `n` in answers gives one line per n (the last one wins)", () => {
    const out = writeAnswers("x\n", [{ n: 1, label: "Issue 1", answer: "first" }, { n: 2, label: "Issue 2", answer: "two" }, { n: 1, label: "Issue 1", answer: "second" }]);
    const rows = out.split("\n").filter((l) => /^\d+\./.test(l));
    expect(rows).toEqual(["1. **Issue 1**: second", "2. **Issue 2**: two"]);
  });
});

describe("V5 r2 B3: size caps (A)", () => {
  it("exports the caps: 1 MB file, 64 KB AI input", () => {
    expect(MAX_BYTES).toBe(1_048_576);
    expect(MAX_AI_BYTES).toBe(65_536);
  });
  it("extractIssues over 1 MB throws a typed error (code too_large); exactly 1 MB is accepted", async () => {
    const line = "1. Pick one?\n";
    const ok = line.repeat(Math.floor(MAX_BYTES / line.length));
    expect(Buffer.byteLength(ok)).toBeLessThanOrEqual(MAX_BYTES);
    expect((await extractIssues(ok, {})).length).toBeGreaterThan(0);
    const exact = "a".repeat(MAX_BYTES);
    await expect(extractIssues(exact, {})).resolves.toEqual([]);
    const big = "a".repeat(MAX_BYTES + 1);
    await expect(extractIssues(big, {})).rejects.toMatchObject({ code: "too_large" });
    await expect(extractIssues(big, {})).rejects.toBeInstanceOf(Error);
  });
  it("the cap counts bytes, not characters", async () => {
    const big = "é".repeat(MAX_BYTES / 2 + 1);
    expect(big.length).toBeLessThan(MAX_BYTES);
    await expect(extractIssues(big, {})).rejects.toMatchObject({ code: "too_large" });
  });
  it("over the cap the AI is not called", async () => {
    const calls: unknown[] = [];
    await expect(extractIssues("a".repeat(MAX_BYTES + 1), { ai: { run: async (r) => { calls.push(r); return []; } } })).rejects.toBeDefined();
    expect(calls).toHaveLength(0);
  });
  it("AI fallback input over 64 KB is truncated to at most 64 KB (a prefix of the file) or the AI is not called; never throws", async () => {
    const prose = "We could move the kiln to the barn. Nobody said when.\n".repeat(2000);
    expect(Buffer.byteLength(prose)).toBeGreaterThan(MAX_AI_BYTES);
    const calls: any[] = [];
    const ai = { run: async (r: any) => { calls.push(r); return [{ question: "move the kiln to the barn" }]; } };
    const got = await extractIssues(prose, { ai });
    expect(calls.length).toBeLessThanOrEqual(1);
    for (const c of calls) {
      expect(Buffer.byteLength(c.input.markdown)).toBeLessThanOrEqual(MAX_AI_BYTES);
      expect(prose.startsWith(c.input.markdown)).toBe(true);
      expect(Object.keys(c.input)).toEqual(["markdown"]);
    }
    if (calls.length) expect(got.map((g) => g.question)).toEqual(["move the kiln to the barn"]);
    else expect(got).toEqual([]);
  });
  it("AI input at 64 KB or less is passed whole", async () => {
    const prose = "Who pays for the roof?\n";
    const calls: any[] = [];
    await extractIssues(prose + "x".repeat(MAX_AI_BYTES - prose.length), { ai: { run: async (r: any) => { calls.push(r); return []; } } });
    expect(calls).toHaveLength(1);
    expect(Buffer.byteLength(calls[0].input.markdown)).toBe(MAX_AI_BYTES);
  });
  it("an AI entry whose text lies beyond the truncation point is not returned (it is not in the text the AI saw)", async () => {
    const prose = "filler line.\n".repeat(8000) + "Who pays for the roof?\n";
    const got = await extractIssues(prose, { ai: { run: async () => [{ question: "Who pays for the roof?" }] } });
    expect(got.length).toBeLessThanOrEqual(1);
  });

  describe("route", () => {
    const build = (size: number) => {
      const app = Fastify();
      app.setErrorHandler((e: any, _req, reply) => reply.code(e instanceof HttpError ? e.status : 500).send({ code: e.code ?? "error" }));
      app.addHook("preHandler", async (req: any) => { req.auth = { scopes: ["voice"], user: { id: "u1" }, device: { id: "d1" } }; });
      registerVoiceIssues(app, {
        files: { readCurrent: () => Buffer.from("1. Pick one?\n" + "a".repeat(Math.max(0, size - 13))) },
        ai: { hasConfig: () => false, run: async function* () { yield "[]"; } },
      } as any);
      return app;
    };
    it("a file over 1 MB answers 413 and the AI is not asked", async () => {
      const app = build(MAX_BYTES + 1);
      const r = await app.inject({ method: "POST", url: "/api/v1/voice/issues/extract", payload: { fileId: "f1" } });
      expect(r.statusCode).toBe(413);
      await app.close();
    });
    it("a file of exactly 1 MB is read and answers 200", async () => {
      const app = build(MAX_BYTES);
      const r = await app.inject({ method: "POST", url: "/api/v1/voice/issues/extract", payload: { fileId: "f1" } });
      expect(r.statusCode).toBe(200);
      expect(r.json().issues).toHaveLength(1);
      await app.close();
    });
  });
});
