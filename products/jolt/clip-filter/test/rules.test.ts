// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { filterClip, RULES } from "../src/index";
import { buildNegatives, POSITIVES } from "./cases";
import { luhnValid } from "./generate";

const EXPECTED_RULE_IDS = [
  "openssh-private-key",
  "pgp-private-key",
  "private-key-pem",
  "aws-access-key",
  "github-token",
  "anthropic-key",
  "openai-key",
  "slack-token",
  "stripe-live-key",
  "google-api-key",
  "tailscale-key",
  "headscale-preauth-key",
  "jwt",
  "credential-pair",
  "connection-string-password",
  "payment-card",
  "us-ssn",
  "high-entropy-token",
];

const clip = (text: string, type: "text" | "markdown" = "text") => filterClip({ type, text, sourceApp: "other-app" });

describe("RULES", () => {
  it("lists the documented rule ids, most specific first (the first matching rule wins)", () => {
    expect(RULES.map((r) => r.id)).toEqual(EXPECTED_RULE_IDS);
  });

  it("gives every rule a non-empty description and no duplicate id", () => {
    for (const r of RULES) {
      expect(typeof r.description).toBe("string");
      expect(r.description.trim().length).toBeGreaterThan(3);
    }
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
  });

  it("has at least two positive cases for every rule", () => {
    for (const id of EXPECTED_RULE_IDS) {
      expect(POSITIVES.filter((p) => p.rule === id).length, id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("positive cases are flagged with exactly their rule id", () => {
  for (const p of POSITIVES) {
    it(`${p.rule}: ${p.name}`, () => {
      expect(clip(p.text, p.type ?? "text")).toEqual({ status: "masked", reason: "secret-pattern", rule: p.rule });
    });
  }
});

describe("near-miss negatives stay clean", () => {
  const negatives = buildNegatives();

  it("has a meaningful number of near misses", () => {
    expect(negatives.length).toBeGreaterThanOrEqual(60);
  });

  it("the number-shaped near misses really fail Luhn (test sanity)", () => {
    for (const neg of negatives) {
      for (const run of neg.text.match(/\d(?:[ -]?\d){12,18}/g) ?? []) {
        expect(luhnValid(run), `${neg.name}: ${run}`).toBe(false);
      }
    }
  });

  for (const neg of negatives) {
    it(neg.name, () => {
      expect(clip(neg.text)).toEqual({ status: "clean" });
    });
  }
});

describe("rule precedence inside one clip", () => {
  const byId = (id: string) => POSITIVES.find((p) => p.rule === id)!.text;

  it("a key block beats a token inside it", () => {
    expect(clip(`${byId("github-token")}\n${byId("openssh-private-key")}`).rule).toBe("openssh-private-key");
  });

  it("known token shapes beat credential-pair and high-entropy", () => {
    expect(clip(`token=${byId("anthropic-key")}`).rule).toBe("anthropic-key");
  });

  it("an sk-ant- key is anthropic-key, not openai-key", () => {
    expect(clip(byId("anthropic-key")).rule).toBe("anthropic-key");
  });
});

describe("what is scanned", () => {
  const secretText = POSITIVES.find((p) => p.rule === "github-token")!.text;

  it("scans markdown like text", () => {
    expect(clip(secretText, "markdown")).toEqual({ status: "masked", reason: "secret-pattern", rule: "github-token" });
  });

  it("finds a secret in the middle of a long multi-line clip", () => {
    const filler = "Meeting notes: nothing to see here.\n".repeat(2000);
    expect(clip(`${filler}token: ${secretText}\n${filler}`).rule).toBe("github-token");
  });

  it("finds a secret next to non-ASCII text", () => {
    expect(clip(`Schlüssel für Größe → ${secretText} ✓ 日本語`).rule).toBe("github-token");
  });

  it("image, file and snip clips are never pattern-scanned (A: their text, if any, is a name or path)", () => {
    for (const type of ["image", "file", "snip"] as const) {
      expect(filterClip({ type, text: secretText, sourceApp: "other-app", size: 10 })).toEqual({ status: "clean" });
    }
  });

  it("text clip with no text, or an empty text, is clean", () => {
    expect(filterClip({ type: "text", sourceApp: "other-app" })).toEqual({ status: "clean" });
    expect(clip("")).toEqual({ status: "clean" });
  });

  it("is deterministic and does not mutate its input", () => {
    const input = Object.freeze({ type: "text" as const, text: secretText, sourceApp: "other-app", osFlags: Object.freeze({}) });
    const a = filterClip(input);
    const b = filterClip(input);
    expect(a).toEqual(b);
    expect(input.text).toBe(secretText);
  });
});

describe("robustness (no catastrophic backtracking)", () => {
  const cases: [string, string][] = [
    ["a long run of letters", "a".repeat(30_000)],
    ["a long run of hyphens", "-".repeat(30_000)],
    ["a long run of digits", "1".repeat(30_000)],
    ["digits and spaces", "1 ".repeat(15_000)],
    ["digits and dashes", "12-".repeat(10_000)],
    ["repeated eyJ parts", "eyJ" + "a.".repeat(15_000)],
    ["repeated scheme separators", "a://:".repeat(6_000)],
    ["repeated key words", "password=".repeat(3_300)],
    ["repeated token words", "token: ".repeat(4_300)],
    ["a long key header", "-".repeat(5) + "BEGIN " + "A ".repeat(15_000)],
    ["a long mixed-case run with no break", "aB3".repeat(10_000)],
    ["a long hex run", "ab12".repeat(7_500)],
  ];
  for (const [name, text] of cases) {
    it(`${name} finishes quickly`, () => {
      const start = Date.now();
      const result = filterClip({ type: "text", text, sourceApp: "other-app" }, { maxBytes: 10_000_000 });
      expect(["clean", "masked"]).toContain(result.status);
      expect(Date.now() - start).toBeLessThan(2000);
    });
  }
});
