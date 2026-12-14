// SPDX-License-Identifier: AGPL-3.0-only
// NT15 / NA14: the repo is public. Scan products/netting and packages/netting-* for anything that looks like a secret.
// Test fixtures build their fake secrets at runtime by string concatenation, so no source line matches.
import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url))); // products/netting
const REPO = resolve(ROOT, "../..");
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", ".git", ".vite"]);
const SKIP_FILES = new Set(["pnpm-lock.yaml", "package-lock.json", "yarn.lock"]);
const BINARY = /\.(png|jpe?g|gif|ico|icns|woff2?|ttf|db|sqlite|wasm|zip|gz|pdf)$/i;
/** Files (repo-relative, forward slashes) allowed to hold a hit. Keep empty: fixtures are concatenated at runtime. */
const FIXTURE_ALLOWLIST: string[] = [];

const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "private key header", re: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  { name: "AWS access key id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "Anthropic key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: "sk- style key", re: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{32,}/ },
  { name: "JWT", re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/ },
  { name: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}/ },
  { name: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
];

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || SKIP_FILES.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (st.isFile() && !BINARY.test(name) && st.size < 5_000_000) yield p;
  }
}
export function scan(dirs: string[], base: string): { file: string; line: number; rule: string }[] {
  const hits: { file: string; line: number; rule: string }[] = [];
  for (const d of dirs) for (const f of walk(d)) {
    const rel = relative(base, f).split("\\").join("/");
    if (FIXTURE_ALLOWLIST.includes(rel)) continue;
    readFileSync(f, "utf8").split("\n").forEach((text, i) => {
      for (const { name, re } of PATTERNS) if (re.test(text)) hits.push({ file: rel, line: i + 1, rule: name });
    });
  }
  return hits;
}
const roots = () => [ROOT, ...readdirSync(join(REPO, "packages")).filter((n) => n.startsWith("netting-")).map((n) => join(REPO, "packages", n))];

describe("NT15 secrets scan (NA14)", () => {
  it("scans something: products/netting and at least netting-api and netting-client exist", () => {
    const r = roots().map((p) => relative(REPO, p));
    expect(r).toContain("products/netting");
    expect(r).toEqual(expect.arrayContaining(["packages/netting-api", "packages/netting-client"]));
  });
  it("no private key, AWS key, sk-ant-/sk- token, JWT or similar in products/netting or packages/netting-*", () => {
    const hits = scan(roots(), REPO);
    expect(hits, "secret-like strings (file:line rule): " + hits.map((h) => `${h.file}:${h.line} ${h.rule}`).join("; ")).toEqual([]);
  });
  it("no .env file or key/cert file is committed under the scanned roots", () => {
    const bad: string[] = [];
    for (const d of roots()) for (const f of walk(d)) if (/(^|\/)\.env(\..*)?$|\.(pem|key|p12|pfx)$/i.test(f) && !/\.env\.example$/.test(f)) bad.push(relative(REPO, f));
    expect(bad).toEqual([]);
  });
  it("the scanner finds each kind of fake secret, built at runtime (so this file stays clean)", () => {
    const dir = mkdtempSync(join(tmpdir(), "nt15-scan-"));
    const fakes: Record<string, string> = {
      "key.txt": "-----BEGIN " + "RSA PRIVATE KEY-----",
      "aws.txt": "id=" + "AKIA" + "ABCDEFGHIJKLMNOP",
      "ant.txt": "k=" + "sk-ant-" + "api03-" + "A".repeat(30),
      "oai.txt": "k=" + "sk-" + "B".repeat(40),
      "jwt.txt": "t=" + "eyJ" + "hbGciOiJIUzI1" + "." + "eyJ" + "zdWIiOiJ4eHh4" + "." + "c2lnbmF0dXJlMTIzNDU",
    };
    for (const [n, c] of Object.entries(fakes)) writeFileSync(join(dir, n), c + "\n");
    mkdirSync(join(dir, "node_modules")); writeFileSync(join(dir, "node_modules", "skip.txt"), fakes["key.txt"]);
    writeFileSync(join(dir, "pnpm-lock.yaml"), fakes["ant.txt"]);
    mkdirSync(join(dir, "dist")); writeFileSync(join(dir, "dist", "skip.js"), fakes["jwt.txt"]);
    const hits = scan([dir], dir);
    expect([...new Set(hits.map((h) => h.file))].sort()).toEqual(["ant.txt", "aws.txt", "jwt.txt", "key.txt", "oai.txt"]);
  });
  it("the fixture allowlist is explicit and empty (A): adding a path needs Grant's approval", () => {
    expect(FIXTURE_ALLOWLIST).toEqual([]);
  });
  it("ordinary text is not flagged: short sk- words, example placeholders, ids", () => {
    const dir = mkdtempSync(join(tmpdir(), "nt15-scan-"));
    writeFileSync(join(dir, "ok.txt"), "task-list sk-short [pc-1] nt_placeholder AKIA-example uuid 0b9c1f1e-1111-4222-8333-444455556666\n");
    expect(scan([dir], dir)).toEqual([]);
  });
  it.todo("NT15 follow-up (NT05/NT10): scan captured events (SSE) and settings files from a full integration run for the same patterns");
  it.todo("NT14: scan the built .deb and installer payloads for the same patterns");
});
