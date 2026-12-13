// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { APP_PATH, control } from "./fakes-control";

// T2 acceptance (Lydia, written before the app): the Netting status pill and the unreachable state in the browser build
// (`pnpm e2e`). Full contract: test/CONTRACT-TESTS.md. What the app must provide:
//
//   HOW THE BROWSER BUILD GETS STATUS (no Electron, so no window.jolt):
//     - when `window.jolt?.netting` does not exist, the shell reads the Agent address from the page's query parameter
//       `agent` (e.g. http://localhost:1420/?agent=http%3A%2F%2F127.0.0.1%3A17811), else from import.meta.env.VITE_JOLT_AGENT,
//       and talks to the Agent itself with fetch: GET {agent}/v1/status every 2 s, and the SSE stream {agent}/v1/events
//       (`core.status` events). The fake Agent sends `Access-Control-Allow-Origin: *`, so cross-origin fetch works.
//     - Playwright's globalSetup (e2e/global-setup.ts) starts the fake core on :17810 and the fake Agent on :17811 (pointed at
//       the core) and a control server on :17812 (e2e/fakes-control.ts). A test stops/starts the core with control().
//   STATE: connected  = status answered with coreReachable true; unreachable = the Agent did not answer or answered
//     coreReachable false; connecting = before the first answer. Unreachable within 5 s of the core stopping (poll 2 s).
//   PILL: an element data-testid="netting-pill" in the address bar or status bar, visible, whose trimmed text is exactly
//     "connected", "connecting" or "unreachable" (case-insensitive) and whose data-state is the same lower-case word.
//   HOOK: window.__jolt.state().netting is the same word as the pill's data-state at all times.
//   UNREACHABLE (SPEC J2): data-testid="sidebar-shared" and data-testid="sidebar-devices" (the Shared and Other devices
//     sections of the sidebar column) carry data-offline="true" while unreachable and data-offline="false" while connected
//     (aria-disabled is not used by these tests); data-testid="location-suffix" (the address bar's location suffix) has the
//     trimmed text "offline" while unreachable (any other text while connected).

type Hooked = { __jolt?: { state?: () => { netting?: string } } };

const pill = (page: Page): Locator => page.getByTestId("netting-pill");
const netting = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__jolt!.state!().netting);

async function openApp(page: Page) {
  await page.goto(APP_PATH);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__jolt?.state === "function");
}

async function expectState(page: Page, want: "connected" | "unreachable", timeout = 5000) {
  await expect(pill(page)).toHaveAttribute("data-state", want, { timeout });
  await expect(pill(page)).toHaveText(new RegExp(`^\\s*${want}\\s*$`, "i"));
  await expect.poll(() => netting(page), { timeout }).toBe(want);
}

test.describe.configure({ mode: "serial" });
// Whatever a test did, the core is running again for the next one.
test.afterEach(async () => {
  await control("core/start");
});

test.describe("T2 Netting status (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("with the fakes up the pill says connected and state().netting is connected", async ({ page }) => {
    await openApp(page);
    await expect(pill(page)).toBeVisible();
    // It may show "connecting" until the first status answer, never anything else first.
    expect(["connecting", "connected"]).toContain(await pill(page).getAttribute("data-state"));
    await expectState(page, "connected");
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("location-suffix")).not.toHaveText(/^\s*offline\s*$/);
  });

  test("stopping the fake core shows unreachable within 5 s; starting it again returns to connected within 5 s", async ({ page }) => {
    await openApp(page);
    await expectState(page, "connected");
    await control("core/stop");
    await expectState(page, "unreachable", 5000);
    await control("core/start");
    await expectState(page, "connected", 5000);
  });

  test("while unreachable, Shared and Other devices are marked offline and the location suffix reads offline", async ({ page }) => {
    await openApp(page);
    await expectState(page, "connected");
    await control("core/stop");
    await expectState(page, "unreachable", 5000);
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*offline\s*$/);
    // The shell itself is still there: four columns.
    expect(await page.locator("[data-col]").count()).toBe(4);
    await control("core/start");
    await expectState(page, "connected", 5000);
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("location-suffix")).not.toHaveText(/^\s*offline\s*$/);
  });

  test("the pill and state().netting never disagree across a stop and a start", async ({ page }) => {
    await openApp(page);
    await expectState(page, "connected");
    await control("core/stop");
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      const [s, attr] = await Promise.all([netting(page), pill(page).getAttribute("data-state")]);
      expect(s).toBe(attr);
      if (s === "unreachable") break;
      await page.waitForTimeout(100);
    }
    expect(await netting(page)).toBe("unreachable");
  });
});

test.describe("T2 Netting status (phone 400 x 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("state().netting follows the fake core on a phone viewport too", async ({ page }) => {
    await openApp(page);
    await expect.poll(() => netting(page), { timeout: 5000 }).toBe("connected");
    await control("core/stop");
    await expect.poll(() => netting(page), { timeout: 5000 }).toBe("unreachable");
    await control("core/start");
    await expect.poll(() => netting(page), { timeout: 5000 }).toBe("connected");
  });
});
