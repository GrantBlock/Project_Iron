// @vitest-environment node
// Proves the package's lint rule: an import from the app shell (products/designer/app) is an
// error. Runs ESLint's Node API with this package's real eslint.config.js on code snippets
// given a (fake) file path inside packages/designer/src.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// From packages/designer/src, "../../../app" is products/designer/app.
const fakeFile = path.join(packageRoot, "src/probe.ts");
const eslint = new ESLint({ cwd: packageRoot });

async function appImportErrors(code: string, filePath = fakeFile) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId === "iron-designer/no-app-imports" && m.severity === 2);
}

describe("lint rule iron-designer/no-app-imports", () => {
  it.each([
    ['import { createLocalHost } from "../../../app/lib/local-host";', "relative path into app/"],
    ['import page from "../../../app/app/page";', "the app's page"],
    ['export { x } from "../../../app/lib/x";', "export-from"],
    ['export * from "../../../app";', "the app folder itself"],
    ['import x from "@iron/designer-app";', "the app package name"],
    ['import x from "@iron/designer-app/lib/local-host";', "an app package subpath"],
    ['import x from "@/lib/local-host";', "the app's @/ alias"],
    ['export async function f() { return import("../../../app/lib/x"); }', "dynamic import()"],
    ["export async function f() { return import(`../../../app/lib/x`); }", "dynamic import() with a template literal"],
    ["export async function f() { return import(`@iron/designer-app`); }", "template literal with the app package"],
    ["declare const require: (p: string) => unknown;\nexport const r = require(`../../../app/lib/x`);", "require() with a template literal"],
  ])("fails on %s (%s)", async (code) => {
    const errors = await appImportErrors(`${code}\nexport const used = 1;\n`);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toMatch(/must not import from the app shell/);
  });

  it("also fails in a .tsx file deeper in the package", async () => {
    const errors = await appImportErrors(
      'import { x } from "../../../../../app/lib/x";\nexport const y = x;\n',
      path.join(packageRoot, "src/ui/panels/Probe.tsx"),
    );
    expect(errors).toHaveLength(1);
  });

  it("checks that the snippets above really point into products/designer/app", () => {
    expect(path.resolve(path.dirname(fakeFile), "../../../app")).toBe(path.resolve(packageRoot, "../../app"));
    expect(path.basename(path.resolve(packageRoot, "../.."))).toBe("designer");
  });

  it.each([
    'import { isDemo } from "../host";',
    'import { useState } from "react";',
    'import x from "./app/local-thing";',
    'import x from "../../designer-app-notes";',
    "export async function f(name: string) { return import(`./parts/${name}`); }",
  ])("passes on %s", async (code) => {
    expect(await appImportErrors(`${code}\nexport const used = 1;\n`)).toEqual([]);
  });
});
