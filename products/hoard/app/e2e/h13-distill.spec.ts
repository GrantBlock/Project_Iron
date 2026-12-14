import { expect, test, type Page } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { DISTILL_MARKER, DISTILL_PATH, NOT_INSTALLED, distillLog, setDistill } from "./helpers/distill";
import { FAKE_TOKEN, checkConnection, openPaired, setConnection } from "./helpers/pair";

// H13 acceptance (Lydia): Distill inside Hoard (mount, fake build). Contract: TEST-CONTRACT.md "H13 test contract". Written before the code.
// Draft (not yet approved by Grant): ISSUES 6. Viewports are set here (390x844 phone, 820x1180 iPad), whichever Playwright project runs.

const VIEWPORTS = [
  { name: "phone 390x844", width: 390, height: 844 },
  { name: "iPad 820x1180", width: 820, height: 1180 },
];

const distillState = async (page: Page) => (await hoardState(page)).distill as null | { status: string };
async function openDistill(page: Page) {
  await tid(page, "action-card").nth(3).click();
  await expect(tid(page, "screen-distill")).toBeVisible();
}
const marker = (page: Page) => page.frameLocator('[data-testid="distill-frame"]').locator("#distill-marker");

test.beforeEach(async ({ page, request }) => {
  await openPaired(page);
  await setDistill(request, true);
  await expect(tid(page, "home-heading")).toBeVisible();
});

for (const vp of VIEWPORTS) {
  test.describe(`Notes opens Distill full screen, ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("Home has a 4th ActionCard 'Notes in Distill' (>= 44px) that opens screen-distill", async ({ page }) => {
      const cards = tid(page, "action-card");
      await expect(cards).toHaveCount(4);
      expect(((await cards.nth(3).textContent()) ?? "").replace(/\s+/g, " ").toLowerCase()).toContain("notes in distill");
      expect((await cards.nth(3).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await cards.nth(3).click();
      await expect(tid(page, "screen-distill")).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/hoard/distill");
    });

    test("the frame is a same-origin iframe on /hoard/distill/ showing the fake build, with no token in its URL", async ({ page, baseURL }) => {
      await openDistill(page);
      const frame = tid(page, "distill-frame");
      await expect(frame).toBeVisible();
      expect(await frame.evaluate((el) => el.tagName)).toBe("IFRAME");
      expect(await frame.getAttribute("src")).toBe(DISTILL_PATH);
      await expect(marker(page)).toHaveText(DISTILL_MARKER);
      const url = new URL(page.frames().find((f) => f !== page.mainFrame() && new URL(f.url()).pathname === DISTILL_PATH)!.url());
      expect(url.origin).toBe(new URL(baseURL!).origin);
      expect(url.search + url.hash).toBe("");
      expect(await frame.evaluate((el) => (el as HTMLIFrameElement).contentDocument !== null), "same origin: contentDocument is reachable").toBe(true);
      expect(await frame.getAttribute("src")).not.toContain(FAKE_TOKEN);
      expect((await distillState(page))?.status).toBe("open");
    });

    test("full viewport: a thin back bar on top, the frame fills the rest, no tab bar on this screen", async ({ page }) => {
      await openDistill(page);
      await expect(marker(page)).toBeVisible();
      await expect(tid(page, "tab-bar")).toHaveCount(0);
      const bar = (await tid(page, "distill-back").boundingBox())!;
      expect(bar.height).toBeGreaterThanOrEqual(44);
      expect(bar.height).toBeLessThanOrEqual(64);
      await expect(tid(page, "distill-title")).toBeVisible();
      const f = (await tid(page, "distill-frame").boundingBox())!;
      expect(f.x).toBeLessThanOrEqual(1);
      expect(f.width).toBeGreaterThanOrEqual(vp.width - 1);
      expect(f.y, "frame starts at the bottom of the bar").toBeLessThanOrEqual(70);
      expect(f.y).toBeGreaterThanOrEqual(bar.y + bar.height - 2);
      expect(f.y + f.height, "frame reaches the bottom of the viewport").toBeGreaterThanOrEqual(vp.height - 1);
      expect(f.height).toBeGreaterThanOrEqual(vp.height - 70);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), "the page itself does not scroll").toBe(true);
    });

    test("Back returns to Home: frame removed, tab bar and heading back, route /hoard/", async ({ page }) => {
      await openDistill(page);
      await expect(marker(page)).toBeVisible();
      await tid(page, "distill-back").click();
      await expect(tid(page, "home-heading")).toBeVisible();
      await expect(tid(page, "screen-distill")).toHaveCount(0);
      await expect(tid(page, "distill-frame")).toHaveCount(0);
      await expect(tid(page, "tab-bar")).toBeVisible();
      await expect(tid(page, "tab-home")).toHaveAttribute("aria-current", "page");
      expect((await hoardState(page)).tab).toBe("home");
      expect(await distillState(page)).toBeNull();
      expect(new URL(page.url()).pathname).toBe("/hoard/");
    });

    test("deep link and reload on /hoard/distill stay on the Distill screen", async ({ page }) => {
      await openDistill(page);
      await page.reload();
      await page.waitForFunction(() => typeof (window as unknown as { __hoard?: unknown }).__hoard === "object");
      await expect(tid(page, "screen-distill")).toBeVisible();
      await expect(marker(page)).toHaveText(DISTILL_MARKER);
      expect((await hoardState(page)).tab).toBe("home");
    });
  });
}

test.describe("not installed, offline, token, allowlist", () => {
  test("404 on the build: the message 'Distill isn't installed on Netting yet', no frame, Back still works", async ({ page, request }) => {
    await setDistill(request, false);
    expect((await request.get(DISTILL_PATH)).status(), "fake control: off means 404").toBe(404);
    await openDistill(page);
    await expect(tid(page, "distill-not-installed")).toBeVisible();
    await expect(tid(page, "distill-not-installed")).toContainText(NOT_INSTALLED);
    await expect(tid(page, "distill-frame")).toHaveCount(0);
    await expect.poll(async () => (await distillState(page))?.status).toBe("not-installed");
    expect(page.frames().filter((f) => f !== page.mainFrame())).toHaveLength(0);
    await tid(page, "distill-back").click();
    await expect(tid(page, "home-heading")).toBeVisible();
  });

  test("the card stays usable when the build is back: on again, a new open shows the frame", async ({ page, request }) => {
    await setDistill(request, false);
    await openDistill(page);
    await expect(tid(page, "distill-not-installed")).toBeVisible();
    await tid(page, "distill-back").click();
    await setDistill(request, true);
    await openDistill(page);
    await expect(marker(page)).toHaveText(DISTILL_MARKER);
    await expect(tid(page, "distill-not-installed")).toHaveCount(0);
  });

  test("offline (no tailnet): a message instead of the frame; back online and reopened, the frame loads", async ({ page, request }) => {
    await setConnection(request, "no-tailnet");
    await checkConnection(page);
    await openDistill(page);
    await expect(tid(page, "distill-offline-notice")).toBeVisible();
    await expect(tid(page, "distill-offline-notice")).toContainText(/offline|connect/i);
    await expect(tid(page, "distill-frame")).toHaveCount(0);
    await expect.poll(async () => (await distillState(page))?.status).toBe("offline");
    await tid(page, "distill-back").click();
    await expect(tid(page, "home-heading")).toBeVisible();
    await setConnection(request, "online");
    await checkConnection(page);
    await openDistill(page);
    await expect(marker(page)).toHaveText(DISTILL_MARKER);
    await expect(tid(page, "distill-offline-notice")).toHaveCount(0);
  });

  test("the device token never goes to the frame: no token in the URL, no Authorization header, none in cookies", async ({ page, request }) => {
    await openDistill(page);
    await expect(marker(page)).toHaveText(DISTILL_MARKER);
    const log = await distillLog(request);
    expect(log.length, "the fake saw the Distill build requested").toBeGreaterThan(0);
    for (const r of log) {
      expect(r.url, "no token in a Distill URL").not.toContain(FAKE_TOKEN);
      expect(r.url).not.toMatch(/token|access_token|auth/i);
      expect(r.headers.authorization, `Authorization on ${r.method} ${r.url}`).toBeUndefined();
      expect(r.headers.cookie ?? "").not.toContain(FAKE_TOKEN);
    }
    expect(await page.evaluate(() => document.cookie)).not.toContain(FAKE_TOKEN);
  });

  test("network allowlist: opening Distill requests only the fake origin", async ({ page, context, baseURL }) => {
    const seen: string[] = [];
    context.on("request", (r) => {
      if (!/^(data|blob|about):/.test(r.url())) seen.push(r.url());
    });
    await openDistill(page);
    await expect(marker(page)).toHaveText(DISTILL_MARKER);
    await page.waitForTimeout(300);
    const origin = new URL(baseURL!).origin;
    expect(seen.filter((u) => new URL(u).origin !== origin), `requests outside ${origin}`).toEqual([]);
    expect(seen.some((u) => new URL(u).pathname === DISTILL_PATH)).toBe(true);
  });
});
