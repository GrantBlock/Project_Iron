import { afterEach, describe, expect, it, vi } from "vitest";
import { canPaste, checkClip, CLIP_MAX_CHARS } from "./sendClip";

describe("checkClip (H9)", () => {
  it("refuses empty and whitespace-only text", () => {
    expect(checkClip("")).toEqual({ ok: false, why: "empty" });
    expect(checkClip("  \n\t ")).toEqual({ ok: false, why: "empty" });
  });
  it("accepts exactly 64 KB and refuses one character more", () => {
    expect(CLIP_MAX_CHARS).toBe(65536);
    expect(checkClip("a".repeat(65536)).ok).toBe(true);
    expect(checkClip("a".repeat(65537))).toEqual({ ok: false, why: "too-long" });
  });
  it("keeps the text as typed", () => {
    expect(checkClip("  x \n")).toEqual({ ok: true, text: "  x \n" });
  });
});

describe("canPaste (H9)", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is true only when navigator.clipboard.readText exists", () => {
    vi.stubGlobal("navigator", { clipboard: { readText: async () => "x" } });
    expect(canPaste()).toBe(true);
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => undefined } });
    expect(canPaste()).toBe(false);
    vi.stubGlobal("navigator", {});
    expect(canPaste()).toBe(false);
  });
});
