import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Removes the temporary data folder the e2e server saved models to (playwright.config.ts). */
export default async function globalTeardown(): Promise<void> {
  const dir = process.env.DESIGNER_E2E_DATA_DIR;
  if (!dir) return;
  const resolved = path.resolve(dir);
  // Only ever a designer-e2e-* folder directly in the system temp folder.
  if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith("designer-e2e-")) return;
  await rm(resolved, { recursive: true, force: true });
}
