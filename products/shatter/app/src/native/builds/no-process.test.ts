// @vitest-environment node
// S13 acceptance (Lydia): Shatter never runs a process itself for the builds panel, only launcher calls (S13.md default 2).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = resolve(process.cwd(), "src");
const files = (dir: string, keep: (n: string) => boolean) => (existsSync(dir) ? readdirSync(dir).filter(keep).map((n) => join(dir, n)) : []);
const code = (n: string) => /\.(ts|tsx)$/.test(n) && !/\.test\.(ts|tsx)$/.test(n);

describe("S13 builds code starts no process", () => {
  const mine = [...files(join(src, "native/builds"), code), ...files(join(src, "shell"), (n) => code(n) && /^(builds|Builds)/.test(n))];
  it("exists (service.ts, BuildsPanel.tsx, builds.ts, buildsFake.ts)", () => {
    const names = mine.map((f) => f.slice(src.length + 1).replaceAll("\\", "/"));
    expect(names).toEqual(expect.arrayContaining(["native/builds/service.ts", "shell/BuildsPanel.tsx", "shell/builds.ts", "shell/buildsFake.ts"]));
  });
  it("never imports or uses child_process, spawn, exec, fork or shell.openPath", () => {
    expect(mine.length).toBeGreaterThan(0);
    for (const f of mine) {
      const text = readFileSync(f, "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(text, f).not.toMatch(/child_process|\bspawn(Sync)?\s*\(|\bexec(File)?(Sync)?\s*\(|\bfork\s*\(|openPath|openExternal|\beval\s*\(/);
    }
  });
});
