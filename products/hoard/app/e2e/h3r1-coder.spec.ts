import { expect, test } from "@playwright/test";
import { hoardState, openApp, tid } from "./helpers";
import { fakeLog, mintCode, openPaired, resetFake } from "./helpers/pair";

// Coder's regression tests for H3 review r1 (Hrongar): the Forget dialog's focus and keys (must-fix 4), 44px on the
// buttons the H3 list left out (should-fix 6), the server shown on step 3 and hostile payloads refused in the UI (3).

test.beforeEach(async ({ request }) => resetFake(request));
test.afterEach(async ({ request }) => resetFake(request));

const activeId = (page: import("@playwright/test").Page) => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? null);

async function openSettings(page: import("@playwright/test").Page) {
  await openPaired(page);
  await tid(page, "avatar-button").click();
  await expect(tid(page, "screen-settings")).toBeVisible();
}

test.describe("Forget dialog keyboard and focus", () => {
  test("focus moves to Cancel, Tab stays inside, Escape cancels and focus returns to Forget", async ({ page }) => {
    await openSettings(page);
    await tid(page, "forget-phone").focus();
    await page.keyboard.press("Enter");
    await expect(tid(page, "forget-dialog")).toBeVisible();
    await expect.poll(() => activeId(page)).toBe("forget-cancel");
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      expect(["forget-cancel", "forget-confirm"]).toContain(await activeId(page));
    }
    await page.keyboard.press("Shift+Tab");
    expect(["forget-cancel", "forget-confirm"]).toContain(await activeId(page));
    await page.keyboard.press("Escape");
    await expect(tid(page, "forget-dialog")).toHaveCount(0);
    await expect.poll(() => activeId(page)).toBe("forget-phone");
    expect((await hoardState(page)).paired).toBe(true);
  });

  test("Cancel by click also returns focus to Forget", async ({ page }) => {
    await openSettings(page);
    await tid(page, "forget-phone").click();
    await tid(page, "forget-cancel").click();
    await expect.poll(() => activeId(page)).toBe("forget-phone");
  });
});

test.describe("touch targets left out of the H3 list", () => {
  test("Back and both dialog buttons are at least 44px high", async ({ page }) => {
    await openSettings(page);
    expect((await tid(page, "settings-back").boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await tid(page, "forget-phone").click();
    for (const id of ["forget-cancel", "forget-confirm"]) expect((await tid(page, id).boundingBox())!.height, id).toBeGreaterThanOrEqual(44);
  });

  test("the camera links on step 3 are at least 44px high (BarcodeDetector stubbed)", async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class {
        async detect() {
          return [];
        }
      };
    });
    await openApp(page);
    await tid(page, "pair-primary").click();
    await tid(page, "pair-primary").click();
    await expect(tid(page, "pair-step-3")).toHaveAttribute("data-state", "current");
    const scan = page.getByRole("button", { name: "Scan with the camera" });
    expect((await scan.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await scan.click();
    const close = page.getByRole("button", { name: "Close camera" });
    await expect(close).toBeVisible();
    expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(close).toHaveCount(0);
  });
});

test.describe("step 3 origin", () => {
  async function toStep3(page: import("@playwright/test").Page) {
    await openApp(page);
    await tid(page, "pair-primary").click();
    await tid(page, "pair-primary").click();
    await expect(tid(page, "pair-step-3")).toHaveAttribute("data-state", "current");
  }

  test("shows the server's host before anything is sent", async ({ page, request }) => {
    const m = await mintCode(request);
    await toStep3(page);
    await tid(page, "pair-code-input").fill(m.payload);
    await expect(tid(page, "pair-origin")).toContainText(`localhost:${process.env.HOARD_FAKE_PORT ?? 4318}`);
    expect((await fakeLog(request)).filter((r) => r.url.startsWith("/api/v1/devices/pair"))).toEqual([]);
  });

  test("hostile origins are refused and nothing is sent", async ({ page, request }) => {
    await toStep3(page);
    for (const bad of [
      "hoard-pair:v1:http://evil.test:CODE-1",
      "hoard-pair:v1:https://user@localhost:4318:CODE-1",
      "hoard-pair:v1:javascript:alert(1)//x:CODE-1",
      "hoard-pair:v1:https://localhost:4318/:CODE-1",
    ]) {
      await tid(page, "pair-code-input").fill(bad);
      await expect(tid(page, "pair-origin")).toHaveCount(0);
      await tid(page, "pair-primary").click();
      await expect(tid(page, "pair-error"), bad).toBeVisible();
    }
    const log = await fakeLog(request);
    expect(log.filter((r) => r.url.startsWith("/api/v1/devices/pair"))).toEqual([]);
    expect((await hoardState(page)).paired).toBe(false);
  });
});

test("after Forget the store stays empty (nothing written back later)", async ({ page }) => {
  await openSettings(page);
  await tid(page, "forget-phone").click();
  await tid(page, "forget-confirm").click();
  await expect(tid(page, "screen-pair")).toBeVisible();
  await page.waitForTimeout(1500);
  const keys = await page.evaluate(
    () =>
      new Promise<string[]>((res) => {
        const r = indexedDB.open("hoard");
        r.onsuccess = () => {
          const q = r.result.transaction("kv", "readonly").objectStore("kv").getAllKeys();
          q.onsuccess = () => {
            r.result.close();
            res(q.result.map(String));
          };
        };
      }),
  );
  expect(keys).toEqual([]);
});
