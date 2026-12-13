// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { relativeTime } from "./time";

// T6 acceptance (Lydia, written before the code): the time on a clip row, in the prototype's words ("2 min", "1 h",
// "Yesterday", and "now" for the newest). Contract: test/T6-CONTRACT.md section 5 "src/clipboard/time.ts". (A) wording and steps.

const NOW = Date.parse("2026-12-13T12:00:00.000Z");
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;

describe("relativeTime(iso, now)", () => {
  it("is 'now' under a minute", () => {
    expect(relativeTime(ago(0), NOW)).toBe("now");
    expect(relativeTime(ago(59 * S), NOW)).toBe("now");
  });
  it("counts minutes up to 59 min", () => {
    expect(relativeTime(ago(60 * S), NOW)).toBe("1 min");
    expect(relativeTime(ago(14 * M), NOW)).toBe("14 min");
    expect(relativeTime(ago(59 * M + 59 * S), NOW)).toBe("59 min");
  });
  it("counts hours up to 23 h", () => {
    expect(relativeTime(ago(60 * M), NOW)).toBe("1 h");
    expect(relativeTime(ago(2 * H + 30 * M), NOW)).toBe("2 h");
    expect(relativeTime(ago(23 * H + 59 * M), NOW)).toBe("23 h");
  });
  it("says Yesterday from 24 h to under 48 h, then counts days", () => {
    expect(relativeTime(ago(24 * H), NOW)).toBe("Yesterday");
    expect(relativeTime(ago(47 * H), NOW)).toBe("Yesterday");
    expect(relativeTime(ago(48 * H), NOW)).toBe("2 d");
    expect(relativeTime(ago(10 * D), NOW)).toBe("10 d");
  });
  it("treats a time in the future (clock skew) as now", () => {
    expect(relativeTime(new Date(NOW + 5 * M).toISOString(), NOW)).toBe("now");
  });
  it("reads an offset date as the instant it is", () => {
    expect(relativeTime("2026-12-13T16:55:00+05:00", NOW)).toBe("5 min"); // 16:55+05:00 is 11:55Z, five minutes before 12:00Z
  });
  it("accepts a Date or a number for now, and is empty for text that is not a date", () => {
    expect(relativeTime(ago(2 * M), new Date(NOW))).toBe("2 min");
    expect(relativeTime("not a date", NOW)).toBe("");
    expect(relativeTime("", NOW)).toBe("");
  });
});
