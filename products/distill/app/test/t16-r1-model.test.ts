// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import {
  AUDIO_UPLOAD_BASE_MS,
  MAX_RECORDING_BYTES,
  MAX_RECORDING_MS,
  POLL_LIMIT_MS,
  allowGrantsMicrophone,
  limitMessage,
  pollDelayMs,
  recordingLimit,
  uploadDeadlineMs,
} from "../src/audio/model";

// T16 review r1 (Lydia, before the fixes): the pure parts of must-fix 2 (caps, upload deadline), should-fix 1 (poll back-off) and should-fix 4 (the frame's allow list). The cap
// values are [cap] placeholders for Grant (ISSUES 99): these tests pin their SHAPE, not a number. New names in src/audio/model.ts, contract "Review r1".
const MB = 1024 * 1024;

describe("caps (must-fix 2c) [cap]", () => {
  it("the duration and size caps are named constants of a sane order: minutes to hours, megabytes to a few hundred", () => {
    expect(MAX_RECORDING_MS).toBeGreaterThanOrEqual(10 * 60_000);
    expect(MAX_RECORDING_MS).toBeLessThanOrEqual(4 * 3_600_000);
    expect(MAX_RECORDING_BYTES).toBeGreaterThanOrEqual(10 * MB);
    expect(MAX_RECORDING_BYTES).toBeLessThanOrEqual(500 * MB);
  });
  it("recordingLimit(ms, bytes): null under both caps, 'duration' at the duration cap, 'size' at the size cap", () => {
    expect(recordingLimit(0, 0)).toBeNull();
    expect(recordingLimit(MAX_RECORDING_MS - 1, MAX_RECORDING_BYTES - 1)).toBeNull();
    expect(recordingLimit(MAX_RECORDING_MS, 1000)).toBe("duration");
    expect(recordingLimit(1000, MAX_RECORDING_BYTES)).toBe("size");
  });
  it("limitMessage says which cap was reached and that the recording was kept, in words", () => {
    const d = limitMessage("duration");
    const s = limitMessage("size");
    expect(d).toMatch(/limit|longest|maximum/i);
    expect(d).toMatch(/saved|kept/i);
    expect(s).toMatch(/limit|largest|maximum|size/i);
    expect(s).toMatch(/saved|kept/i);
    expect(d).not.toBe(s);
  });
});

describe("the audio upload deadline (must-fix 2b)", () => {
  it("is at least the usual 10 s, and for a small file no longer than a minute", () => {
    expect(AUDIO_UPLOAD_BASE_MS).toBeGreaterThanOrEqual(10_000);
    expect(uploadDeadlineMs(0)).toBeGreaterThanOrEqual(10_000);
    expect(uploadDeadlineMs(10_000)).toBeLessThanOrEqual(60_000);
  });
  it("grows with the size and never shrinks; a 50 MB recording gets minutes, not seconds", () => {
    let last = 0;
    for (const b of [0, 100_000, MB, 5 * MB, 20 * MB, 50 * MB, MAX_RECORDING_BYTES]) {
      const d = uploadDeadlineMs(b);
      expect(d, `${b} bytes`).toBeGreaterThanOrEqual(last);
      last = d;
    }
    expect(uploadDeadlineMs(5 * MB)).toBeGreaterThan(uploadDeadlineMs(100_000));
    expect(uploadDeadlineMs(50 * MB)).toBeGreaterThanOrEqual(120_000);
  });
  it("is finite and at most an hour even for the biggest allowed file", () => {
    expect(uploadDeadlineMs(MAX_RECORDING_BYTES)).toBeLessThanOrEqual(3_600_000);
  });
});

describe("job polling back-off (should-fix 1)", () => {
  it("starts short (at most 200 ms) for the first two seconds, so a quick job still shows 'running'", () => {
    for (const t of [0, 500, 1500]) expect(pollDelayMs(t), `${t} ms in`).toBeLessThanOrEqual(200);
    expect(pollDelayMs(0)).toBeGreaterThanOrEqual(50);
  });
  it("then slows down: never faster as time goes on, at least 1 s after a minute, at most 5 s", () => {
    let last = 0;
    for (let t = 0; t <= POLL_LIMIT_MS; t += 1000) {
      const d = pollDelayMs(t);
      expect(d, `${t} ms in`).toBeGreaterThanOrEqual(last);
      expect(d).toBeLessThanOrEqual(5000);
      last = d;
    }
    expect(pollDelayMs(60_000)).toBeGreaterThanOrEqual(1000);
  });
  it("a bounded number of requests for a long job: fewer than 30 in the first 20 s, fewer than 400 in the whole limit", () => {
    const count = (until: number) => {
      let t = 0;
      let n = 0;
      while (t < until) {
        t += pollDelayMs(t);
        n++;
      }
      return n;
    };
    expect(count(20_000)).toBeLessThan(30);
    expect(count(POLL_LIMIT_MS)).toBeLessThan(400);
  });
  it("errors slow it further: after 3 failures in a row the delay is at least 2 s, and it grows to at most 30 s", () => {
    expect(pollDelayMs(10_000, 3)).toBeGreaterThanOrEqual(2000);
    expect(pollDelayMs(10_000, 3)).toBeGreaterThanOrEqual(pollDelayMs(10_000, 0));
    expect(pollDelayMs(10_000, 20)).toBeLessThanOrEqual(30_000);
    expect(pollDelayMs(10_000, 20)).toBeGreaterThanOrEqual(pollDelayMs(10_000, 3));
  });
  it("there is a limit on how long a job is followed: at least 10 minutes, at most 2 hours", () => {
    expect(POLL_LIMIT_MS).toBeGreaterThanOrEqual(10 * 60_000);
    expect(POLL_LIMIT_MS).toBeLessThanOrEqual(2 * 3_600_000);
  });
});

describe("the frame's allow list (should-fix 4)", () => {
  it.each([
    [null, true],
    ["", false],
    ["microphone", true],
    ["microphone *", true],
    ["microphone 'self'", true],
    ["camera; microphone", true],
    ["camera 'none'; microphone", true],
    ["microphone 'none'", false],
    ["camera; microphone 'none'", false],
    ["microphone 'none'; camera", false],
    ["camera", false],
    ["microphone-extra", false],
  ] as const)("allow=%j grants the microphone: %s", (allow, expected) => {
    expect(allowGrantsMicrophone(allow)).toBe(expected);
  });
});
