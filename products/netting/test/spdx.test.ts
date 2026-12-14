// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", "dist"]);

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    SKIP.has(e.name) ? [] : e.isDirectory() ? walk(join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

const rules: Record<string, string> = {
  core: "AGPL-3.0-only",
  app: "AGPL-3.0-only",
  agent: "Apache-2.0",
};

describe("SPDX headers", () => {
  for (const [folder, id] of Object.entries(rules)) {
    it(folder + " files start with " + id, () => {
      const files = walk(join(root, folder));
      expect(files.length).toBeGreaterThan(0);
      for (const f of files) {
        const lines = readFileSync(f, "utf8").split("\n");
        const first = lines[0].startsWith("// @vitest-environment") ? lines[1] : lines[0];
        expect(first, f).toBe("// SPDX-License-Identifier: " + id);
      }
    });
  }
});
