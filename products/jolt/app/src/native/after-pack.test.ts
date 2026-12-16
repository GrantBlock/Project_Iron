// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// Build fix (Grant 2026-12-16): the exe's icon and version are set with resedit (pure JavaScript), as Shatter T51 and
// Distill T15, so the Windows build needs no Wine. electron-builder's own step (rcedit) stays off.
const requireHere = createRequire(import.meta.url);
type Pkg = { build: { win: { signAndEditExecutable?: boolean; icon?: string }; afterPack?: string }; devDependencies: Record<string, string> };
const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as Pkg;
const hook = requireHere("../../scripts/after-pack.cjs") as { versionParts(v: string): number[]; default(ctx: unknown): Promise<void> };
const demoConfig = requireHere("../../electron-builder.demo.cjs") as { afterPack?: string; win?: { signAndEditExecutable?: boolean } };

describe("the resedit route, no Wine", () => {
  it("electron-builder's own exe edit is off; an afterPack hook edits the exe with a pinned resedit", () => {
    expect(pkg.build.win.signAndEditExecutable).toBe(false);
    expect(pkg.build.afterPack).toBe("scripts/after-pack.cjs");
    expect(pkg.devDependencies.resedit).toMatch(/^\d/);
  });

  it("the demo build inherits the same route", () => {
    expect(demoConfig.afterPack).toBe("scripts/after-pack.cjs");
    expect(demoConfig.win?.signAndEditExecutable).toBe(false);
  });

  it("versionParts gives four numbers", () => {
    expect(hook.versionParts("0.1.0")).toEqual([0, 1, 0, 0]);
    expect(hook.versionParts("1.2.3-beta.4")).toEqual([1, 2, 3, 0]);
  });

  it("the hook does nothing outside Windows", async () => {
    await expect(hook.default({ electronPlatformName: "linux" })).resolves.toBeUndefined();
  });
});

describe("the exe icon", () => {
  it("icon.ico (the exe and installer icon) has a 256x256 image (the portable target refuses a smaller one) and the favicon's sizes", () => {
    const ico = readFileSync(new URL("../../electron/icons/icon.ico", import.meta.url));
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => ico[6 + 16 * i] || 256);
    expect(sizes).toContain(256);
    expect(sizes).toEqual(expect.arrayContaining([16, 32, 48]));
    expect(pkg.build.win.icon).toBe("electron/icons/icon.ico");
  });
});
