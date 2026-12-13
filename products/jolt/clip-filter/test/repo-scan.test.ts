// SPDX-License-Identifier: Apache-2.0
// Scans every file of this package for real-key shapes. The repository is public: key-shaped values must be generated
// at test time (see generate.ts) and never appear literally in a committed file, this test file included.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { gen } from "./generate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", ".vitest", ".vite"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(full, out);
    } else out.push(full);
  }
  return out;
}

// Each source is written so that it does not match itself.
const SHAPES: Record<string, RegExp> = {
  "AWS access key id": /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  "GitHub token": /gh[pousr]_[A-Za-z0-9]{36}/,
  "GitHub fine-grained token": /github_pat_[A-Za-z0-9_]{22,}/,
  "Anthropic key": /sk-ant-[A-Za-z0-9_-]{16,}/,
  "OpenAI key": /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/,
  "private key block": /-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----/,
  "Slack token": /xox[abpr]-[A-Za-z0-9-]{10,}/,
  "Stripe live key": /\b[sr]k_live_[A-Za-z0-9]{16,}/,
  "Google API key": /AIza[0-9A-Za-z_-]{35}/,
  "Tailscale key": /tskey-[a-z]+-[A-Za-z0-9]{8,}/,
};

describe("no real-key shapes in committed files", () => {
  const files = walk(root);

  it("scans the whole package (sources, tests, fixtures, docs)", () => {
    const rel = files.map((f) => relative(root, f).split(sep).join("/"));
    expect(rel).toContain("package.json");
    expect(rel.some((f) => f.startsWith("test/fixtures/positive/"))).toBe(true);
    expect(rel.some((f) => f.startsWith("test/fixtures/negative/"))).toBe(true);
    expect(rel).toContain("test/repo-scan.test.ts");
  });

  for (const [name, re] of Object.entries(SHAPES)) {
    it(`no literal ${name}`, () => {
      const hits: string[] = [];
      for (const f of files) {
        const text = readFileSync(f, "utf8");
        if (re.test(text)) hits.push(relative(root, f));
      }
      expect(hits).toEqual([]);
    });
  }
});

describe("the scan itself works (test sanity)", () => {
  const samples: [string, string, RegExp][] = [
    ["AWS access key id", gen("AWS_ACCESS_KEY", 3).text, SHAPES["AWS access key id"]],
    ["GitHub token", gen("GITHUB_TOKEN", 3).text, SHAPES["GitHub token"]],
    ["GitHub fine-grained token", gen("GITHUB_PAT", 3).text, SHAPES["GitHub fine-grained token"]],
    ["Anthropic key", gen("ANTHROPIC_KEY", 3).text, SHAPES["Anthropic key"]],
    ["OpenAI key", gen("OPENAI_KEY", 3).text, SHAPES["OpenAI key"]],
    ["private key block", gen("PEM_RSA_KEY", 3).text, SHAPES["private key block"]],
    ["private key block", gen("OPENSSH_KEY", 3).text, SHAPES["private key block"]],
    ["private key block", gen("PGP_KEY", 3).text, SHAPES["private key block"]],
    ["Slack token", gen("SLACK_TOKEN", 3).text, SHAPES["Slack token"]],
    ["Stripe live key", gen("STRIPE_KEY", 3).text, SHAPES["Stripe live key"]],
    ["Google API key", gen("GOOGLE_KEY", 3).text, SHAPES["Google API key"]],
    ["Tailscale key", gen("TAILSCALE_KEY", 3).text, SHAPES["Tailscale key"]],
  ];
  for (const [name, sample, re] of samples) {
    it(`flags a generated ${name}`, () => {
      expect(re.test(sample)).toBe(true);
    });
  }
});
