import { expect, test } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { FAKE_TOKEN, PHONE_NAME, idbSeed, kvEntries, openPaired, resetFake } from "./helpers/pair";

// H3 acceptance: S5 Settings (open from the avatar) and Forget this phone. Selectors: TEST-CONTRACT.md.

test.beforeEach(async ({ request }) => resetFake(request));
test.afterEach(async ({ request }) => resetFake(request));

async function openSettings(page: import("@playwright/test").Page) {
  await tid(page, "avatar-button").click();
  await expect(tid(page, "screen-settings")).toBeVisible();
}

test.describe("S5 Settings", () => {
  test.beforeEach(async ({ page }) => {
    await openPaired(page);
    await openSettings(page);
  });

  test("shows the server, the device name and a way back", async ({ page, baseURL }) => {
    await expect(tid(page, "settings-server")).toContainText(new URL(baseURL!).host);
    await expect(tid(page, "settings-device-name")).toContainText(PHONE_NAME);
    await tid(page, "settings-back").click();
    await expect(tid(page, "screen-home")).toBeVisible();
    await expect(tid(page, "screen-settings")).toHaveCount(0);
  });

  test("fits the viewport: no horizontal scroll, controls at least 44px high", async ({ page }) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const id of ["forget-phone", "cache-clear", "theme-dark", "theme-light", "theme-system", "about-link"]) {
      await tid(page, id).scrollIntoViewIfNeeded();
      expect((await tid(page, id).boundingBox())!.height, id).toBeGreaterThanOrEqual(44);
    }
  });

  test("cache size shows a size; Clear empties the cache and keeps the pairing", async ({ page }) => {
    await expect(tid(page, "cache-size")).toContainText(/\d+(\.\d+)?\s?(B|KB|MB|bytes)/i);
    await tid(page, "cache-clear").click();
    await expect(tid(page, "cache-size")).toContainText(/\b0\s?(B|bytes)\b/i);
    const s = await hoardState(page);
    expect(s.paired).toBe(true);
    expect(JSON.stringify(await kvEntries(page))).toContain(FAKE_TOKEN);
  });

  test("theme: Light, Dark, System; the choice applies at once and survives a reload", async ({ page }) => {
    await tid(page, "theme-light").click();
    await expect(tid(page, "theme-light")).toHaveAttribute("aria-pressed", "true");
    expect((await hoardState(page)).theme).toBe("light");
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __hoard?: unknown }).__hoard !== "undefined");
    expect((await hoardState(page)).theme).toBe("light");
    await openSettings(page).catch(() => undefined);
    await tid(page, "theme-dark").click();
    expect((await hoardState(page)).theme).toBe("dark");
    await tid(page, "theme-system").click();
    await expect(tid(page, "theme-system")).toHaveAttribute("aria-pressed", "true");
    expect((await hoardState(page)).theme).toBe("dark"); // the test context prefers dark
  });

  test("About and licenses names AGPLv3 and the commercial licence", async ({ page }) => {
    await tid(page, "about-link").click();
    const panel = tid(page, "about-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(/AGPL/);
    await expect(panel).toContainText(/commercial/i);
    await expect(panel).toContainText(/licen[cs]es?/i);
  });
});

test.describe("Forget this phone", () => {
  test.beforeEach(async ({ page }) => {
    await openPaired(page);
    await openSettings(page);
    await idbSeed(page, "h3-seed/cache", { stand: "in for a cache entry" });
  });

  test("asks first; Cancel keeps the pairing", async ({ page }) => {
    await tid(page, "forget-phone").click();
    const dialog = tid(page, "forget-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("role", /dialog|alertdialog/);
    await expect(dialog).toContainText(/forget/i);
    await tid(page, "forget-cancel").click();
    await expect(dialog).toHaveCount(0);
    await expect(tid(page, "screen-settings")).toBeVisible();
    expect((await hoardState(page)).paired).toBe(true);
    const text = JSON.stringify(await kvEntries(page));
    expect(text).toContain(FAKE_TOKEN);
    expect(text).toContain("h3-seed/cache");
  });

  test("tapping Forget alone changes nothing", async ({ page }) => {
    await tid(page, "forget-phone").click();
    await expect(tid(page, "forget-dialog")).toBeVisible();
    expect((await hoardState(page)).paired).toBe(true);
    await expect(tid(page, "screen-pair")).toHaveCount(0);
  });

  test("Confirm wipes token, cache and outbox and shows S0 unpaired", async ({ page }) => {
    await tid(page, "forget-phone").click();
    await tid(page, "forget-confirm").click();
    await expect(tid(page, "screen-pair")).toBeVisible();
    await expect(tid(page, "tab-bar")).toHaveCount(0);
    const s = await hoardState(page);
    expect(s).toMatchObject({ paired: false, deviceName: null });
    expect((s.outbox as { pending: number }).pending).toBe(0);
    expect(await kvEntries(page), "the whole kv store is empty").toEqual([]);
    await page.reload();
    await expect(tid(page, "screen-pair")).toBeVisible();
    expect((await hoardState(page)).paired).toBe(false);
  });
});
