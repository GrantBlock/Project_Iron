// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appDir, fixtureBytes, fixturePaths, vaultDir } from "../../test/t2-helpers";

describe("fixture vault", () => {
  const paths = fixturePaths();
  it("50 notes", () => expect(paths).toHaveLength(50));
  it("has an .obsidian folder of valid JSON", () => {
    const d = join(vaultDir, ".obsidian");
    expect(existsSync(d)).toBe(true);
    const js = readdirSync(d).filter((f) => f.endsWith(".json"));
    expect(js.length).toBeGreaterThanOrEqual(3);
    for (const f of js) expect(() => JSON.parse(readFileSync(join(d, f), "utf8"))).not.toThrow();
  });
  it("nested folders (at least 3 levels deep somewhere) and at least 5 folders", () => {
    expect(Math.max(...paths.map((p) => p.split("/").length))).toBeGreaterThanOrEqual(3);
    expect(new Set(paths.map((p) => p.split("/")[0])).size).toBeGreaterThanOrEqual(4);
  });
  const odd = (p: string) => fixtureBytes(p);
  const str = (p: string) => Buffer.from(odd(p)).toString("utf8");
  it("odd cases exist as bytes", () => {
    expect(odd("Odd/empty.md")).toHaveLength(0);
    expect(odd("Odd/bom.md").slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    expect(str("Odd/crlf.md")).toMatch(/\r\n/);
    expect(str("Odd/crlf.md").replace(/\r\n/g, "")).not.toMatch(/\n/);
    expect(str("Odd/crlf-bom-no-fm.md").startsWith("\uFEFF")).toBe(true);
    expect(str("Odd/comments.md")).toMatch(/^# leading comment$/m);
    expect(str("Odd/flow-list.md")).toMatch(/^tags: \[/m);
    expect(str("Odd/block-list.md")).toMatch(/^tags:\n\s+- /m);
    expect(str("Odd/unknown-keys.md")).toMatch(/^custom:/m);
    expect(str("Odd/no-front-matter.md").startsWith("---")).toBe(false);
    expect(str("Odd/code-fake-tags.md")).toMatch(/```[\s\S]*#fake[\s\S]*```/);
    expect(str("Odd/urls-with-hash.md")).toMatch(/https:\/\/example\.com\/docs#install/);
    expect(str("Odd/no-trailing-newline.md").endsWith("\n")).toBe(false);
  });
  it("Odd/ notes, embeds, callouts, nested tags and tasks all occur somewhere", () => {
    const all = paths.map((p) => str(p)).join("\n");
    for (const re of [/!\[\[/, /> \[!\w+\]/, /#[a-z]+\/[a-z0-9-]+/, /- \[x\]/, /- \[ \]/, /\[\[[^\]|]+\|[^\]]+\]\]/, /aliases:/, /==\w+==/]) expect(all).toMatch(re);
  });
  it("invented data only: no e-mail addresses other than example domains, no IPs, no phone numbers (pattern check)", () => {
    for (const p of paths) {
      const s = str(p);
      for (const m of s.matchAll(/[\w.+-]+@([\w-]+\.)+\w+/g)) expect(m[0]).toMatch(/@example\.(com|org|net)$/);
      expect(s).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
      expect(s).not.toMatch(/\(\d{3}\)\s?\d{3}-\d{4}|\b\d{3}-\d{3}-\d{4}\b/);
      for (const m of s.matchAll(/https?:\/\/([^/\s)>]+)/g)) expect(m[1]).toMatch(/(^|\.)example\.(com|org|net)$/);
    }
  });
  it("every fixture file is under 20 KB", () => {
    for (const p of paths) expect(statSync(join(vaultDir, p)).size).toBeLessThan(20_000);
  });
});

describe("pure module: src/model/ imports no fs, electron or network", () => {
  const dir = join(appDir, "src", "model");
  const sources = () => readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  const FORBIDDEN = /^(node:.*|fs|fs\/promises|path|os|child_process|net|http|https|http2|dgram|dns|tls|worker_threads|electron|electron\/.*|undici|node-fetch|axios|ws|got|cross-fetch)$/;
  it("has an index.ts", () => expect(sources()).toContain("index.ts"));
  it("only whitelisted dependencies: yaml, ulid, zod and relative imports", () => {
    for (const f of sources()) {
      const code = readFileSync(join(dir, f), "utf8");
      const specs = [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)].map((m) => m[1]);
      for (const s of specs) {
        expect(FORBIDDEN.test(s), `${f} imports ${s}`).toBe(false);
        expect(/^(\.\.?\/|yaml$|ulid$|zod$)/.test(s), `${f} imports ${s}`).toBe(true);
      }
    }
  });
  it("no network or fs globals", () => {
    for (const f of sources()) {
      const code = readFileSync(join(dir, f), "utf8");
      expect(code, f).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|XMLHttpRequest|require|process\.|window\.|localStorage|indexedDB)\b\s*[(.]/);
    }
  });
  it("every source starts with the SPDX line", () => {
    for (const f of sources()) expect(readFileSync(join(dir, f), "utf8").split("\n")[0], f).toBe("// SPDX-License-Identifier: AGPL-3.0-only");
  });
});
