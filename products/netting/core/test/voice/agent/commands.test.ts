// SPDX-License-Identifier: AGPL-3.0-only
// V6: the spoken commands (skip, defer, go back, repeat, next, stop), edges, free-form answers through AI `voice.turn`, stop and resume.
import { describe, it, expect } from "vitest";
import { MODES, rig, begin, walkFrom, ISSUES, issue, FILE, expectedFile } from "./helpers";

describe.each(MODES)("V6 commands (%s)", (mode) => {
  it("repeat reads the current issue and options again, no state change", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    const before = JSON.stringify(r.tt.state());
    const said = await r.say("read the options again");
    expect(said).toContain("1.8 m");
    expect(said).toContain("2.4 m");
    expect(JSON.stringify(r.tt.state())).toBe(before);
    expect(await r.say("repeat")).toContain("Which fence height?");
  });

  it("next moves on without answering; the issue stays open", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    expect(await r.say("next")).toContain("Is the north gate wide enough?");
    expect(r.tt.state()).toMatchObject({ currentIssueId: "2", answered: [], deferred: [] });
  });

  it('"come back to this" defers like "defer"', async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("come back to this");
    expect(r.tt.state().deferred).toEqual(["1"]);
    expect(r.tt.state().currentIssueId).toBe("2");
  });

  it("go back on the first issue stays on it and says so", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    const said = await r.say("go back");
    expect(said).toMatch(/first/i);
    expect(r.tt.state().currentIssueId).toBe("1");
  });

  it("go back after the last issue returns to it (not past the end)", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    for (let i = 0; i < 4; i++) await r.say("skip");
    expect(r.tt.state().phase).toBe("done");
    await r.say("go back");
    expect(r.tt.state()).toMatchObject({ phase: "walking", currentIssueId: "4" });
  });

  it("go back to a deferred issue lets it be answered; it leaves the deferred list", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("defer");
    await r.say("go back");
    expect(r.tt.state().currentIssueId).toBe("1");
    await r.say("1.8 m"); await r.say("yes");
    expect(r.tt.state()).toMatchObject({ answered: ["1"], deferred: [] });
    expect(r.store.text).toContain("**Q1**: 1.8 m");
    expect(r.store.text).not.toMatch(/\*\*Q1\*\*: Deferred/);
  });

  it("commands work at any time, including while a confirmation is pending (answer dropped, nothing written)", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("2.4 m");                                              // confirm pending
    await r.say("skip");
    expect(r.tt.state()).toMatchObject({ currentIssueId: "2", answered: [] });
    expect(r.store.writes).toHaveLength(0);
    expect(r.tt.pending()).toHaveLength(0);
  });

  it("in the list confirmation, 'skip number 3' leaves issue 3 out of the walk", async () => {
    const r = rig({ mode });
    await begin(r);
    await r.say("skip number 3");
    await r.say("that's right");
    expect(r.tt.state().phase).toBe("walking");
    await r.say("next"); await r.say("next");                          // Q1 -> Q2 -> (Q3 skipped) Q4
    expect(r.tt.state().currentIssueId).toBe("4");
  });

  it("unknown text that is not an option is not an answer: it asks again with the options", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    const said = await r.say("hmm, what time is it");                  // AI says unclear
    expect(said).toContain("1.8 m");
    expect(r.tt.state()).toMatchObject({ currentIssueId: "1", answered: [] });
    expect(r.tt.pending()).toHaveLength(0);
  });
});

describe("V6 free-form answers (AI action voice.turn)", () => {
  it("an exact option, in any case, needs no AI call", async () => {
    const r = rig();
    await walkFrom(r);
    expect(await r.say("2.4 M")).toMatch(/You chose 2\.4 m/i);
    expect(r.ai.calls).toHaveLength(0);
  });
  it("commands and yes/no never reach the AI", async () => {
    const r = rig();
    await begin(r);
    for (const t of ["yes", "repeat", "next", "go back", "skip", "defer"]) await r.say(t);
    expect(r.ai.calls).toHaveLength(0);
  });
  it("a loose answer goes to voice.turn with only the current issue, and an option it returns is confirmed back", async () => {
    const r = rig();
    await walkFrom(r);
    await r.say("next"); await r.say("next");                          // at Q3
    r.ai.reply = { intent: "option", value: "Cedar" };
    expect(await r.say("the wooden one, please")).toMatch(/You chose Cedar\W+save that\?/i);
    expect(r.ai.calls).toHaveLength(1);
    const c = r.ai.calls[0];
    expect(c.action).toBe("voice.turn");
    expect(c.input.text).toBe("the wooden one, please");
    expect(JSON.stringify(c.input)).toContain("Which roof material?");
    expect(JSON.stringify(c.input)).not.toContain("fence height");     // other issues and the file are not sent
    expect(JSON.stringify(c.input)).not.toContain("Garden build");
    expect(r.store.writes).toHaveLength(0);
  });
  it("an option the AI invents (not in the list) is rejected", async () => {
    const r = rig();
    await walkFrom(r);
    r.ai.reply = { intent: "option", value: "3.0 m" };
    const said = await r.say("the tall one");
    expect(said).not.toMatch(/You chose/i);
    expect(r.tt.pending()).toHaveLength(0);
    expect(r.store.writes).toHaveLength(0);
  });
  it("garbage, or a thrown error is survived: the agent asks again", async () => {
    for (const reply of ["not json {{", () => { throw new Error("ai down"); }, 42, null]) {
      const r = rig();
      await walkFrom(r);
      r.ai.reply = reply as any;
      const said = await r.say("the tall one");
      expect(said).toContain("1.8 m");
      expect(r.tt.state()).toMatchObject({ phase: "walking", currentIssueId: "1" });
    }
  });
  it("an issue without options takes the user's words as the answer, after the yes", async () => {
    const r = rig({ issues: [issue(1, "Q1", "What colour for the shed?")] });
    await walkFrom(r);
    expect(await r.say("Pale grey with white trim")).toMatch(/You chose Pale grey with white trim\W+save that\?/i);
    expect(r.store.writes).toHaveLength(0);
    await r.say("yes");
    expect(r.store.text).toContain("**Q1**: Pale grey with white trim");
  });
  it("an AI note intent is kept as a note on the pending answer, never as a write", async () => {
    const r = rig();
    await walkFrom(r);
    await r.say("2.4 m");
    r.ai.reply = { intent: "note", value: "check the frost line" };
    await r.say("oh and it depends on the frost line");
    expect(r.store.writes).toHaveLength(0);
    await r.say("yes");
    expect(r.store.text).toContain("Note: check the frost line");
  });
});

describe("V6 stop and resume", () => {
  it("stop reads a summary, ends the walk, and keeps what was confirmed", async () => {
    const r = rig();
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes");
    await r.say("defer");
    const said = await r.say("stop");
    expect(said).toMatch(/answered/i);
    expect(said).toMatch(/deferred/i);
    expect(said).toMatch(/open/i);
    expect(r.tt.state()).toMatchObject({ phase: "stopped", answered: ["1"], deferred: ["2"] });
    expect(r.store.text).toBe(expectedFile([{ n: 1, label: "Q1", answer: "2.4 m" }, { n: 2, label: "Q2", status: "deferred" }]));
    expect(r.last.toolCalls.map((t: any) => t.tool)).toContain("end_session");
  });
  it("stop with a confirmation pending does not save it", async () => {
    const r = rig();
    await walkFrom(r);
    await r.say("2.4 m");
    await r.say("stop");
    expect(r.store.writes).toHaveLength(0);
    expect(r.store.text).toBe(FILE);
  });
  it("a snapshot resumes at the next open issue; answered issues are not asked again", async () => {
    const a = rig();
    await walkFrom(a);
    await a.say("2.4 m"); await a.say("yes");
    await a.say("stop");
    const snap = JSON.parse(JSON.stringify(a.tt.snapshot()));          // JSON-safe (V7 stores it in the Frag session)

    const b = rig({ store: a.store, snapshot: snap });
    const hi = await begin(b);
    expect(hi).toMatch(/resum/i);
    expect(hi).toContain("Is the north gate wide enough?");
    expect(hi).not.toContain("Which fence height?");
    expect(b.tt.state()).toMatchObject({ phase: "walking", currentIssueId: "2", answered: ["1"] });
    await b.say("Yes"); await b.say("yes");
    expect(b.store.text).toContain("**Q1**: 2.4 m");
    expect(b.store.text).toContain("**Q2**: Yes");
    expect((b.store.text.match(/## Answers/g) ?? []).length).toBe(1);
  });
  it("end() after the last answer is a clean stop; turns after it say the session is over and write nothing", async () => {
    const r = rig({ issues: [issue(1, "Q1", "Which fence height?", ["1.8 m"])] });
    await walkFrom(r);
    await r.say("1.8 m"); await r.say("yes");
    const n = r.store.writes.length;
    const said = await r.say("yes");
    expect(said).toMatch(/over|ended|done|finished/i);
    expect(r.store.writes).toHaveLength(n);
  });
  it("an empty issue list says so and does not start", async () => {
    const r = rig({ issues: [] });
    const hi = await begin(r);
    expect(hi).toMatch(/no (open )?(issues|questions)|nothing/i);
    expect(r.tt.state().phase).not.toBe("walking");
  });
  it("does not mutate the issues it was given", async () => {
    const issues = ISSUES();
    const before = JSON.stringify(issues);
    const r = rig({ issues });
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes"); await r.say("defer");
    expect(JSON.stringify(issues)).toBe(before);
  });
});
