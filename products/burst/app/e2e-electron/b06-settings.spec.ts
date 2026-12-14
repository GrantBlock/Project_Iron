// SPDX-License-Identifier: AGPL-3.0-only
import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { appEnv, startFake, type RunningFake } from "./helpers/fake";

// B06 acceptance (Lydia): settings.json in userData restores view and filters after restart.
// Launch pattern from B01 (TEST-CONTRACT.md). Run: `xvfb-run -a pnpm e2e:electron`.

const appDir = fileURLToPath(new URL("..", import.meta.url));
type Hooked = { __burst?: { state?: () => any } };

function launch(configHome: string, fake: RunningFake): Promise<ElectronApplication> {
  const env = appEnv(fake);
  if (process.platform === "win32") env.APPDATA = configHome;
  else if (process.platform === "darwin") env.HOME = configHome;
  else env.XDG_CONFIG_HOME = configHome;
  return electron.launch({ args: [".", "--no-sandbox"], cwd: appDir, env });
}

test("view Month and an unchecked agent survive a restart; settings.json exists", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "burst-e2e-")));
  const configHome = join(home, "config");
  mkdirSync(configHome, { recursive: true });
  const fake = await startFake();
  try {
    let app = await launch(configHome, fake);
    let page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
    await page.waitForSelector('[data-testid="filter-agent"]');
    const agentId = (await page.locator('[data-testid="filter-agent"]').first().getAttribute("data-agent-id"))!;
    expect(agentId).toBeTruthy();
    await page.locator('[data-testid="view-month"]').click();
    await page.locator(`[data-testid="filter-agent"][data-agent-id="${agentId}"]`).uncheck();
    await page.locator('[data-testid="scope-local"]').click();
    const userData = await app.evaluate(({ app: a }) => a.getPath("userData"));
    await page.waitForFunction(() => {
      const s = (window as unknown as Hooked).__burst!.state!();
      return s.view === "month" && s.scope === "local";
    });
    await app.close();

    const file = join(userData, "settings.json");
    expect(existsSync(file)).toBe(true);
    expect(() => JSON.parse(readFileSync(file, "utf8"))).not.toThrow();

    app = await launch(configHome, fake);
    page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
    await page.waitForSelector('[data-testid="filter-agent"]');
    const s = await page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
    expect(s.view).toBe("month");
    expect(s.scope).toBe("local");
    expect(s.filters.hiddenAgents).toContain(agentId);
    await expect(page.locator(`[data-testid="filter-agent"][data-agent-id="${agentId}"]`)).not.toBeChecked();
    await app.close();
  } finally {
    await fake.stop();
    rmSync(home, { recursive: true, force: true });
  }
});
