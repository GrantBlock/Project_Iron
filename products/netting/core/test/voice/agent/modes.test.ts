// SPDX-License-Identifier: AGPL-3.0-only
// V6: Push to talk vs Call changes only how replies are delivered; switching mid-session keeps all state.
import { describe, it, expect } from "vitest";
import { rig, begin, walkFrom, FakeStore, expectedFile, count } from "./helpers";

describe("V6 modes", () => {
  it("the same script gives the same replies, state and file in both modes; only `delivery` differs", async () => {
    const script = ["yes", "2.4 m", "yes", "defer", "skip", "go back", "Slate", "yes", "Pale grey", "yes"];
    const out: Record<string, { said: string[]; file: string; state: any; delivery: Set<string> }> = {};
    for (const mode of ["push_to_talk", "call"] as const) {
      const r = rig({ mode });
      await begin(r);
      const delivery = new Set<string>([r.last.delivery]);
      for (const t of script) { await r.say(t); delivery.add(r.last.delivery); }
      out[mode] = { said: r.said, file: r.store.text, state: r.tt.state(), delivery };
    }
    expect(out.call.said).toEqual(out.push_to_talk.said);
    expect(out.call.file).toBe(out.push_to_talk.file);
    const { mode: _a, ...a } = out.call.state, { mode: _b, ...b } = out.push_to_talk.state;
    expect(a).toEqual(b);
    expect([...out.push_to_talk.delivery]).toEqual(["text"]);
    expect([...out.call.delivery]).toEqual(["speech"]);
  });

  it("an unknown mode is refused at creation, and setMode refuses one without changing state", async () => {
    expect(() => rig({ mode: "shout" as any })).toThrow();
    const r = rig();
    await walkFrom(r);
    await expect(Promise.resolve().then(() => r.tt.setMode("shout" as any))).rejects.toThrow();
    expect(r.tt.state().mode).toBe("push_to_talk");
  });

  it("switching mode keeps the current issue, answered, deferred and the file", async () => {
    const r = rig({ mode: "push_to_talk" });
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes");
    await r.say("defer");
    const before = r.tt.state();
    const out = await r.tt.setMode("call");
    expect(r.tt.state()).toMatchObject({ mode: "call", phase: before.phase, currentIssueId: before.currentIssueId, answered: before.answered, deferred: before.deferred });
    expect(r.store.writes).toHaveLength(1);                            // switching writes nothing
    await r.say("Slate");
    expect(r.last.delivery).toBe("speech");
    expect(Array.isArray(out?.replies ?? [])).toBe(true);
    await r.tt.setMode("push_to_talk");
    await r.say("yes");
    expect(r.last.delivery).toBe("text");
    expect(r.store.text).toBe(expectedFile([{ n: 1, label: "Q1", answer: "2.4 m" }, { n: 3, label: "Q3", answer: "Slate" }]));
  });

  it("switching in the middle of a confirmation keeps it: a yes in the new mode saves the same answer once", async () => {
    const r = rig({ mode: "call" });
    await walkFrom(r);
    await r.say("2.4 m");
    await r.tt.setMode("push_to_talk");
    expect(r.store.writes).toHaveLength(0);
    await r.say("yes");
    expect(count(r.store.text, "**Q1**: 2.4 m")).toBe(1);
    expect(r.store.writes).toHaveLength(1);
  });

  it("switching while a write is pending keeps the PendingWrite and still retries it", async () => {
    const store = new FakeStore(); store.failNext = 2;   // both attempts fail -> pending
    const r = rig({ mode: "call", store });
    await walkFrom(r);
    await r.say("2.4 m"); await r.say("yes");
    await r.tt.setMode("push_to_talk");
    expect(r.tt.pending().filter((p: any) => !p.written)).toHaveLength(1);
    await r.tt.flush();
    expect(count(store.text, "**Q1**: 2.4 m")).toBe(1);
  });

  it("switching to the mode already active changes nothing", async () => {
    const r = rig({ mode: "call" });
    await walkFrom(r);
    const before = JSON.stringify(r.tt.state());
    await r.tt.setMode("call");
    expect(JSON.stringify(r.tt.state())).toBe(before);
  });

  it("switching before the list is confirmed keeps the confirm step", async () => {
    const r = rig({ mode: "push_to_talk" });
    await begin(r);
    await r.tt.setMode("call");
    expect(r.tt.state().phase).toBe("confirm_list");
    await r.say("yes");
    expect(r.tt.state().phase).toBe("walking");
  });

  it("many switches, then the script ends with every answer written once", async () => {
    const r = rig();
    await walkFrom(r);
    const modes = ["call", "push_to_talk", "call", "push_to_talk"] as const;
    const script = ["2.4 m", "yes", "Yes", "yes", "Tin", "yes", "Pale grey", "yes"];
    for (let i = 0; i < script.length; i++) { await r.tt.setMode(modes[i % 4]); await r.say(script[i]); }
    expect(r.tt.state()).toMatchObject({ phase: "done", answered: ["1", "2", "3", "4"] });
    for (const l of ["Q1**: 2.4 m", "Q2**: Yes", "Q3**: Tin", "Q4**: Pale grey"]) expect(count(r.store.text, l)).toBe(1);
  });
});
