// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { filterClip, RULES } from "../src/index";
import { expand } from "./generate";

const here = dirname(fileURLToPath(import.meta.url));
const dir = (kind: "positive" | "negative") => join(here, "fixtures", kind);
const files = (kind: "positive" | "negative") =>
  readdirSync(dir(kind))
    .filter((f) => f.endsWith(".txt"))
    .sort();
const read = (kind: "positive" | "negative", f: string) => readFileSync(join(dir(kind), f), "utf8").replace(/\r\n/g, "\n");

const clip = (text: string) => filterClip({ type: "text", text, sourceApp: "other-app" });

describe("positive fixtures (templates expanded with generated values)", () => {
  const positives = files("positive");

  it("has at least 25 positive fixture files", () => {
    expect(positives.length).toBeGreaterThanOrEqual(25);
  });

  it("covers every rule at least once", () => {
    const seen = new Set(positives.map((f) => /^# rule: (\S+)/.exec(read("positive", f))?.[1]));
    for (const r of RULES) expect(seen.has(r.id), r.id).toBe(true);
  });

  for (const f of positives) {
    it(f, () => {
      const raw = read("positive", f);
      const [first, ...rest] = raw.split("\n");
      const m = /^# rule: ([a-z0-9-]+)\s*$/.exec(first);
      expect(m, "first line must be '# rule: <id>'").not.toBeNull();
      const id = m![1];
      expect(RULES.map((r) => r.id)).toContain(id);
      const { text } = expand(rest.join("\n"));
      expect(text).not.toMatch(/\{\{/); // every placeholder was expanded
      expect(clip(text)).toEqual({ status: "masked", reason: "secret-pattern", rule: id });
    });
  }
});

describe("negative fixtures (plain prose, code, config without secrets)", () => {
  const negatives = files("negative");

  it("has at least 25 negative fixture files", () => {
    expect(negatives.length).toBeGreaterThanOrEqual(25);
  });

  for (const f of negatives) {
    it(f, () => {
      const text = read("negative", f);
      expect(text).not.toMatch(/\{\{[A-Z0-9_]+\}\}/); // negatives are plain text, no generated values
      expect(clip(text)).toEqual({ status: "clean" });
    });
  }
});
