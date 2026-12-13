// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { web } from "./web";

// T1 acceptance (Lydia, written before the app): the web stub of the one `platform` interface (`pnpm test`).
//
// What the app must provide:
//   - src/platform/types.ts: `export interface Platform { info(): Promise<{ kind: "desktop" | "web"; version: string }> }`
//     (T1 has only info(); later tasks add methods);
//   - src/platform/web.ts: `export const web: Platform`. info() resolves { kind: "web", version } where version is
//     package.json's version; it needs no window, no Electron, no network;
//   - src/platform/desktop.ts: `export const desktop: Platform`, calling the preload bridge window.distill (not testable
//     in node; covered by e2e-electron/t1-electron.spec.ts: platform "desktop");
//   - web.ts is the only file that imports nothing from "electron" or the preload bridge.

const dir = fileURLToPath(new URL(".", import.meta.url));
const pkgVersion = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version;

describe("T1 platform: web stub", () => {
  it("info() resolves { kind: 'web', version } with the package version", async () => {
    await expect(web.info()).resolves.toEqual({ kind: "web", version: pkgVersion });
    expect(pkgVersion).toBe("0.1.0");
  });

  it("returns a new object each call", async () => {
    const a = await web.info();
    const b = await web.info();
    expect(a).not.toBe(b);
    a.version = "changed";
    expect((await web.info()).version).toBe(pkgVersion);
  });

  it("every other member of the stub throws 'not available on web'", () => {
    const rest = Object.entries(web as unknown as Record<string, unknown>).filter(([k, v]) => k !== "info" && typeof v === "function");
    // T1 has no other method; this loop holds the line for later tasks: any added method still throws until a task replaces it.
    for (const [name, fn] of rest) {
      let error: unknown;
      try {
        const out = (fn as (...a: unknown[]) => unknown)();
        if (out instanceof Promise) out.catch((e: unknown) => (error = e));
      } catch (e) {
        error = e;
      }
      expect(String(error), name).toMatch(/not available on web/);
    }
  });

  it("web.ts does not touch Electron or the preload bridge; desktop.ts and types.ts exist", () => {
    const src = readFileSync(`${dir}web.ts`, "utf8");
    expect(src).not.toMatch(/from\s+["']electron["']|window\.distill|require\(["']electron/);
    expect(readFileSync(`${dir}desktop.ts`, "utf8")).toMatch(/window\.distill|\bdistill\b/);
    expect(readFileSync(`${dir}types.ts`, "utf8")).toMatch(/interface\s+Platform\b/);
  });
});
