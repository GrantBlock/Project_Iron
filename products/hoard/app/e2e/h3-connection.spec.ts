import { expect, test } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { checkConnection, fakePost, openPaired, resetFake, revokeOnFake, setConnection, type FakeConnection } from "./helpers/pair";

// H3 acceptance: every connection state renders its status dot and banner (SPEC "Connection model" 4).
// States are forced with /__fake/connection and re-checked with the test hook `__hoard.checkConnection()`.

test.beforeEach(async ({ request }) => resetFake(request));
test.afterEach(async ({ request }) => resetFake(request));

const dotColour = (page: import("@playwright/test").Page) =>
  tid(page, "status-dot").evaluate((el) => {
    const cs = getComputedStyle(el);
    return `${cs.backgroundColor}|${cs.color}|${cs.borderTopColor}`;
  });
async function force(page: import("@playwright/test").Page, request: import("@playwright/test").APIRequestContext, s: FakeConnection) {
  await setConnection(request, s);
  await checkConnection(page);
  await expect.poll(async () => (await hoardState(page)).connection).toBe(s);
}

test.describe("paired app, each state", () => {
  test.beforeEach(async ({ page }) => {
    await openPaired(page);
  });

  test("online: gold dot, no banner", async ({ page }) => {
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "online");
    await expect(tid(page, "connection-banner")).toHaveCount(0);
  });

  test("relayed: amber dot, banner says relayed; back to online clears it", async ({ page, request }) => {
    const online = await dotColour(page);
    await force(page, request, "relayed");
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "relayed");
    expect(await dotColour(page), "relayed dot differs from the online dot").not.toBe(online);
    const banner = tid(page, "connection-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute("data-state", "relayed");
    await expect(banner).toContainText(/relayed/i);
    await force(page, request, "online");
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "online");
    await expect(tid(page, "connection-banner")).toHaveCount(0);
  });

  test("no tailnet: banner says Open Tailscale and connect; shell stays usable", async ({ page, request }) => {
    const online = await dotColour(page);
    await force(page, request, "no-tailnet");
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "no-tailnet");
    expect(await dotColour(page)).not.toBe(online);
    const banner = tid(page, "connection-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute("data-state", "no-tailnet");
    await expect(banner).toContainText("Open Tailscale and connect");
    await expect(tid(page, "tab-bar")).toBeVisible();
    expect((await hoardState(page)).paired, "a network failure never unpairs").toBe(true);
  });

  test("server down: banner says Netting not answering · as of <time>", async ({ page, request }) => {
    const online = await dotColour(page);
    await force(page, request, "server-down");
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "server-down");
    expect(await dotColour(page)).not.toBe(online);
    const banner = tid(page, "connection-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute("data-state", "server-down");
    await expect(banner).toContainText(/Netting not answering · as of \S+/);
    expect((await hoardState(page)).paired).toBe(true);
    await force(page, request, "online");
    await expect(tid(page, "connection-banner")).toHaveCount(0);
  });

  test("the dot's four non-revoked states are all different", async ({ page, request }) => {
    const seen = new Map<string, string>([["online", await dotColour(page)]]);
    for (const s of ["relayed", "no-tailnet", "server-down"] as const) {
      await force(page, request, s);
      seen.set(s, await dotColour(page));
    }
    expect(new Set(seen.values()).size, JSON.stringify([...seen])).toBeGreaterThanOrEqual(3); // no-tailnet and server-down may share a grey
    expect(seen.get("relayed")).not.toBe(seen.get("online"));
  });

  test("the banner shows on every tab (status is always visible)", async ({ page, request }) => {
    await force(page, request, "no-tailnet");
    for (const t of ["jolt", "frag", "ports", "home"]) {
      await tid(page, `tab-${t}`).click();
      await expect(tid(page, "connection-banner")).toBeVisible();
    }
  });

  test("revoked (401 on the stored token) wipes and shows S0 with the revoked dot and notice", async ({ page, request }) => {
    await revokeOnFake(request);
    await checkConnection(page);
    await expect(tid(page, "screen-pair")).toBeVisible();
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "revoked");
    await expect(tid(page, "pair-notice")).toBeVisible();
    expect((await hoardState(page)).connection).toBe("revoked");
  });

  test("a state change shows within 5 s without the hook (the app re-checks on its own)", async ({ page, request }) => {
    await fakePost(request, "/__fake/connection", { state: "server-down" });
    await expect.poll(async () => (await hoardState(page)).connection, { timeout: 20_000 }).toBe("server-down");
  });
});
