// SPDX-License-Identifier: AGPL-3.0-only
import { _electron as electron, expect, test } from "@playwright/test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Coder test (Hrongar, B12, A12): the Electron session reaches only burst://, dist/ files and the Netting origin;
// background Chromium networking (component updater, pings) is switched off. Reads the main process's BURST_E2E log.

const appDir = fileURLToPath(new URL("..", import.meta.url));
type Hooked = { __burst?: { state?: () => any } };
type NetLog = { seen: string[]; blocked: string[] };

test("only the app and Netting are requested; anything else is cancelled", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "burst-e2e-")));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env.BURST_DEV_URL;
  env.BURST_E2E = "1";
  env.XDG_CONFIG_HOME = home;
  const app = await electron.launch({ args: [".", "--no-sandbox"], cwd: appDir, env });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
    await page.waitForSelector('[data-testid="block"]');
    await page.locator('[data-testid="block"]').first().click();
    await page.locator('[data-testid="view-month"]').click();
    await page.waitForTimeout(500);
    const switches = await app.evaluate(({ app: a }) => ["disable-component-update", "disable-background-networking", "no-pings"].filter((s) => !a.commandLine.hasSwitch(s)));
    expect(switches, "missing switches").toEqual([]);
    // A request from the main process's session to a foreign host is cancelled by the filter.
    const foreign = await app.evaluate(async ({ net }) => net.fetch("http://192.0.2.1/").then(() => "reached", (e: Error) => String(e.message)));
    expect(foreign).toContain("ERR_BLOCKED_BY_CLIENT");
    const log = (await app.evaluate(() => (globalThis as unknown as { __burstNet: NetLog }).__burstNet)) as NetLog;
    const nettingCalls = log.seen.filter((u) => /^https?:\/\/127\.0\.0\.1:\d+\/api\//.test(u));
    expect(nettingCalls.length, "the app loaded data from Netting").toBeGreaterThan(0);
    // The Netting origin is the fake's (random port); only that host:port is allowed besides the app's own schemes.
    const nettingHost = new URL(nettingCalls[0]).host;
    const local = (u: string) => /^(https?|wss?):$/.test(new URL(u).protocol) && new URL(u).host === nettingHost;
    const foreignSeen = log.seen.filter((u) => u !== "http://192.0.2.1/" && !/^(burst:|data:|blob:|file:|devtools:)/.test(u) && !local(u));
    expect(foreignSeen, "requests to other hosts").toEqual([]);
    expect(log.blocked).toEqual(["http://192.0.2.1/"]);
  } finally {
    await app.close();
    rmSync(home, { recursive: true, force: true });
  }
});
