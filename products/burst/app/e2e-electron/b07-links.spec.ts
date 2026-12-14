// SPDX-License-Identifier: AGPL-3.0-only
import { _electron as electron, expect, test } from "@playwright/test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// B07 review r1 (Hrongar): links open in the system browser only for this repository's GitHub URLs; every new window
// is denied and every other navigation stays blocked. shell.openExternal is stubbed in the main process.
const appDir = fileURLToPath(new URL("..", import.meta.url));
const REPO = "https://github.com/grantblock/project_iron";

test("window.open and navigation: only repository links go to shell.openExternal, no window opens", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "burst-e2e-")));
  mkdirSync(join(home, "config"), { recursive: true });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env.BURST_DEV_URL;
  env.BURST_E2E = "1";
  if (process.platform === "win32") env.APPDATA = join(home, "config");
  else if (process.platform === "darwin") env.HOME = join(home, "config");
  else env.XDG_CONFIG_HOME = join(home, "config");

  const app = await electron.launch({ args: [".", "--no-sandbox"], cwd: appDir, env });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as { __burst?: { state?: unknown } }).__burst?.state === "function");
    await app.evaluate(({ shell }) => {
      const g = globalThis as unknown as { opened: string[] };
      g.opened = [];
      shell.openExternal = async (url: string) => {
        g.opened.push(url);
      };
    });
    const tries = [
      `${REPO}/issues/2`,
      "javascript:alert(1)",
      "http://github.com/grantblock/project_iron/issues/1",
      `${REPO}/../other/issues/1`,
      "https://github.com.evil.com/grantblock/project_iron/issues/1",
      "https://evil@github.com/grantblock/project_iron/issues/1",
      "https://example.com/",
    ];
    const results = await page.evaluate((urls) => urls.map((u) => window.open(u, "_blank") === null), tries);
    expect(results.every(Boolean)).toBe(true);
    // A top-level navigation to a repository link is blocked in-app and opened externally; others are just blocked.
    await page.evaluate((u) => { location.href = u; }, `${REPO}/tree/burst/B07-detail`);
    await page.evaluate(() => { location.href = "https://example.com/"; });
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual([`${REPO}/issues/2`, `${REPO}/tree/burst/B07-detail`]);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    expect(page.url()).toMatch(/^burst:\/\/app\//);
  } finally {
    await app.close().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  }
});
