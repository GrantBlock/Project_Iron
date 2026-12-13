// SPDX-License-Identifier: Apache-2.0
// The package runs in the browser and in Node: src/ may import nothing but its own files.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function tsFiles(dir: string, out: string[] = []): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "node_modules") tsFiles(full, out);
    } else if (/\.(ts|tsx|mts|cts)$/.test(name)) out.push(full);
  }
  return out;
}

const rel = (f: string) => relative(root, f).split(sep).join("/");
const srcFiles = tsFiles(join(root, "src"));
const testFiles = tsFiles(join(root, "test"));

function specifiers(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\bfrom\s*["']([^"']+)["']/g, // import ... from "x" / export ... from "x"
    /\bimport\s*["']([^"']+)["']/g, // import "x"
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g, // import("x")
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g, // require("x")
  ];
  for (const re of patterns) for (const m of source.matchAll(re)) found.push(m[1]);
  return found;
}

describe("src/ is pure TypeScript", () => {
  it("exists and has an index.ts", () => {
    expect(srcFiles.map(rel)).toContain("src/index.ts");
  });

  it("imports nothing from node: or a Node built-in", () => {
    const builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
    for (const f of srcFiles) {
      for (const spec of specifiers(readFileSync(f, "utf8"))) {
        expect(spec.startsWith("node:"), `${rel(f)} imports ${spec}`).toBe(false);
        expect(builtins.has(spec) || builtins.has(spec.split("/")[0]), `${rel(f)} imports ${spec}`).toBe(false);
      }
    }
  });

  it("imports only its own relative files (no runtime dependencies), and nothing from ../app", () => {
    for (const f of srcFiles) {
      for (const spec of specifiers(readFileSync(f, "utf8"))) {
        expect(spec.startsWith("."), `${rel(f)} imports ${spec}`).toBe(true);
        expect(/(^|\/)app(\/|$)/.test(spec), `${rel(f)} imports ${spec}`).toBe(false);
      }
    }
  });

  it("uses no Node-only globals (process, Buffer, require, __dirname)", () => {
    for (const f of srcFiles) {
      const code = readFileSync(f, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      expect(code, rel(f)).not.toMatch(/\b(?:process\.|Buffer\b|require\s*\(|__dirname|__filename)/);
    }
  });
});

describe("licence headers", () => {
  const HEADER = "// SPDX-License-Identifier: Apache-2.0";
  const all = [...srcFiles, ...testFiles, join(root, "vitest.config.ts")];

  it("covers src and test files", () => {
    expect(srcFiles.length).toBeGreaterThan(0);
    expect(testFiles.length).toBeGreaterThanOrEqual(7);
  });

  for (const f of all) {
    it(`${rel(f)} starts with the Apache-2.0 SPDX line`, () => {
      const first = readFileSync(f, "utf8").replace(/^﻿/, "").split(/\r?\n/, 1)[0];
      expect(first).toBe(HEADER);
    });
  }
});
