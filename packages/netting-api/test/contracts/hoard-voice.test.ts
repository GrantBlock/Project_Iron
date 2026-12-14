// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// V8 recorded-call contract suite: Hoard H12 Talk-through (Draft) against the fake. Synthetic data only.
import { describe, expect, it } from "vitest";
import { resolveSchema, runContractSuite, type Call } from "./helpers";
import { voiceFx as v } from "../voiceFixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const ended = { ...v.voiceSession, state: "ended", endedAt: "2026-12-14T10:05:00.000Z", answered: ["1"], deferred: ["2"] };

const calls: Call[] = [
  { name: "start Talk through in Push to talk", method: "POST", path: "/voice/sessions", headers: IK, request: { ...v.create, mode: "push_to_talk" }, requestSchema: "VoiceSessionCreate", status: 201, schema: "VoiceSessionCreated", response: v.created },
  { name: "send the WebRTC answer", method: "POST", path: "/voice/sessions/vs-1/answer", headers: IK, request: v.answer, requestSchema: "WebrtcAnswer", status: 200, schema: "VoiceSession", response: v.voiceSession },
  { name: "session state after a held clip", method: "GET", path: "/voice/sessions/vs-1", status: 200, schema: "VoiceSession", response: { ...v.voiceSession, currentIssueId: "2", answered: ["1"] } },
  { name: "switch to Call mid-session", method: "POST", path: "/voice/sessions/vs-1/mode", headers: IK, request: v.modeSwitch, requestSchema: "VoiceModeSwitch", status: 200, schema: "VoiceSession", response: { ...v.voiceSession, mode: "call", currentIssueId: "2", answered: ["1"] } },
  { name: "end the session", method: "POST", path: "/voice/sessions/vs-1/end", headers: IK, status: 200, schema: "VoiceSession", response: ended },
  { name: "state of an ended session", method: "GET", path: "/voice/sessions/vs-1", status: 200, schema: "VoiceSession", response: ended },
  { name: "unknown session", method: "GET", path: "/voice/sessions/vs-404", status: 404, schema: "ApiError", response: { code: "not_found", message: "No such voice session." } },
  { name: "no voice scope", method: "POST", path: "/voice/sessions", headers: IK, request: v.create, status: 403, schema: "ApiError", response: { code: "forbidden", message: "Scope voice is required." } },
  { name: "no host speech service", method: "POST", path: "/voice/sessions", headers: IK, request: v.create, status: 503, schema: "ApiError", response: { code: "speech_unavailable", message: "Speech service is down." } },
];
runContractSuite("hoard-voice", calls, [
  "POST /voice/sessions", "POST /voice/sessions/{id}/answer", "GET /voice/sessions/{id}", "POST /voice/sessions/{id}/mode", "POST /voice/sessions/{id}/end",
]);

describe("V8 contract: Hoard Talk-through flow", () => {
  it("session id is kept across the mode switch", () => {
    const sw = calls.find((c) => c.path.endsWith("/mode"))!.response as { id: string; mode: string };
    expect(sw.id).toBe(v.created.sessionId);
    expect(sw.mode).toBe("call");
  });
  it("ending leaves state ended with endedAt", () => {
    const e = calls.find((c) => c.path.endsWith("/end"))!.response as { state: string; endedAt?: string };
    expect(e.state).toBe("ended");
    expect(e.endedAt).toBeTruthy();
  });
  it("captions on the data channel parse as Caption (partial then final), in both speakers", () => {
    const caps = [
      { speaker: "agent", text: "I found 2 open questions", final: true },
      { speaker: "user", text: "merge", final: false },
      { speaker: "user", text: "merge it", final: true },
    ];
    for (const c of caps) expect(resolveSchema("Caption").safeParse(c).success).toBe(true);
    expect(caps.at(-1)!.final).toBe(true);
  });
  it("push-to-talk marks (start then stop) parse as PttMark and the stop is not before the start", () => {
    const marks = [{ type: "ptt.start", clipId: "clip-1", atMs: 100 }, { type: "ptt.stop", clipId: "clip-1", atMs: 2100 }];
    for (const m of marks) expect(resolveSchema("PttMark").safeParse(m).success).toBe(true);
    expect(marks[1].atMs).toBeGreaterThanOrEqual(marks[0].atMs);
  });
});
