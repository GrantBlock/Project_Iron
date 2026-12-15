// SPDX-License-Identifier: AGPL-3.0-only
// V6: scripted talk-through sessions, both modes: confirm the list, answer, defer, skip, go back, repeat, finish.
import { describe, it, expect } from "vitest";
import { MODES, rig, begin, walkFrom, FILE, expectedFile, count, answersOf } from "./helpers";

describe.each(MODES)("V6 scripted session (%s)", (mode) => {
  it("confirms the extracted list first and writes nothing", async () => {
    const r = rig({ mode });
    const hi = await begin(r);
    expect(hi).toMatch(/I found 4 issues/i);
    expect(hi).toMatch(/go\?/i);
    expect(r.store.writes).toHaveLength(0);
    expect(r.tt.state()).toMatchObject({ phase: "confirm_list", mode });
    expect(r.last.delivery).toBe(mode === "call" ? "speech" : "text");
  });

  it("reads issue 1 with its options after the list is confirmed", async () => {
    const r = rig({ mode });
    const said = await walkFrom(r);
    expect(said).toContain("Which fence height?");
    expect(said).toContain("1.8 m");
    expect(said).toContain("2.4 m");
    expect(r.tt.state()).toMatchObject({ phase: "walking", currentIssueId: "1" });
  });

  it("a declined list does not start the walk", async () => {
    const r = rig({ mode });
    await begin(r);
    await r.say("no");
    expect(r.tt.state().phase).not.toBe("walking");
    expect(r.store.writes).toHaveLength(0);
  });

  it("full script: answer, defer, skip, go back, repeat, answer, finish; file matches", async () => {
    const r = rig({ mode });
    await walkFrom(r);                                                  // reading Q1
    expect(await r.say("2.4 m")).toMatch(/You chose 2\.4 m\W+save that\?/i);
    expect(r.store.writes).toHaveLength(0);                             // no yes yet
    expect(await r.say("yes")).toContain("Is the north gate wide enough?");
    expect(r.store.writes).toHaveLength(1);
    expect(r.tt.state().answered).toEqual(["1"]);

    expect(await r.say("defer")).toContain("Which roof material?");    // Q2 deferred, now Q3
    expect(r.tt.state().deferred).toEqual(["2"]);
    expect(await r.say("skip")).toContain("What colour for the shed?"); // Q3 left open, now Q4
    expect(r.tt.state().deferred).toEqual(["2"]);
    expect(r.tt.state().answered).toEqual(["1"]);

    expect(await r.say("go back")).toContain("Which roof material?");  // back to Q3
    expect(r.tt.state().currentIssueId).toBe("3");
    expect(await r.say("repeat")).toMatch(/Which roof material\?[\s\S]*Slate/);
    expect(await r.say("Slate")).toMatch(/You chose Slate\W+save that\?/i);
    expect(await r.say("yes")).toContain("What colour for the shed?");
    expect(await r.say("Pale grey")).toMatch(/You chose Pale grey\W+save that\?/i);
    const end = await r.say("yes");

    // Finish: a short summary of answered, deferred, still open; deferred issues are listed by label.
    expect(end).toMatch(/answered/i);
    expect(end).toMatch(/deferred/i);
    expect(end).toContain("Q2");
    expect(r.tt.state()).toMatchObject({ phase: "done", answered: ["1", "3", "4"], deferred: ["2"] });

    expect(r.store.text).toBe(expectedFile([
      { n: 1, label: "Q1", answer: "2.4 m" },
      { n: 2, label: "Q2", status: "deferred" },
      { n: 3, label: "Q3", answer: "Slate" },
      { n: 4, label: "Q4", answer: "Pale grey" },
    ]));
    expect(r.store.text.startsWith(FILE)).toBe(true);                   // pasted text untouched
    expect(count(r.store.text, "## Answers")).toBe(1);
  });

  it("Answers lines come out in issue order even when answered out of order", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("skip"); await r.say("skip");                           // Q1, Q2 left open, at Q3
    await r.say("Cedar"); await r.say("yes");                           // Q3 first
    await r.say("go back"); await r.say("go back"); await r.say("go back"); // Q3, Q2, Q1
    await r.say("1.8 m"); await r.say("yes");
    const lines = answersOf(r.store.text).split("\n").filter((l) => /^\d+\./.test(l));
    expect(lines.map((l) => l.split(".")[0])).toEqual(["1", "3"]);
    expect(lines[0]).toContain("**Q1**: 1.8 m");
    expect(lines[1]).toContain("**Q3**: Cedar");
  });

  it("the Answers section holds only answered and deferred issues, never skipped ones", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("skip"); await r.say("skip"); await r.say("skip"); await r.say("skip");
    expect(r.tt.state().phase).toBe("done");
    expect(r.store.text).toBe(FILE);                                    // nothing answered: file unchanged
    expect(r.store.writes).toHaveLength(0);
  });

  it("a note given before the yes lands on the answer line", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("2.4 m");
    await r.say("add a note: check the frost line");
    expect(r.store.writes).toHaveLength(0);
    await r.say("yes");
    expect(r.store.text).toContain("**Q1**: 2.4 m Note: check the frost line");
    expect(r.last.toolCalls.map((t: any) => t.tool)).toContain("set_answer");
  });
});

describe("V6 tool calls", () => {
  it("reports the tools it used, and set_answer only after a yes", async () => {
    const r = rig();
    await walkFrom(r);
    expect(r.last.toolCalls.map((t: any) => t.tool)).toContain("read_issue");
    await r.say("2.4 m");
    expect(r.last.toolCalls.map((t: any) => t.tool)).not.toContain("set_answer");
    await r.say("yes");
    expect(r.last.toolCalls).toContainEqual(expect.objectContaining({ tool: "set_answer" }));
    await r.say("defer");
    expect(r.last.toolCalls.map((t: any) => t.tool)).toContain("defer");
    await r.say("go back");
    expect(r.last.toolCalls.map((t: any) => t.tool)).toContain("previous");
    expect(r.last.toolCalls.every((t: any) => typeof t.tool === "string")).toBe(true);
  });
});
