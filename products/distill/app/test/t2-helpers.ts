// SPDX-License-Identifier: AGPL-3.0-only
// Test helper for the T2 tests (Lydia). Not a test file and not in src/model/, so it may use fs.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const appDir = fileURLToPath(new URL("..", import.meta.url));
export const vaultDir = join(appDir, "test", "fixtures", "vault");

/** Every `.md` file of the fixture vault (hidden folders skipped), as POSIX paths relative to the vault, sorted. */
export function fixturePaths(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".md")) out.push(relative(vaultDir, p).split("\\").join("/"));
    }
  };
  walk(vaultDir);
  return out.sort();
}

export const fixtureBytes = (rel: string): Uint8Array => new Uint8Array(readFileSync(join(vaultDir, rel)));
export const fixtureText = (rel: string): string => readFileSync(join(vaultDir, rel), "utf8");
export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
export const text = (b: Uint8Array): string => new TextDecoder("utf-8", { ignoreBOM: true }).decode(b);
export const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
