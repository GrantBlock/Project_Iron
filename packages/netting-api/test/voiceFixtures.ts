// SPDX-License-Identifier: Apache-2.0
// Invented voice fixtures for V8 (no real issues, audio or hosts).
const ISO = "2026-12-14T10:00:00.000Z";

export const voiceFx = {
  voiceSession: { id: "vs-1", kind: "talkthrough", mode: "push_to_talk", issuesPath: "/Shared/issues.md", startedAt: ISO, state: "live", currentIssueId: "1", answered: [], deferred: [], fragSessionId: "frag-1" },
  issueEntry: { n: 1, label: "[issue-label-1]", question: "[question-1]?", options: ["[option-a]", "[option-b]"], sourceExcerpt: "[excerpt-1]", status: "open" },
  turn: { sessionId: "vs-1", speaker: "user", text: "[answer-1]", startMs: 1200, endMs: 3400 },
  pendingWrite: { sessionId: "vs-1", issueId: "1", field: "answer", text: "[answer-1]", confirmedAt: ISO, written: false },
  transcribeJob: { id: "job-1", path: "/Shared/rec.m4a", state: "queued" },
  caption: { speaker: "agent", text: "[caption-1]", final: false },
  create: { kind: "talkthrough", path: "/Shared/issues.md", mode: "call" },
  created: { sessionId: "vs-1", webrtcOffer: { type: "offer", sdp: "[sdp-offer]" } },
  answer: { type: "answer", sdp: "[sdp-answer]" },
  modeSwitch: { mode: "call" },
  mark: { type: "ptt.start", clipId: "clip-1", atMs: 0 },
};

