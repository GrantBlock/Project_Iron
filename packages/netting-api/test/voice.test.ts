// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// V8 (Lydia, tests first): the voice schemas, endpoints and openapi entries Hoard's Talk-through screen (H12) and the
// scripted test client build on. Shapes are VOICE.md "Data model" as written; marked (A) where VOICE.md is silent.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as api from "../src/index";
import { REQUIRED_ENDPOINTS } from "./endpoints";

type Schema = { safeParse: (v: unknown) => { success: boolean } };
const ISO = "2026-12-14T10:00:00.000Z";
const S = api as unknown as Record<string, Schema>;
const ok = (n: string, v: unknown) => S[n].safeParse(v).success;
import { voiceFx } from "./voiceFixtures";

const valid: Array<[string, Record<string, unknown>, string[]]> = [
  ["VoiceSession", voiceFx.voiceSession, ["endedAt", "fragSessionId"]],
  ["IssueEntry", voiceFx.issueEntry, ["answer", "notes"]],
  ["Turn", voiceFx.turn, []],
  ["PendingWrite", voiceFx.pendingWrite, []],
  ["TranscribeJob", voiceFx.transcribeJob, ["transcriptPath", "error"]],
  ["Caption", voiceFx.caption, []],
  ["VoiceSessionCreate", voiceFx.create, []],
  ["VoiceSessionCreated", voiceFx.created, []],
  ["WebrtcAnswer", voiceFx.answer, []],
  ["VoiceModeSwitch", voiceFx.modeSwitch, []],
  ["PttMark", voiceFx.mark, []],
];

describe("V8 netting-api: voice schemas", () => {
  it("VoiceMode is exactly push_to_talk and call", () => {
    expect((api as unknown as { VoiceMode: { options: string[] } }).VoiceMode.options.sort()).toEqual(["call", "push_to_talk"]);
  });

  for (const [name, fx, optional] of valid) {
    describe(name, () => {
      it("accepts the valid fixture", () => expect(ok(name, fx)).toBe(true));
      it("rejects non-objects", () => { for (const v of [null, 5, "x", []]) expect(ok(name, v)).toBe(false); });
      for (const k of Object.keys(fx)) {
        if (optional.includes(k)) it(`${k} is optional`, () => { const { [k]: _, ...rest } = fx; expect(ok(name, rest)).toBe(true); });
        else it(`${k} is required`, () => { const { [k]: _, ...rest } = fx; expect(ok(name, rest)).toBe(false); });
      }
    });
  }

  it("VoiceSession: bad kind, mode, state, times and answered[] fail", () => {
    const v = voiceFx.voiceSession;
    for (const bad of [{ kind: "chat" }, { mode: "walkie" }, { state: "done" }, { startedAt: "yesterday" }, { answered: [1] }, { deferred: "1" }, { issuesPath: "" }, { id: "" }]) {
      expect(ok("VoiceSession", { ...v, ...bad }), JSON.stringify(bad)).toBe(false);
    }
    for (const s of ["live", "paused", "ended"]) expect(ok("VoiceSession", { ...v, state: s })).toBe(true);
    expect(ok("VoiceSession", { ...v, mode: "call", endedAt: ISO, state: "ended" })).toBe(true);
  });
  it("IssueEntry: n is a positive integer; status enum; options strings; answer and notes strings", () => {
    const v = voiceFx.issueEntry;
    for (const bad of [{ n: 0 }, { n: 1.5 }, { n: "1" }, { status: "closed" }, { options: [1] }, { label: "" }, { answer: 5 }, { notes: [] }]) {
      expect(ok("IssueEntry", { ...v, ...bad }), JSON.stringify(bad)).toBe(false);
    }
    for (const s of ["open", "answered", "deferred"]) expect(ok("IssueEntry", { ...v, status: s })).toBe(true);
    expect(ok("IssueEntry", { ...v, options: [] })).toBe(true);
  });
  it("Turn: speaker enum, non-negative integer ms, endMs not before startMs", () => {
    const v = voiceFx.turn;
    for (const bad of [{ speaker: "system" }, { startMs: -1 }, { startMs: 1.5 }, { endMs: 100 }, { text: 5 }, { sessionId: "" }]) {
      expect(ok("Turn", { ...v, ...bad }), JSON.stringify(bad)).toBe(false);
    }
    expect(ok("Turn", { ...v, speaker: "agent" })).toBe(true);
    expect(ok("Turn", { ...v, startMs: 5, endMs: 5 })).toBe(true);
  });
  it("PendingWrite: field answer|notes, confirmedAt ISO, written boolean", () => {
    const v = voiceFx.pendingWrite;
    for (const bad of [{ field: "label" }, { confirmedAt: "now" }, { written: "no" }, { text: 1 }]) expect(ok("PendingWrite", { ...v, ...bad }), JSON.stringify(bad)).toBe(false);
    expect(ok("PendingWrite", { ...v, field: "notes", written: true })).toBe(true);
  });
  it("TranscribeJob: state enum", () => {
    const v = voiceFx.transcribeJob;
    expect(ok("TranscribeJob", { ...v, state: "cancelled" })).toBe(false);
    for (const s of ["queued", "running", "done", "failed"]) expect(ok("TranscribeJob", { ...v, state: s })).toBe(true);
    expect(ok("TranscribeJob", { ...v, state: "done", transcriptPath: "/Shared/rec.md" })).toBe(true);
    expect(ok("TranscribeJob", { ...v, state: "failed", error: "[reason]" })).toBe(true);
  });
  it("Caption: speaker agent|user, text string (may be empty), final boolean", () => {
    const v = voiceFx.caption;
    for (const bad of [{ speaker: "system" }, { text: 1 }, { final: "yes" }]) expect(ok("Caption", { ...v, ...bad }), JSON.stringify(bad)).toBe(false);
    expect(ok("Caption", { ...v, speaker: "user", final: true })).toBe(true);
  });
  it("VoiceSessionCreate: kind is talkthrough only, mode enum, path non-empty (A: no extra keys needed)", () => {
    const v = voiceFx.create;
    for (const bad of [{ kind: "chat" }, { mode: "walkie" }, { path: "" }, { path: 5 }]) expect(ok("VoiceSessionCreate", { ...v, ...bad }), JSON.stringify(bad)).toBe(false);
    expect(ok("VoiceSessionCreate", { ...v, mode: "push_to_talk" })).toBe(true);
  });
  it("VoiceSessionCreated / WebrtcAnswer: offer and answer carry a type and a non-empty sdp (A)", () => {
    expect(ok("VoiceSessionCreated", { ...voiceFx.created, webrtcOffer: { type: "answer", sdp: "x" } })).toBe(false);
    expect(ok("VoiceSessionCreated", { ...voiceFx.created, webrtcOffer: { type: "offer", sdp: "" } })).toBe(false);
    expect(ok("WebrtcAnswer", { type: "offer", sdp: "x" })).toBe(false);
    expect(ok("WebrtcAnswer", { type: "answer", sdp: "" })).toBe(false);
  });
  it("PttMark: type ptt.start|ptt.stop, clipId non-empty, atMs non-negative integer (A: marks on the data channel)", () => {
    for (const bad of [{ type: "ptt.pause" }, { clipId: "" }, { atMs: -1 }, { atMs: 1.2 }]) expect(ok("PttMark", { ...voiceFx.mark, ...bad }), JSON.stringify(bad)).toBe(false);
    expect(ok("PttMark", { ...voiceFx.mark, type: "ptt.stop", atMs: 2500 })).toBe(true);
  });
});

describe("V8 netting-api: voice endpoints", () => {
  const at = (m: string, p: string) => api.endpoints.find((e) => e.method === m && e.path === p);
  const voice = [
    "GET /speech/status", "POST /transcribe", "GET /jobs/{id}", "POST /voice/sessions", "POST /voice/sessions/{id}/answer",
    "POST /voice/sessions/{id}/mode", "POST /voice/sessions/{id}/end", "GET /voice/sessions/{id}",
  ];
  it("every voice call of VOICE.md / SPEC 3.2 is in `endpoints` (also in REQUIRED_ENDPOINTS), scope voice", () => {
    for (const k of voice) {
      expect(REQUIRED_ENDPOINTS, k).toContain(k);
      const [m, p] = k.split(" ");
      expect(at(m, p), k).toBeDefined();
      expect(at(m, p)!.scope, k).toBe("voice");
    }
  });
  it("response models are named, not `json`", () => {
    expect(at("POST", "/voice/sessions")!.response).toBe("VoiceSessionCreated");
    for (const k of ["POST /voice/sessions/{id}/answer", "POST /voice/sessions/{id}/mode", "POST /voice/sessions/{id}/end", "GET /voice/sessions/{id}"]) {
      const [m, p] = k.split(" ");
      expect(at(m, p)!.response, k).toBe("VoiceSession");
    }
    expect(at("GET", "/jobs/{id}")!.response).toBe("TranscribeJob");
  });
  it("POST /voice/sessions and /transcribe create (Idempotency-Key)", () => {
    expect(at("POST", "/voice/sessions")!.creates).toBe(true);
    expect(at("POST", "/transcribe")!.creates).toBe(true);
  });
  it("every named response model is exported", () => {
    for (const k of voice) { const [m, p] = k.split(" "); const r = at(m, p)!.response; if (/^[A-Z]/.test(r) && !r.startsWith("Page(")) expect(S[r], r).toBeDefined(); }
  });
});

describe("V8 netting-api: openapi.yaml voice entries", () => {
  const text = readFileSync(new URL("../openapi.yaml", import.meta.url), "utf8");
  it("components.schemas names every voice model", () => {
    for (const n of ["VoiceSession", "IssueEntry", "Turn", "PendingWrite", "TranscribeJob", "Caption", "VoiceSessionCreate", "VoiceSessionCreated", "WebrtcAnswer", "VoiceModeSwitch", "PttMark", "VoiceMode"]) {
      expect(text, n).toMatch(new RegExp(`^ {4}${n}:\\s*$`, "m"));
    }
  });
  const block = (path: string) => {
    const i = text.indexOf(`\n  "${path}":\n`);
    expect(i, path).toBeGreaterThan(-1);
    const rest = text.slice(i + 1);
    const m = /\n {2}["']?\//.exec(rest.slice(3)); // next path
    return m ? rest.slice(0, m.index + 3) : rest;
  };
  it("voice operations $ref their request and response schemas", () => {
    expect(block("/voice/sessions")).toMatch(/#\/components\/schemas\/VoiceSessionCreate\b/);
    expect(block("/voice/sessions")).toMatch(/#\/components\/schemas\/VoiceSessionCreated\b/);
    expect(block("/voice/sessions/{id}/answer")).toMatch(/#\/components\/schemas\/WebrtcAnswer\b/);
    expect(block("/voice/sessions/{id}/mode")).toMatch(/#\/components\/schemas\/VoiceModeSwitch\b/);
    for (const p of ["/voice/sessions/{id}/answer", "/voice/sessions/{id}/mode", "/voice/sessions/{id}/end", "/voice/sessions/{id}"]) expect(block(p), p).toMatch(/#\/components\/schemas\/VoiceSession\b/);
    expect(block("/jobs/{id}")).toMatch(/#\/components\/schemas\/TranscribeJob\b/);
  });
});
