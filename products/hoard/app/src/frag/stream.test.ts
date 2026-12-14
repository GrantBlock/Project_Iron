import { describe, expect, it } from "vitest";
import type { FragItem, SseEvent } from "@hoard/netting-api";
import { applyDelta, finishStreams, fragStore, noteRefusal, reduceEvent, streamsOf, type FragData } from "./store";

// H6 review r1 (Coder): streams are keyed by the answer's item id, end at frag.done or when a re-read thread holds
// the answer, and a phone's own note coming back over SSE is shown once.
const base = (p: Partial<FragData> = {}): FragData => ({ ...fragStore.get(), sessions: null, threads: {}, locals: [], sent: {}, streams: {}, ...p });
const answer = (id: string, sessionId = "s1"): FragItem => ({ id, sessionId, kind: "answer", body: `answer ${id}`, attachments: [], fromDevice: "[pc-1]", createdAt: "2026-12-14T10:00:00.000Z" });
const ev = (type: string, data: unknown, id = "1") => ({ id, type, data }) as unknown as SseEvent;
const thread = (items: FragItem[] = []) => ({ session: null, items, asOf: 0, fromCache: false, missing: false, loaded: true });

describe("H6 r1 streams", () => {
  it("two answers in one session stream side by side without mixing", () => {
    let s = applyDelta({}, { sessionId: "s1", itemId: "a", delta: "Hel" });
    s = applyDelta(s, { sessionId: "s1", itemId: "b", delta: "Two" });
    s = applyDelta(s, { sessionId: "s1", itemId: "a", delta: "lo" });
    expect(streamsOf(s, "s1")).toEqual([{ itemId: "a", text: "Hello" }, { itemId: "b", text: "Two" }]);
    expect(streamsOf(s, "s2")).toEqual([]);
  });

  it("frag.done ends only its own stream and adds the answer once", () => {
    let d = base({ threads: { s1: thread() } });
    d = { ...d, ...reduceEvent(d, ev("frag.delta", { sessionId: "s1", itemId: "a", delta: "x" })) };
    d = { ...d, ...reduceEvent(d, ev("frag.delta", { sessionId: "s1", itemId: "b", delta: "y" })) };
    d = { ...d, ...reduceEvent(d, ev("frag.done", answer("a"))) };
    expect(Object.keys(d.streams)).toEqual(["b"]);
    d = { ...d, ...reduceEvent(d, ev("frag.done", answer("a"))) }; // a duplicate done
    expect(d.threads.s1.items.map((i) => i.id)).toEqual(["a"]);
  });

  it("a re-read thread that holds the answer ends the stream (lost frag.done)", () => {
    const s = applyDelta({}, { sessionId: "s1", itemId: "a", delta: "partial" });
    expect(finishStreams(s, ["x", "a"])).toEqual({});
    expect(finishStreams(s, ["x"])).toBe(s);
  });

  it("the phone's own pending note arriving over SSE replaces its local row", () => {
    const d = base({
      threads: { s1: thread() },
      locals: [{ key: "k", sessionId: "s1", kind: "note", body: "hi", photos: [], fromDevice: "[phone-9]", createdAt: "", state: "pending" }],
    });
    const note = { ...answer("n1"), kind: "note" as const, body: "hi", fromDevice: "[phone-1]" };
    const p = reduceEvent(d, ev("frag.note.added", note))!;
    expect(p.locals).toEqual([]);
    expect(p.sent).toEqual({ n1: true });
    expect(p.threads!.s1.items).toHaveLength(1);
  });

  it("a refused note says so, and that nothing was posted", () => {
    expect(noteRefusal("bad_request", 2)).toMatch(/one of its photos.*bad_request.*Nothing was posted/);
  });
});
