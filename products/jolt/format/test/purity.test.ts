// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// T9b (Lydia): the package stays shared and portable (Collide, Frag, the Agent, Netting core, browsers). Reads src/ as text.
// Contract: test/CONTRACT.md "Purity". (This test itself uses node:fs: only src/ is held to the rule.)

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const src = join(root, "src");
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const sources = (): string[] => walk(src).filter((f) => /\.(ts|tsx|js|mjs)$/.test(f));
const importsOf = (code: string): string[] =>
  [...code.matchAll(/(?:^|[\s;])(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|(?:^|[^\w.])import\s*\(\s*["']([^"']+)["']\s*\)|\brequire\s*\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/gm)].map((m) => (m[1] ?? m[2] ?? m[3] ?? m[4])!);

describe("@netting/jolt-format is pure", () => {
  it("has a src/ with the files the contract names", () => {
    expect(sources().length).toBeGreaterThan(0);
    expect(statSync(join(src, "index.ts")).isFile()).toBe(true);
  });

  it("every source file starts with the Apache-2.0 SPDX line", () => {
    for (const f of sources()) expect(readFileSync(f, "utf8").split("\n")[0], f).toBe("// SPDX-License-Identifier: Apache-2.0");
  });

  it("no source file imports a node: module, a Node built-in, or electron", () => {
    const builtins = new Set(["fs", "path", "os", "zlib", "crypto", "stream", "buffer", "util", "child_process", "url", "electron"]);
    for (const f of sources()) {
      for (const spec of importsOf(readFileSync(f, "utf8"))) {
        expect(spec.startsWith("node:"), `${f}: ${spec}`).toBe(false);
        expect(builtins.has(spec), `${f}: ${spec}`).toBe(false);
      }
    }
  });

  it("no source file reaches the app or another product: only zod, fflate and relative files inside src/", () => {
    for (const f of sources()) {
      for (const spec of importsOf(readFileSync(f, "utf8"))) {
        if (spec.startsWith(".")) {
          expect(spec, f).not.toMatch(/\.\.\/app|\/app\/|\.\.\/\.\.\/|products\//);
          // a relative import stays inside src/
          const target = join(f, "..", spec);
          expect(target.startsWith(src), `${f}: ${spec}`).toBe(true);
        } else {
          expect(["zod", "fflate"], `${f}: ${spec}`).toContain(spec);
        }
      }
    }
  });

  it("does not use Buffer, process or __dirname (browser and Electron renderer safe)", () => {
    for (const f of sources()) {
      const code = readFileSync(f, "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(code, f).not.toMatch(/\bBuffer\b|\bprocess\.|__dirname|__filename/);
    }
  });

  it("package.json: @netting/jolt-format, private, Apache-2.0, dependencies exactly zod and fflate", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    expect(pkg.name).toBe("@netting/jolt-format");
    expect(pkg.private).toBe(true);
    expect(pkg.license).toBe("Apache-2.0");
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["fflate", "zod"]);
    expect(pkg.dependencies.zod).toBe("^4.6.7");
    expect(pkg.dependencies.fflate).toBe("^0.8.2");
  });

  it("the package files of the folder carry the SPDX line too (tests, config)", () => {
    for (const f of [...walk(join(root, "test")).filter((p) => p.endsWith(".ts")), join(root, "vitest.config.ts")]) {
      expect(readFileSync(f, "utf8").split("\n")[0], f).toBe("// SPDX-License-Identifier: Apache-2.0");
    }
  });
});
