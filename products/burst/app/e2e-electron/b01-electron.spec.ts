// SPDX-License-Identifier: AGPL-3.0-only
import { _electron as electron, expect, test } from "@playwright/test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// B01 acceptance (Lydia, written before the app): `xvfb-run -a pnpm e2e:electron`. See TEST-CONTRACT.md.
// Launch: electron.launch({ args: [".", "--no-sandbox"], cwd: app folder, env BURST_E2E=1 }).

const appDir = fileURLToPath(new URL("..", import.meta.url));

test("window title is Burst and the user-data folder is named Burst", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "burst-e2e-")));
  const configHome = join(home, "config");
  mkdirSync(configHome, { recursive: true });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env.BURST_DEV_URL;
  env.BURST_E2E = "1";
  if (process.platform === "win32") env.APPDATA = configHome;
  else if (process.platform === "darwin") env.HOME = configHome;
  else env.XDG_CONFIG_HOME = configHome;

  const app = await electron.launch({ args: [".", "--no-sandbox"], cwd: appDir, env });
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("Burst");
    await page.waitForFunction(() => typeof (window as unknown as { __burst?: { state?: unknown } }).__burst?.state === "function");
    const main = await app.evaluate(({ app: a, BrowserWindow }) => ({
      name: a.getName(),
      titles: BrowserWindow.getAllWindows().map((w) => w.getTitle()),
      userData: a.getPath("userData"),
    }));
    expect(main.name).toBe("Burst");
    expect(main.titles).toEqual(["Burst"]);
    expect(resolve(main.userData)).toBe(resolve(join(configHome, "Burst")));
    const bridge = await page.evaluate(() => ({
      burst: typeof (window as unknown as { burst?: unknown }).burst,
      collide: typeof (window as unknown as { collide?: unknown }).collide,
    }));
    expect(bridge).toEqual({ burst: "object", collide: "undefined" });
  } finally {
    await app.close().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  }
});
