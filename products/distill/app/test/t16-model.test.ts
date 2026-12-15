// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { addEntry, aiCallout, actionLabel, formatEntry, parseAiNotes, AI_ACTIONS, type AiEntry } from "../src/ai/model";
import { audioEmbed, audioFileName, canTranscribe, chipText, isAudioEmbed, isAudioName, parseJob, parseTranscribeStatus, pickRecorderFormat, recorderError, transcriptPathOf } from "../src/audio/model";

// T16 acceptance (Lydia, before the code): the pure helpers of `src/audio/model.ts` (test/T16-CONTRACT.md "Names used by Vitest") and the transcript as an entry of the AI notes
// file (`src/ai/model.ts`). Red until the module exists. No microphone, no network.
describe("file names and formats (T16-1, Build 1)", () => {
  it("audio-YYYY-MM-DD-HHMM.<ext> in local time; a taken name gets -2, -3 before the extension", () => {
    const t = new Date(2026, 11, 15, 9, 5);
    expect(audioFileName(t, "m4a", [])).toBe("audio-2026-12-15-0905.m4a");
    expect(audioFileName(t, "webm", ["audio-2026-12-15-0905.webm"])).toBe("audio-2026-12-15-0905-2.webm");
    expect(audioFileName(t, "webm", ["AUDIO-2026-12-15-0905.WEBM", "audio-2026-12-15-0905-2.webm"])).toBe("audio-2026-12-15-0905-3.webm");
    expect(audioFileName(new Date(2026, 0, 31, 23, 59), "ogg", [])).toBe("audio-2026-01-31-2359.ogg");
    expect(audioFileName(t, "m4a", ["audio-2026-12-15-0905.webm"])).toBe("audio-2026-12-15-0905.m4a");
  });
  it("the recorder format: the first supported of mp4 (m4a), webm/opus, ogg/opus; none gives null", () => {
    const only = (...ok: string[]) => (m: string) => ok.includes(m);
    expect(pickRecorderFormat(only("audio/mp4", "audio/webm;codecs=opus"))).toEqual({ mime: "audio/mp4", ext: "m4a" });
    expect(pickRecorderFormat(only("audio/webm;codecs=opus", "audio/ogg;codecs=opus"))).toEqual({ mime: "audio/webm;codecs=opus", ext: "webm" });
    expect(pickRecorderFormat(only("audio/ogg;codecs=opus"))).toEqual({ mime: "audio/ogg;codecs=opus", ext: "ogg" });
    expect(pickRecorderFormat(() => false)).toBeNull();
  });
  it("the embed, the names Distill makes, and any audio target Obsidian could have written", () => {
    expect(audioEmbed("audio-2026-12-15-0905.m4a")).toBe("![[audio-2026-12-15-0905.m4a]]");
    for (const ok of ["audio-2026-12-15-0905.m4a", "audio-2026-12-15-0905-2.webm", "audio-2026-12-15-0905.ogg"]) expect(isAudioName(ok), ok).toBe(true);
    for (const bad of ["audio-2026-12-15.m4a", "audio-2026-12-15-0905.wav", "clip.m4a", "audio-2026-12-15-0905.m4a.transcript.md", "audio-2026-12-15-0905"]) expect(isAudioName(bad), bad).toBe(false);
    for (const ok of ["a.m4a", "Recording 12.MP3", "x/y.wav", "z.ogg", "q.webm", "r.aac", "s.flac"]) expect(isAudioEmbed(ok), ok).toBe(true);
    for (const no of ["pic.png", "note.md", "a.m4a.transcript.md", "audio", "x.excalidraw.md"]) expect(isAudioEmbed(no), no).toBe(false);
    expect(transcriptPathOf("Shared/Plant/Handbook.assets/audio-2026-12-15-0905.webm")).toBe("Shared/Plant/Handbook.assets/audio-2026-12-15-0905.webm.transcript.md");
  });
});

describe("when Transcribe is offered (T16-2, Build 4)", () => {
  it("only with a host, a model and a Shared note (A: a Local note's audio never leaves the PC)", () => {
    expect(canTranscribe({ host: true, model: "parakeet-tdt-0.6b-v3", scope: "shared" })).toBe(true);
    expect(canTranscribe({ host: false, model: "parakeet-tdt-0.6b-v3", scope: "shared" })).toBe(false);
    expect(canTranscribe({ host: true, model: null, scope: "shared" })).toBe(false);
    expect(canTranscribe({ host: true, model: "parakeet-tdt-0.6b-v3", scope: "local" })).toBe(false);
    expect(canTranscribe({ host: false, model: null, scope: "local" })).toBe(false);
    expect(canTranscribe({ host: true, model: "", scope: "shared" })).toBe(false);
  });
  it("the host's answers are checked: status { model: string | null }, a job { id, state, path, transcriptPath? }", () => {
    expect(parseTranscribeStatus({ model: "parakeet-tdt-0.6b-v3" })).toEqual({ model: "parakeet-tdt-0.6b-v3" });
    expect(parseTranscribeStatus({ model: null })).toEqual({ model: null });
    for (const bad of [null, "x", {}, { model: 3 }, { model: ["a"] }, []]) expect(parseTranscribeStatus(bad), JSON.stringify(bad)).toBeNull();
    expect(parseJob({ id: "j1", state: "queued", path: "Shared/P/a.assets/x.webm" })).toEqual({ id: "j1", state: "queued", path: "Shared/P/a.assets/x.webm" });
    expect(parseJob({ id: "j1", state: "done", path: "p", transcriptPath: "p.transcript.md" })).toEqual({ id: "j1", state: "done", path: "p", transcriptPath: "p.transcript.md" });
    for (const bad of [null, {}, { id: "j", state: "waiting", path: "p" }, { id: "", state: "done", path: "p" }, { id: "j", state: "done" }, { id: "j", state: "done", path: "p", transcriptPath: 5 }, "job"]) expect(parseJob(bad), JSON.stringify(bad)).toBeNull();
  });
  it("the chip says what the job is doing", () => {
    expect(chipText("queued")).toBe("Transcribing… queued");
    expect(chipText("running")).toBe("Transcribing…");
    expect(chipText("done")).toBe("Transcript ready");
    expect(chipText("failed")).toBe("Transcription failed");
  });
});

describe("a refused or missing microphone is explained in words (T16 safety)", () => {
  it("each failure has its own sentence, never the browser's text", () => {
    expect(recorderError({ name: "NotAllowedError" })).toMatch(/microphone/i);
    expect(recorderError({ name: "NotAllowedError" })).toMatch(/denied|allow/i);
    expect(recorderError({ name: "SecurityError" })).toMatch(/denied|allow/i);
    expect(recorderError({ name: "NotFoundError" })).toMatch(/no microphone/i);
    expect(recorderError({ name: "OverconstrainedError" })).toMatch(/no microphone/i);
    expect(recorderError({ name: "NotReadableError" })).toMatch(/busy|cannot be used/i);
    for (const odd of [{ name: "AbortError" }, {}, null, { name: "TypeError" }]) expect(recorderError(odd), JSON.stringify(odd)).toMatch(/could not start/i);
  });
});

describe("the transcript is an AI notes entry (T16-3, A)", () => {
  const E: AiEntry = { action: "transcript", service: "core", time: "2026-12-15 09:30", text: "[00:00] words\n[00:06] more words" };
  it("action transcript, label Transcript, handled like the others; the menu still has the five actions", () => {
    expect(actionLabel("transcript")).toBe("Transcript");
    expect(formatEntry(E)).toBe("<!-- ai-note -->\n## Transcript · Netting core · 2026-12-15 09:30\n\n[00:00] words\n[00:06] more words\n");
    expect(parseAiNotes(addEntry("", E))).toEqual([E]);
    expect(AI_ACTIONS.map((a) => a.id)).toEqual(["summarize", "extract-actions", "condense-frag", "suggest", "distill-selection"]);
  });
  it("Insert into note puts it in the callout of an AI-enabled note", () => {
    expect(aiCallout(E)).toBe("> [!ai] Transcript · Netting core · 2026-12-15 09:30\n> [00:00] words\n> [00:06] more words");
  });
});
