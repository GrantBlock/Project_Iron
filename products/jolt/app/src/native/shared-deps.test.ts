// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error plain .mjs build script without types
import { ensureSiblings, ready, siblings } from "../../scripts/shared-deps.mjs";

// Build fix (Grant 2026-12-16): a fresh clone has no node_modules in ../format and ../client, so `pnpm build`
// and `pnpm test` failed on "Failed to resolve import "zod" from "../format/src/manifest.ts"".
const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
const fmt = { name: "format", dir: "/repo/products/jolt/format", marker: "zod" };
const cli = { name: "client", dir: "/repo/products/jolt/client", marker: "zod" };
const has = (...present: string[]) => (p: string) => present.includes(p);
const marker = (d: { dir: string; marker: string }) => join(d.dir, "node_modules", d.marker, "package.json");

describe("shared-deps (../format and ../client packages)", () => {
  it("runs first in build and test, and setup installs all", () => {
    expect(pkg.scripts.build.startsWith("node scripts/shared-deps.mjs && ")).toBe(true);
    expect(pkg.scripts.test.startsWith("node scripts/shared-deps.mjs && ")).toBe(true);
    expect(pkg.scripts.setup).toBe("node scripts/shared-deps.mjs && pnpm install");
  });

  it("covers format and client", () => {
    expect((siblings as { name: string }[]).map((s) => s.name)).toEqual(["format", "client"]);
  });

  it("does nothing when their packages are there", () => {
    const run = vi.fn();
    const exists = has(join(fmt.dir, "package.json"), join(cli.dir, "package.json"), marker(fmt), marker(cli));
    expect(ready(fmt, exists)).toBe(true);
    expect(ensureSiblings({ pkgs: [fmt, cli], exists, run, log: () => undefined })).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("installs only the missing ones, from their own lockfiles", () => {
    const run = vi.fn(() => ({ status: 0 }));
    const exists = has(join(fmt.dir, "package.json"), join(cli.dir, "package.json"), marker(cli));
    expect(ensureSiblings({ pkgs: [fmt, cli], exists, run, log: () => undefined })).toEqual(["format"]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("pnpm", ["install", "--frozen-lockfile"], expect.objectContaining({ cwd: fmt.dir }));
  });

  it("stops with a clear message when an install fails or a package is missing", () => {
    expect(() => ensureSiblings({ pkgs: [fmt], exists: has(join(fmt.dir, "package.json")), run: () => ({ status: 1 }), log: () => undefined })).toThrow(/pnpm install in .* failed/);
    expect(() => ensureSiblings({ pkgs: [fmt], exists: has(), run: vi.fn(), log: () => undefined })).toThrow(/format package was not found/);
  });
});
