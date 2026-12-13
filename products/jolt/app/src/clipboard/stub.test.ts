// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import type { Clip } from "../contract";
import { isStub, stubText } from "./stub";

// T6 acceptance (Lydia, written before the code): what a masked or blocked clip's stub row says (SPEC screen 3 and J7: "Blocked:
// looks like a key", never the content, never the rule id). Contract: test/T6-CONTRACT.md section 5 "src/clipboard/stub.ts".

type F = Clip["filter"];

describe("stubText", () => {
  it("says why, for each reason (A: the wording)", () => {
    expect(stubText({ status: "masked", reason: "secret-pattern", rule: "x" })).toBe("Blocked: looks like a key");
    expect(stubText({ status: "blocked", reason: "os-private" })).toBe("Blocked: private");
    expect(stubText({ status: "blocked", reason: "app-denylist" })).toBe("Blocked: private app");
    expect(stubText({ status: "blocked", reason: "size-limit" })).toBe("Blocked: too large");
  });
  it("starts with 'Blocked' for masked and blocked alike, and each reason has its own text", () => {
    const texts = (["os-private", "app-denylist", "secret-pattern", "size-limit"] as const).map((reason) => stubText({ status: "blocked", reason }));
    expect(new Set(texts).size).toBe(4);
    for (const t of texts) expect(t).toMatch(/^Blocked: \S/);
    expect(stubText({ status: "masked", reason: "secret-pattern" })).toBe(stubText({ status: "blocked", reason: "secret-pattern" }));
  });
  it("never shows the rule id", () => {
    const t = stubText({ status: "masked", reason: "secret-pattern", rule: "openai-key" }) ?? "";
    expect(t.toLowerCase()).not.toContain("openai");
    expect(t).not.toContain("openai-key");
  });
  it("is null for a clean clip", () => {
    expect(stubText({ status: "clean" })).toBeNull();
  });
  it("fails closed: a masked or blocked clip with no reason still reads as blocked, never empty", () => {
    expect(stubText({ status: "masked" })).toBe("Blocked");
    expect(stubText({ status: "blocked" })).toBe("Blocked");
  });
  it("fails closed on a status or reason it does not know", () => {
    expect(stubText({ status: "strange" } as unknown as F)).toBe("Blocked");
    expect(stubText({ status: "blocked", reason: "strange" } as unknown as F)).toBe("Blocked");
  });
});

describe("isStub", () => {
  const base = { id: "c1", deviceId: "dev-1", sourceApp: "other-app", capturedAt: "2026-12-13T10:00:00.000Z", type: "text", preview: "", size: 1, sha256: "0" } as const;
  it("is true for masked and blocked clips, false for clean ones", () => {
    expect(isStub({ ...base, filter: { status: "masked", reason: "secret-pattern" } } as Clip)).toBe(true);
    expect(isStub({ ...base, filter: { status: "blocked", reason: "os-private" } } as Clip)).toBe(true);
    expect(isStub({ ...base, filter: { status: "clean" } } as Clip)).toBe(false);
  });
  it("fails closed: an unknown status is a stub", () => {
    expect(isStub({ ...base, filter: { status: "strange" } } as unknown as Clip)).toBe(true);
  });
});
