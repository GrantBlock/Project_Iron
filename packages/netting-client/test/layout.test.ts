// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const pkgs = resolve(import.meta.dirname, "../.."); // <repo>/packages
const repo = resolve(pkgs, "..");
const walk = (d: string): string[] =>
  existsSync(d) ? readdirSync(d).flatMap((n) => (n === "node_modules" || n === "dist" ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)])) : [];

describe("NT02 layout: packages join the products/netting workspace", () => {
  for (const [dir, name] of [["netting-api", "@netting/api"], ["netting-client", "@netting/client"]] as const) {
    it(`${dir}: package.json (name ${name}, Apache-2.0, ESM, zod) and a src/index.ts`, () => {
      const pkg = JSON.parse(readFileSync(join(pkgs, dir, "package.json"), "utf8"));
      expect(pkg.name).toBe(name);
      expect(pkg.license).toBe("Apache-2.0");
      expect(pkg.type).toBe("module");
      expect({ ...pkg.dependencies, ...pkg.peerDependencies }).toHaveProperty("zod");
      expect(existsSync(join(pkgs, dir, "src/index.ts"))).toBe(true);
    });
    it(`${dir}: every .ts file starts with the Apache-2.0 SPDX line`, () => {
      const files = walk(join(pkgs, dir)).filter((f) => /\.tsx?$/.test(f));
      expect(files.length).toBeGreaterThan(3);
      for (const f of files) expect(readFileSync(f, "utf8").split("\n")[0], f).toBe("// SPDX-License-Identifier: Apache-2.0");
    });
  }

  it("products/netting/pnpm-workspace.yaml lists both packages by relative path", () => {
    const y = readFileSync(join(repo, "products/netting/pnpm-workspace.yaml"), "utf8");
    expect(y).toMatch(/^\s*-\s*["']?\.\.\/\.\.\/packages\/netting-api["']?\s*$/m);
    expect(y).toMatch(/^\s*-\s*["']?\.\.\/\.\.\/packages\/netting-client["']?\s*$/m);
    expect(y).toMatch(/^\s*-\s*["']?core["']?\s*$/m);
  });

  it("products/netting's vitest config picks up both packages' tests", () => {
    const c = readFileSync(join(repo, "products/netting/vitest.config.ts"), "utf8");
    expect(c).toContain("packages/netting-api");
    expect(c).toContain("packages/netting-client");
  });

  it("netting-client is DOM-free: no window, document, localStorage, indexedDB, EventSource or XMLHttpRequest in src", () => {
    for (const f of walk(join(pkgs, "netting-client/src")).filter((x) => x.endsWith(".ts"))) {
      const code = readFileSync(f, "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const w of ["window", "document", "localStorage", "sessionStorage", "indexedDB", "EventSource", "XMLHttpRequest", "navigator"]) {
        expect(code, `${f}: ${w}`).not.toMatch(new RegExp(`\\b${w}\\b`));
      }
      expect(code, `${f}: fetch must be injected, not global`).not.toMatch(/(^|[^.\w])fetch\(/m);
    }
  });

  it("no real host, key or token in the packages (placeholders only)", () => {
    for (const d of ["netting-api", "netting-client"]) {
      for (const f of walk(join(pkgs, d)).filter((x) => /\.(ts|yaml|json)$/.test(x) && !x.endsWith("package.json"))) {
        const t = readFileSync(f, "utf8");
        expect(t, f).not.toMatch(/\b(sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{10,}|eyJ[A-Za-z0-9_-]{20,})/);
        const ips = (t.match(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g) ?? []).filter((ip) => ip !== "127.0.0.1" && ip !== "0.0.0.0");
        expect(ips, f).toEqual([]);
      }
    }
  });
});
