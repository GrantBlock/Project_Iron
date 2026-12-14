// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// B01 acceptance (Lydia, written before the app): package, icons, strings, SPDX (`pnpm test`).

const appDir = fileURLToPath(new URL("..", import.meta.url));
const at = (...p: string[]) => join(appDir, ...p);
const designDir = fileURLToPath(new URL("../../../../design/app-icons/Burst/white-on-mauve/", import.meta.url));

function files(dir: string, exts: RegExp): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    if (n === "node_modules") return [];
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p, exts);
    return exts.test(n) ? [p] : [];
  });
}
const isTest = (p: string) => /\.(test|spec)\.tsx?$/.test(p) || /[\\/]test[\\/]/.test(p);

describe("B01 package.json", () => {
  const pkg = JSON.parse(readFileSync(at("package.json"), "utf8")) as { productName?: string; build?: { appId?: string } };
  it("has productName Burst and appId com.blockconcepts.burst", () => {
    expect(pkg.productName).toBe("Burst");
    expect(pkg.build?.appId).toBe("com.blockconcepts.burst");
  });
});

describe("B01 icons", () => {
  const pairs: [string, string][] = [
    ["icon.png", "favicon-512.png"],
    ["icon.ico", "favicon.ico"],
    ["favicon.svg", "favicon.svg"],
  ];
  for (const [name, source] of pairs) {
    it(`electron/icons/${name} is byte-identical to white-on-mauve/${source}`, () => {
      const copy = at("electron", "icons", name);
      expect(existsSync(copy)).toBe(true);
      expect(Buffer.compare(readFileSync(copy), readFileSync(join(designDir, source)))).toBe(0);
    });
  }
});

describe("B01 sources", () => {
  const src = files(at("src"), /\.(ts|tsx|css|html)$/).filter((p) => !isTest(p));
  it("has no Collide string in user-visible text of src/ (non-test files)", () => {
    expect(src.length).toBeGreaterThan(0);
    const offenders = src.filter((p) => /collide/i.test(readFileSync(p, "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")));
    expect(offenders).toEqual([]);
  });

  it("has the SPDX AGPL-3.0-only header in every .ts/.tsx/.cjs/.js file in src/ and electron/", () => {
    const all = [...files(at("src"), /\.(ts|tsx|cjs|js)$/), ...files(at("electron"), /\.(ts|tsx|cjs|js)$/)];
    expect(all.length).toBeGreaterThan(0);
    const missing = all.filter((p) => !/SPDX-License-Identifier:\s*AGPL-3\.0-only/.test(readFileSync(p, "utf8").split("\n").slice(0, 3).join("\n")));
    expect(missing).toEqual([]);
  });
});
