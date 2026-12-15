// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// T12 review r1 should-fix 1 (Lydia): the build must fail if a CDN host is left in Excalidraw's code after the plugin's rewrite, so a package upgrade that changes the
// shape of the code cannot reopen the CDN silently. The plugin `distill-excalidraw-assets` of vite.config.ts is driven by hand: `configResolved` (a build), `transform` of an
// @excalidraw module, then `closeBundle`. Contract (A): the plugin throws, in `transform` or in `closeBundle`, with a message naming `esm.sh`.
type Hook = (this: unknown, ...a: unknown[]) => unknown;
interface P { name: string; configResolved?: Hook; transform?: Hook; closeBundle?: Hook }
const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) rmSync(d, { recursive: true, force: true });
  vi.resetModules();
});

async function plugin(): Promise<{ run: (code: string, id?: string) => Promise<{ out: unknown; errors: Error[] }> }> {
  vi.resetModules();
  const cfg = (await import("../vite.config")).default as { plugins: unknown[] };
  const p = (cfg.plugins.flat(5) as P[]).find((x) => x && x.name === "distill-excalidraw-assets");
  if (!p) throw new Error("the plugin distill-excalidraw-assets is not in vite.config.ts");
  const root = mkdtempSync(join(tmpdir(), "distill-t12-build-"));
  tmp.push(root);
  p.configResolved?.call({}, { command: "build", root, build: { outDir: "out" } });
  return {
    async run(code, id = "/node_modules/@excalidraw/excalidraw/dist/prod/index.js") {
      const errors: Error[] = [];
      let out: unknown = null;
      try {
        out = await p.transform?.call({}, code, id);
      } catch (e) {
        errors.push(e as Error);
      }
      try {
        await p.closeBundle?.call({});
      } catch (e) {
        errors.push(e as Error);
      }
      return { out, errors };
    },
  };
}

describe("the CDN rewrite cannot fail silently (review r1 should-fix 1)", () => {
  it("the shape the package has today is rewritten to the app's own folder and the build goes on", async () => {
    const { run } = await plugin();
    const r = await run('const a=1;"ASSETS_FALLBACK_URL",`https://esm.sh/@excalidraw/excalidraw@0.18.0/dist/prod/`;const b=2;');
    expect(r.errors).toEqual([]);
    const code = (r.out as { code?: string } | null)?.code ?? "";
    expect(code).not.toContain("esm.sh");
    expect(code).toContain("excalidraw-assets/");
  });
  it("a different shape that still holds esm.sh fails the build with a message naming esm.sh", async () => {
    const { run } = await plugin();
    const r = await run('const U="https://esm.sh/@excalidraw/excalidraw@9.9.9/dist/prod/";');
    expect(r.errors.length).toBeGreaterThanOrEqual(1);
    expect(r.errors.map((e) => String(e.message)).join("\\n")).toMatch(/esm\.sh/);
  });
  it("another CDN host Excalidraw might use (unpkg, jsdelivr, cdnjs) fails the build too", async () => {
    for (const host of ["https://unpkg.com/x/", "https://cdn.jsdelivr.net/npm/x/", "https://cdnjs.cloudflare.com/ajax/libs/x/"]) {
      const { run } = await plugin();
      const r = await run(`fetch("${host}fonts/a.woff2");`);
      expect(r.errors.length, host).toBeGreaterThanOrEqual(1);
      expect(r.errors.map((e) => String(e.message)).join("\n"), host).toContain(new URL(host).hostname);
    }
  });
  it("code outside @excalidraw is not looked at", async () => {
    const { run } = await plugin();
    const r = await run('const U="https://esm.sh/other";', "/src/other.ts");
    expect(r.errors).toEqual([]);
  });
});
