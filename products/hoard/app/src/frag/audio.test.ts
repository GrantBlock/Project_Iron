import { describe, expect, it } from "vitest";
import { audioExt, clipName, elapsedText, pickAudioType, recordError } from "./recorder";
import { attachmentPath, isAudio, withTranscript } from "./store";

// H11 (Coder): recorder helpers and the transcript state rules.
describe("H11 recorder helpers", () => {
  it("picks webm/opus first, then mp4/aac, else lets the browser choose", () => {
    expect(pickAudioType((t) => /webm/.test(t))).toBe("audio/webm;codecs=opus");
    expect(pickAudioType((t) => /mp4/.test(t))).toBe("audio/mp4;codecs=mp4a.40.2");
    expect(pickAudioType(() => false)).toBeUndefined();
    expect(pickAudioType(() => { throw new Error("x"); })).toBeUndefined();
  });
  it("names clips note-<time>.webm or .m4a", () => {
    expect(audioExt("audio/webm")).toBe("webm");
    expect(audioExt("audio/mp4;codecs=mp4a.40.2")).toBe("m4a");
    expect(clipName("audio/webm", new Date(2026, 11, 14, 9, 5, 7))).toBe("note-20261214-090507.webm");
  });
  it("shows elapsed time as m:ss", () => {
    expect(elapsedText(0)).toBe("0:00");
    expect(elapsedText(7_400)).toBe("0:07");
    expect(elapsedText(65_000)).toBe("1:05");
  });
  it("says microphone when permission is refused", () => {
    expect(recordError(new DOMException("no", "NotAllowedError"))).toMatch(/microphone/i);
    expect(recordError(new Error("x"))).toMatch(/microphone/i);
  });
});

describe("H11 transcript state", () => {
  it("audio attachments and their path", () => {
    expect(isAudio({ mime: "audio/webm;codecs=opus" })).toBe(true);
    expect(isAudio({ mime: "image/png" })).toBe(false);
    expect(attachmentPath({ id: "up-3", name: "note-1.webm" })).toBe("/Frag/uploads/up-3/note-1.webm");
  });
  it("never goes back: done stays done, running keeps its job id", () => {
    let m = withTranscript({}, "/p", { state: "queued" });
    m = withTranscript(m, "/p", { state: "done", text: "hi" });
    m = withTranscript(m, "/p", { state: "running", jobId: "job-1" });
    expect(m["/p"]).toEqual({ state: "done", text: "hi", jobId: "job-1" });
    m = withTranscript(m, "/p", { state: "queued" });
    expect(m["/p"].state).toBe("done");
  });
});
