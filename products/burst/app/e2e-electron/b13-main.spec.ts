// SPDX-License-Identifier: AGPL-3.0-only
import { _electron as electron, expect, test } from "@playwright/test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { appEnv, startFake } from "./helpers/fake";

// B13 acceptance (Lydia, written before the code): the release main process starts no child; the test fixture starts the fake.
const appDir = fileURLToPath(new URL("..", import.meta.url));

test("electron/main.cjs contains no child_process and no BURST_E2E fake path", () => {
  const src = readFileSync(join(appDir, "electron", "main.cjs"), "utf8");
  expect(src).not.toMatch(/child_process/);
  expect(src).not.toMatch(/\bspawn\s*\(/);
  expect(src).not.toMatch(/BURST_E2E/);
});

test("with the fixture's fake, the app loads the fixture agents", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "burst-e2e-")));
  mkdirSync(join(home, "config"), { recursive: true });
  const fake = await startFake();
  const env = appEnv(fake);
  if (process.platform === "win32") env.APPDATA = join(home, "config");
  else if (process.platform === "darwin") env.HOME = join(home, "config");
  else env.XDG_CONFIG_HOME = join(home, "config");
  const app = await electron.launch({ args: [".", "--no-sandbox"], cwd: appDir, env });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector('[data-testid="filter-agent"]', { timeout: 20_000 });
    const ids = await page.locator('[data-testid="filter-agent"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.agentId));
    for (const id of ["irileth", "lydia", "hrongar", "farengar"]) expect(ids).toContain(id);
    const cfg = await page.evaluate(() => (window as unknown as { burst: { config(): Promise<{ nettingUrl: string | null; token: string | null }> } }).burst.config());
    expect(cfg.nettingUrl).toBe(fake.url);
    expect(cfg.token).toBe("test-token");
  } finally {
    await app.close().catch(() => undefined);
    await fake.stop();
    rmSync(home, { recursive: true, force: true });
  }
});
