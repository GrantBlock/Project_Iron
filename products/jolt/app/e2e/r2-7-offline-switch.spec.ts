// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { AGENT_URL, APP_PATH, control, uniq } from "./fakes-control";
import { clipRow, mkClip, resetClips, seed } from "./t6-helpers";

// R2-7 acceptance (Lydia, written before the app): the "Netting offline" demo switch in the browser build (`pnpm e2e`).
// Full contract: test/R2-7-CONTRACT.md. In short: with `?demo=1` AND an Agent that answers GET /v1/test/core-online, a checkbox
// `netting-offline-switch` labelled "Netting offline" holds the fake core unreachable (PUT /v1/test/core-online {online}); the
// status bar text `net-status` says "Netting unreachable · This PC and its clips still work" while unreachable.
const OFFLINE_TEXT = "Netting unreachable · This PC and its clips still work";
const ROUTE = `${AGENT_URL}/v1/test/core-online`;
const DEMO = `${APP_PATH}&demo=1`;

const pill = (page: Page) => page.getByTestId("netting-pill");
const sw = (page: Page) => page.getByTestId("netting-offline-switch");
const setCore = (online: boolean) => fetch(ROUTE, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ online }) });
async function open(page: Page, url: string, want: "connected" | "unreachable" = "connected") {
  await page.goto(url);
  await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
  await expect(pill(page)).toHaveAttribute("data-state", want, { timeout: 10_000 });
}

test.afterEach(async () => {
  await setCore(true).catch(() => undefined);
  await control("core/start");
});

test.describe("R2-7 Netting offline switch (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the normal app (no ?demo=1) has no switch and never asks the Agent for the control route", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (r) => r.url().includes("/v1/test/") && asked.push(r.url()));
    await open(page, APP_PATH);
    await page.waitForTimeout(2500);
    await expect(sw(page)).toHaveCount(0);
    await expect(page.getByLabel("Netting offline")).toHaveCount(0);
    expect(asked).toEqual([]);
  });

  test("?demo=1 against an Agent without the route (the real Agent answers 404) shows no switch", async ({ page }) => {
    await page.route("**/v1/test/core-online", (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found", message: "no such route" }) }));
    await open(page, DEMO);
    await page.waitForTimeout(1500);
    await expect(sw(page)).toHaveCount(0);
  });

  test("?demo=1 shows an unchecked checkbox labelled Netting offline while connected", async ({ page }) => {
    await open(page, DEMO);
    await expect(sw(page)).toBeVisible();
    expect(await sw(page).evaluate((e) => (e as HTMLInputElement).type)).toBe("checkbox");
    await expect(page.getByLabel("Netting offline")).toHaveCount(1);
    await expect(sw(page)).not.toBeChecked();
    await expect(page.getByTestId("net-status")).not.toContainText("unreachable");
  });

  test("on: unreachable within 5 s, status text, J2 markers, the Agent stays up; off: connected again", async ({ page }) => {
    await open(page, DEMO);
    await sw(page).check();
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 5000 });
    await expect(page.getByTestId("net-status")).toHaveText(OFFLINE_TEXT);
    await expect(page.getByTestId("statusbar")).toContainText("Netting unreachable · This PC and its clips still work");
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-pc")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*offline\s*$/);
    await expect(sw(page)).toBeChecked();
    // The Agent stays up: it answers, and says its core is unreachable.
    const status = await page.evaluate(async (u) => (await fetch(`${u}/v1/status`)).json(), AGENT_URL);
    expect(status.coreReachable).toBe(false);

    await sw(page).uncheck();
    await expect(pill(page)).toHaveAttribute("data-state", "connected", { timeout: 5000 });
    await expect(page.getByTestId("net-status")).not.toContainText("unreachable");
    await expect(page.getByTestId("net-status")).toContainText("Netting host");
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("location-suffix")).not.toHaveText(/^\s*offline\s*$/);
    await expect(sw(page)).not.toBeChecked();
  });

  test("while offline This PC's clips still work: a clip captured now appears in the Clipboard column", async ({ page }) => {
    await resetClips();
    await open(page, DEMO);
    await sw(page).check();
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 5000 });
    const id = uniq("r27-clip");
    await seed(mkClip({ id, content: "made-up text captured while Netting is off" }));
    await expect(clipRow(page, id)).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("col-clipboard")).toBeVisible();
    await resetClips();
  });

  test("the switch state is read from the Agent on load: reload while offline shows it checked and unreachable", async ({ page }) => {
    await open(page, DEMO);
    await sw(page).check();
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 5000 });
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 10_000 });
    await expect(sw(page)).toBeChecked();
    await sw(page).uncheck();
    await expect(pill(page)).toHaveAttribute("data-state", "connected", { timeout: 5000 });
  });

  test("a core stopped by the test control (not the switch) also shows the status text, with no switch in the normal app", async ({ page }) => {
    await open(page, APP_PATH);
    await control("core/stop");
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 5000 });
    await expect(page.getByTestId("net-status")).toHaveText(OFFLINE_TEXT);
    await expect(sw(page)).toHaveCount(0);
    await control("core/start");
    await expect(pill(page)).toHaveAttribute("data-state", "connected", { timeout: 5000 });
    await expect(page.getByTestId("net-status")).not.toContainText("unreachable");
  });
});

test.describe("R2-7 Netting offline switch (phone 400 x 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("the switch is visible on screen and works", async ({ page }) => {
    await open(page, DEMO);
    await expect(sw(page)).toBeVisible();
    await expect(sw(page)).toBeInViewport();
    await sw(page).check();
    await expect(pill(page)).toHaveAttribute("data-state", "unreachable", { timeout: 5000 });
    await expect(page.getByTestId("net-status")).toHaveText(OFFLINE_TEXT);
    await sw(page).uncheck();
    await expect(pill(page)).toHaveAttribute("data-state", "connected", { timeout: 5000 });
  });
});
