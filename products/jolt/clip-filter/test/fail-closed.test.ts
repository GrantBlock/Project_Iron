// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { filterClip } from "../src/index";

const FAILED = { status: "masked", reason: "secret-pattern", rule: "filter-error" };
const call = (input: unknown, settings?: unknown) => filterClip(input as never, settings as never);
const boom = (): never => {
  throw new Error("boom");
};

describe("fail closed: an internal error never throws and never returns clean", () => {
  it("a throwing text getter", () => {
    const input = { type: "text", sourceApp: "other-app", get text(): string { return boom(); } };
    expect(() => call(input)).not.toThrow();
    expect(call(input)).toEqual(FAILED);
  });

  it("a throwing settings.denylist getter", () => {
    const settings = { get denylist(): string[] { return boom(); } };
    const input = { type: "text", text: "hello", sourceApp: "other-app", processName: "x.exe" };
    expect(() => call(input, settings)).not.toThrow();
    expect(call(input, settings)).toEqual(FAILED);
  });

  it("a throwing settings.maxBytes getter", () => {
    const settings = { get maxBytes(): number { return boom(); } };
    const input = { type: "text", text: "hello", sourceApp: "other-app" };
    expect(() => call(input, settings)).not.toThrow();
    expect(call(input, settings)).toEqual(FAILED);
  });
});

describe("malformed input is filtered, not passed", () => {
  for (const [name, value] of [["null", null], ["undefined", undefined], ["a number", 42], ["an object without type", { text: "hi", sourceApp: "other-app" }]] as const) {
    it(name, () => {
      expect(() => call(value)).not.toThrow();
      expect(call(value)).toEqual(FAILED);
    });
  }

  it("an unknown type with string text is scanned like text", () => {
    expect(call({ type: "html", text: "password=hunter2xyz", sourceApp: "other-app" })).toEqual({
      status: "masked",
      reason: "secret-pattern",
      rule: "credential-pair",
    });
  });

  it("an unknown type with harmless text is clean", () => {
    expect(call({ type: "html", text: "just words", sourceApp: "other-app" })).toEqual({ status: "clean" });
  });
});

describe("extraPatterns are bounded (A)", () => {
  const input = (text: string) => ({ type: "text", text, sourceApp: "other-app" });

  it("a catastrophic pattern on a 41-character input returns within 2 s", () => {
    const settings = { extraPatterns: [{ id: "evil", pattern: "(a+)+$" }] };
    const start = Date.now();
    const result = call(input("a".repeat(40) + "!"), settings) as { status: string };
    expect(Date.now() - start).toBeLessThan(2000);
    expect(["clean", "masked"]).toContain(result.status);
  });

  it("a valid pattern within the bound still masks", () => {
    const settings = { extraPatterns: [{ id: "codename", pattern: "ZEPHYR-\\d{4}" }] };
    expect(call(input("launch ZEPHYR-1234 soon"), settings)).toEqual({ status: "masked", reason: "secret-pattern", rule: "codename" });
  });

  it("patterns over 256 characters are skipped", () => {
    const settings = { extraPatterns: [{ id: "long", pattern: "ZEPHYR" + "x?".repeat(130) }] };
    expect(call(input("ZEPHYR"), settings)).toEqual({ status: "clean" });
  });

  it("extra patterns look only at the first 4096 characters", () => {
    const settings = { extraPatterns: [{ id: "codename", pattern: "ZEPHYR-\\d{4}" }] };
    expect(call(input("a ".repeat(2100) + "ZEPHYR-1234"), settings)).toEqual({ status: "clean" });
    expect(call(input("ZEPHYR-1234" + " a".repeat(3000)), settings).rule).toBe("codename");
  });
});
