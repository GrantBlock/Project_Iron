// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { launch } from "./launch";

// R2-7 acceptance (Lydia, written before the app): the Netting offline switch in the Electron app (`xvfb-run -a pnpm e2e:electron`).
// Contract: test/R2-7-CONTRACT.md section 2: the switch shows only when the main process runs the fakes (unpackaged JOLT_FAKES=1, or
// the packaged demo flavour with its switch); the preload then exposes window.jolt.demo = { coreOnline(), setCoreOnline(online) }.
// A normal start (no fakes) has no window.jolt.demo and no switch. The packaged Windows demo build is not testable here.
const OFFLINE_TEXT = "Netting unreachable · This PC and its clips still work";
type Demo = { coreOnline(): Promise<boolean>; setCoreOnline(o: boolean): Promise<boolean> };
const pill = (page: Page) => page.getByTestId("netting-pill");
const ready = (page: Page) => page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");

test("with JOLT_FAKES=1 the switch shows, holds Netting offline and brings it back", async () => {
  const { app, close } = await launch({ env: { JOLT_FAKES: "1" } });
  try {
    const page = await app.firstWindow();
    await ready(page);
    await expect(pill(page)).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
    const sw = page.getByTestId("netting-offline-switch");
    await expect(sw).toBeVisible();
    await expect(page.getByLabel("Netting offline")).toHaveCount(1);
    await expect(sw).not.toBeChecked();
    expect(await page.evaluate(async () => (window as unknown as { jolt: { demo: Demo } }).jolt.demo.coreOnline())).toBe(true);

    await sw.check();
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 5000 });
    await expect(page.getByTestId("net-status")).toHaveText(OFFLINE_TEXT);
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-pc")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*offline\s*$/);
    expect(await page.evaluate(async () => (window as unknown as { jolt: { demo: Demo } }).jolt.demo.coreOnline())).toBe(false);
    // The Agent stays: the Agent client still answers (unreachable, not gone), and This PC still lists.
    expect(await page.evaluate(() => (window as unknown as { jolt: { netting: { status(): Promise<{ state: string; coreReachable: boolean }> } } }).jolt.netting.status())).toEqual({ state: "unreachable", coreReachable: false });

    await sw.uncheck();
    await expect(pill(page)).toHaveAttribute("data-state", "connected", { timeout: 5000 });
    await expect(page.getByTestId("net-status")).toContainText("Netting host");
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
  } finally {
    await close();
  }
});

test("a reload while held offline keeps the switch checked and Netting unreachable", async () => {
  const { app, close } = await launch({ env: { JOLT_FAKES: "1" } });
  try {
    const page = await app.firstWindow();
    await ready(page);
    await expect(pill(page)).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
    await page.getByTestId("netting-offline-switch").check();
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 5000 });
    // Reloading the window keeps the held-offline state and shows the switch checked (read from the main process).
    await page.reload();
    await ready(page);
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 10_000 });
    await expect(page.getByTestId("netting-offline-switch")).toBeChecked();
  } finally {
    await close();
  }
});

test("without the fakes (the normal app) there is no window.jolt.demo and no switch", async () => {
  // No JOLT_FAKES: the app looks for the real Agent (none here), so Netting is unreachable, and still no switch.
  const { app, close } = await launch();
  try {
    const page = await app.firstWindow();
    await ready(page);
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 15_000 });
    await expect(page.getByTestId("net-status")).toHaveText(OFFLINE_TEXT);
    await expect(page.getByTestId("netting-offline-switch")).toHaveCount(0);
    await expect(page.getByLabel("Netting offline")).toHaveCount(0);
    expect(await page.evaluate(() => typeof (window as unknown as { jolt: { demo?: unknown } }).jolt.demo)).toBe("undefined");
  } finally {
    await close();
  }
});
