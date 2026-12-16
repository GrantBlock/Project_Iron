// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error plain .mjs build script without types
import { collideReady, ensureCollide } from "../scripts/shared-deps.mjs";

// Build fix (Grant 2026-12-16): a fresh clone has no Collide packages, so `pnpm build` failed on lucide-static.
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
const dir = "/repo/products/collide/app";
const has = (...present: string[]) => (p: string) => present.includes(p);

describe("shared-deps (Collide packages)", () => {
  it("runs first in build, and setup installs both", () => {
    expect(pkg.scripts.build.startsWith("node scripts/shared-deps.mjs && ")).toBe(true);
    expect(pkg.scripts.setup).toBe("node scripts/shared-deps.mjs && pnpm install");
  });

  it("does nothing when Collide's packages are there", () => {
    const run = vi.fn();
    const exists = has(join(dir, "package.json"), join(dir, "node_modules", "lucide-static", "package.json"));
    expect(collideReady(dir, exists)).toBe(true);
    expect(ensureCollide({ dir, exists, run, log: () => undefined })).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("installs them from Collide's lockfile when missing", () => {
    const run = vi.fn(() => ({ status: 0 }));
    expect(ensureCollide({ dir, exists: has(join(dir, "package.json")), run, log: () => undefined })).toBe(true);
    expect(run).toHaveBeenCalledWith("pnpm", ["install", "--frozen-lockfile"], expect.objectContaining({ cwd: dir }));
  });

  it("stops the build with a clear message when the install fails or Collide is missing", () => {
    expect(() => ensureCollide({ dir, exists: has(join(dir, "package.json")), run: () => ({ status: 1 }), log: () => undefined })).toThrow(/pnpm install in .* failed/);
    expect(() => ensureCollide({ dir, exists: has(), run: vi.fn(), log: () => undefined })).toThrow(/Collide's app was not found/);
  });
});
