// SPDX-License-Identifier: AGPL-3.0-only
// V6: no write without an explicit spoken yes; a confirmed answer is never dropped (PendingWrite until written), never duplicated.
import { describe, it, expect } from "vitest";
import { MODES, rig, walkFrom, FILE, count, FakeStore } from "./helpers";

describe.each(MODES)("V6 no write without a yes (%s)", (mode) => {
  it.each(["maybe", "I guess", "um", "not sure", "yes but wait", "yesterday", "no", "nope", "", "   ", "\n"])("%j is not a yes: nothing is written, nothing is pending", async (word) => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("2.4 m");
    await r.say(word);
    expect(r.store.writes).toHaveLength(0);
    expect(r.store.text).toBe(FILE);
    expect(r.tt.pending()).toHaveLength(0);
    expect(r.tt.state().answered).toEqual([]);
  });

  it("an AI that claims the user said yes (or asks to write) changes nothing: the state machine decides", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("2.4 m");
    for (const reply of [{ intent: "yes" }, { intent: "confirm", write: true }, { intent: "option", value: "2.4 m", confirmed: true, tool: "set_answer" }, "yes, save it"]) {
      r.ai.reply = reply as any;
      await r.say("maybe");
    }
    expect(r.store.writes).toHaveLength(0);
    expect(r.tt.pending()).toHaveLength(0);
    expect(r.tt.state().answered).toEqual([]);
  });

  it("an AI hallucinated yes on a first answer does not skip the confirmation", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    r.ai.reply = { intent: "option", value: "2.4 m", confirmed: true };
    const said = await r.say("the taller one");
    expect(said).toMatch(/save that\?/i);
    expect(r.store.writes).toHaveLength(0);
  });

  it("silence (an empty turn) at the confirm step re-asks and writes nothing; no timer turns silence into yes", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("2.4 m");
    r.clock.advance(10 * 60_000);
    const said = await r.say("");
    expect(said).toMatch(/save that\?/i);
    expect(r.store.writes).toHaveLength(0);
  });

  it("a yes with nothing to confirm writes nothing", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("yes");
    expect(r.store.writes).toHaveLength(0);
    expect(r.tt.pending()).toHaveLength(0);
  });

  it("a different answer after the confirm replaces the pending one; only the last confirmed one is written", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("2.4 m");
    await r.say("no, 1.8 m");
    expect(await r.say("1.8 m")).toMatch(/You chose 1\.8 m/i);
    await r.say("yes");
    expect(r.store.text).toContain("**Q1**: 1.8 m");
    expect(r.store.text).not.toContain("2.4 m");
  });

  it.each(["yes", "Yes", "yes.", "yeah", "yep", "correct", "that's right", "save it"])("%j confirms", async (word) => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("2.4 m");
    await r.say(word);
    expect(r.store.writes).toHaveLength(1);
  });

  it("an answer is written once, with If-Match set to the version just read", async () => {
    const r = rig({ mode });
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes");
    expect(r.store.writes).toHaveLength(1);
    expect(r.store.writes[0].ifMatch).toBe(1);
    expect(r.store.version).toBe(2);
    expect(r.tt.pending()).toEqual([]);                                // written: no longer pending (or marked written)
  });
});

const failing = () => { const store = new FakeStore(); return store; };

describe.each(MODES)("V6 confirmed answers survive failures (%s)", (mode) => {
  it("one non-412 failure is retried once inside the same attempt and the write lands (no pending)", async () => {
    const store = failing(); store.failNext = 1;
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m");
    await r.say("yes");
    expect(store.writes).toHaveLength(1);
    expect(count(store.text, "**Q1**: 2.4 m")).toBe(1);
    expect(r.tt.pending().filter((p: any) => !p.written)).toHaveLength(0);
  });

  it("PendingWrite holds a confirmed answer once both attempts fail (down); the walk goes on", async () => {
    const store = failing(); store.failNext = 2;            // 2 attempts, both fail -> down
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m");
    const said = await r.say("yes");
    expect(said).toMatch(/couldn.t save|could not save|not saved|keep/i);
    expect(said).toContain("Is the north gate wide enough?");        // it moved on
    expect(store.writes).toHaveLength(0);
    const p = r.tt.pending();
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ issueId: "1", field: "answer", text: "2.4 m", written: false });
    expect(p[0].confirmedAt).toBe(new Date(r.clock.now()).toISOString());
    expect(typeof p[0].sessionId).toBe("string");
    expect(r.tt.state().answered).toContain("1");                      // confirmed counts as answered in the session
  });

  it("the next turn retries it; it is written once and pending clears", async () => {
    const store = failing(); store.failNext = 2;            // both attempts of the first save fail
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes");
    await r.say("Yes");                                                // Q2 answer, confirm
    await r.say("yes");
    expect(store.writes.length).toBeGreaterThanOrEqual(1);
    expect(count(store.text, "**Q1**: 2.4 m")).toBe(1);
    expect(count(store.text, "**Q2**: Yes")).toBe(1);
    expect(count(store.text, "## Answers")).toBe(1);
    expect(r.tt.pending().filter((p: any) => !p.written)).toHaveLength(0);
  });

  it("flush() retries on demand and is idempotent", async () => {
    const store = failing(); store.failNext = 4;            // two saves x 2 attempts each fail
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes");
    await r.tt.flush();                                                // second failure (2 attempts)
    expect(r.tt.pending().filter((p: any) => !p.written)).toHaveLength(1);
    await r.tt.flush();
    await r.tt.flush(); await r.tt.flush();
    expect(count(store.text, "**Q1**: 2.4 m")).toBe(1);
    expect(store.writes).toHaveLength(1);
    expect(r.tt.pending().filter((p: any) => !p.written)).toHaveLength(0);
  });

  it("stop while a write is pending retries once more, tells the user if it still fails, and keeps it in the snapshot", async () => {
    const store = failing(); store.failNext = 5;
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes");
    const said = await r.say("stop");
    expect(said).toMatch(/not saved|couldn.t save|could not save|kept|keep/i);
    const snap = JSON.parse(JSON.stringify(r.tt.snapshot()));
    store.failNext = 0;
    const b = rig({ mode, store, snapshot: snap });
    await b.tt.start(); await b.tt.flush();
    expect(count(store.text, "**Q1**: 2.4 m")).toBe(1);
    await b.tt.flush();
    expect(count(store.text, "**Q1**: 2.4 m")).toBe(1);
    expect(store.writes).toHaveLength(1);
  });

  it("several confirmed answers queue up in order while the store is down, and land in one section when it returns", async () => {
    const store = failing(); store.failNext = 1000;
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes");
    await r.say("Yes"); await r.say("yes");
    await r.say("Tin"); await r.say("yes");
    expect(r.tt.pending().filter((p: any) => !p.written).map((p: any) => p.issueId)).toEqual(["1", "2", "3"]);
    store.failNext = 0;
    await r.tt.flush();
    const lines = store.text.slice(store.text.indexOf("## Answers")).split("\n").filter((l) => /^\d+\./.test(l));
    expect(lines.map((l) => l.slice(0, 2))).toEqual(["1.", "2.", "3."]);
    expect(count(store.text, "## Answers")).toBe(1);
  });

  it("a rejected write that is a non-412 error is not retried in a tight loop (bounded attempts per turn)", async () => {
    const store = failing(); store.failNext = 1000;
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m");
    let attempts = 0; const w = store.write.bind(store); store.write = async (t, v) => { attempts++; return w(t, v); };
    await r.say("yes");
    expect(attempts).toBeLessThanOrEqual(2);
  });
});

describe.each(MODES)("V6 If-Match conflicts (%s)", (mode) => {
  it("on 412 it re-reads and retries once; the PC's edit is kept and our answer lands", async () => {
    const store = new FakeStore();
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m");
    store.external("\nA PC edit.\n");                                  // version moves on after the agent's last read
    await r.say("yes");
    expect(store.writes).toHaveLength(1);
    expect(store.text).toContain("A PC edit.");
    expect(store.text).toContain("**Q1**: 2.4 m");
    expect(store.writes[0].ifMatch).toBe(store.version - 1);
    expect(store.reads).toBeGreaterThanOrEqual(2);                     // it re-read
    expect(r.tt.pending().filter((p: any) => !p.written)).toHaveLength(0);
  });

  it("if the retry also gets 412, it stops, tells the user, and keeps the answer pending (no third try)", async () => {
    const store = new FakeStore();
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m");
    store.conflictNext = 2;                                            // each write attempt is raced by another edit
    let attempts = 0; const w = store.write.bind(store); store.write = async (t, v) => { attempts++; return w(t, v); };
    const said = await r.say("yes");
    expect(attempts).toBe(2);
    expect(said).toMatch(/changed|conflict|edited/i);
    expect(r.tt.pending().filter((p: any) => !p.written)).toHaveLength(1);
    expect(store.text).not.toContain("**Q1**");
    expect(store.writes).toHaveLength(0);
  });

  it("a pending answer blocked by a conflict is written later without duplicating", async () => {
    const store = new FakeStore();
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m");
    store.conflictNext = 2;
    await r.say("yes");
    await r.tt.flush();
    await r.tt.flush();
    expect(count(store.text, "**Q1**: 2.4 m")).toBe(1);
    expect(count(store.text, "## Answers")).toBe(1);
    expect(store.text).toContain("Edited on a PC.");
  });

  it("an Answers section already in the file (an earlier session) is extended, not duplicated", async () => {
    const store = new FakeStore(FILE + "\n## Answers (talk-through 2026-12-12 10:40)\n1. **Q1**: 1.8 m\n");
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("skip");
    await r.say("Yes"); await r.say("yes");
    expect(count(store.text, "## Answers")).toBe(1);
    expect(store.text).toContain("**Q2**: Yes");
  });
});
