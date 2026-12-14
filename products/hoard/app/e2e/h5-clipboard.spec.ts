import { expect, test } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { SECRET, openJolt, setClips } from "./helpers/jolt";
import { openPaired, resetFake } from "./helpers/pair";

// H5 acceptance: S2 Clipboard segment. Selectors: TEST-CONTRACT.md "H5 test contract".

const CLIPS = [
  { text: "headscale nodes list --user grant", pinned: true, sourcePC: "[pc-1]", sourceApp: "Terminal", createdAt: "2026-12-11T10:00:00.000Z" },
  { text: "NGI drum motor 80 mm, 230 V", sourcePC: "[pc-2]", sourceApp: "Collide", createdAt: "2026-12-14T09:40:00.000Z" },
  { text: SECRET, masked: true, sourcePC: "[pc-1]", sourceApp: "Browser", createdAt: "2026-12-14T09:35:00.000Z" },
];

test.beforeEach(async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
  await openPaired(page);
  await setClips(page.request, CLIPS);
  await openJolt(page);
  await tid(page, "jolt-segment-clipboard").click();
  await expect(tid(page, "clip-row").first()).toBeVisible();
});
test.afterEach(async ({ request }) => resetFake(request));

const clipRow = (page: import("@playwright/test").Page, text: string) => page.getByTestId("clip-row").filter({ hasText: text });
const readClipboard = (page: import("@playwright/test").Page) => page.evaluate(() => navigator.clipboard.readText());

test("segment switches to Clipboard; state says so; Pinned and Recent groups", async ({ page }) => {
  await expect(tid(page, "jolt-segment-clipboard")).toHaveAttribute("aria-selected", "true");
  expect((await hoardState(page)).jolt).toMatchObject({ segment: "clipboard" });
  await expect(tid(page, "clip-group-pinned").getByTestId("clip-row")).toHaveCount(1);
  await expect(tid(page, "clip-group-pinned")).toContainText("headscale nodes list");
  await expect(tid(page, "clip-group-recent").getByTestId("clip-row")).toHaveCount(2);
  await tid(page, "jolt-segment-files").click();
  await expect(tid(page, "jolt-search")).toBeVisible();
  expect((await hoardState(page)).jolt).toMatchObject({ segment: "files" });
});

test("each clip row names its source PC and app", async ({ page }) => {
  const a = clipRow(page, "headscale").getByTestId("clip-source");
  await expect(a).toContainText("[pc-1]");
  await expect(a).toContainText("Terminal");
  const b = clipRow(page, "NGI drum").getByTestId("clip-source");
  await expect(b).toContainText("[pc-2]");
  await expect(b).toContainText("Collide");
});

test("tapping Copy writes the clip text to the phone's clipboard", async ({ page }) => {
  await page.evaluate(() => navigator.clipboard.writeText("before"));
  await clipRow(page, "NGI drum").getByTestId("clip-copy").click();
  await expect.poll(() => readClipboard(page)).toBe("NGI drum motor 80 mm, 230 V");
  await clipRow(page, "headscale").getByTestId("clip-copy").click();
  await expect.poll(() => readClipboard(page)).toBe("headscale nodes list --user grant");
});

test("tapping the row text also copies (tap -> writeText)", async ({ page }) => {
  await page.evaluate(() => navigator.clipboard.writeText("before"));
  await clipRow(page, "NGI drum").getByTestId("clip-text").click();
  await expect.poll(() => readClipboard(page)).toBe("NGI drum motor 80 mm, 230 V");
});

test("a masked clip shows 'Masked clip' only; the secret is nowhere in the DOM or state", async ({ page }) => {
  const masked = page.locator('[data-testid="clip-row"][data-masked="true"]');
  await expect(masked).toHaveCount(1);
  await expect(masked).toContainText("Masked clip");
  await expect(masked.getByTestId("clip-source")).toContainText("Browser");
  const html = await page.content();
  expect(html).not.toContain(SECRET);
  expect(html).not.toContain("H5SECRET");
  expect(await page.evaluate(() => document.body.innerText)).not.toContain("H5SECRET");
  expect(JSON.stringify(await hoardState(page))).not.toContain("H5SECRET");
});

test("a masked clip cannot be copied: copy is disabled and tapping leaves the clipboard alone", async ({ page }) => {
  await page.evaluate(() => navigator.clipboard.writeText("before"));
  const masked = page.locator('[data-testid="clip-row"][data-masked="true"]');
  const copy = masked.getByTestId("clip-copy");
  await expect(copy).toBeDisabled();
  await masked.click({ force: true });
  await copy.click({ force: true }).catch(() => undefined);
  await page.waitForTimeout(300);
  expect(await readClipboard(page)).toBe("before");
  expect(await page.content()).not.toContain("H5SECRET");
  expect(JSON.stringify(await hoardState(page))).not.toContain("H5SECRET");
});

test("a masked clip stays masked after a reload", async ({ page }) => {
  await page.reload();
  await page.waitForFunction(() => typeof (window as unknown as { __hoard?: unknown }).__hoard === "object");
  await openJolt(page);
  await tid(page, "jolt-segment-clipboard").click();
  await expect(page.locator('[data-testid="clip-row"][data-masked="true"]')).toContainText("Masked clip");
  expect(await page.content()).not.toContain("H5SECRET");
});

test("clip rows and copy buttons are touch size; no horizontal scroll", async ({ page }) => {
  for (const r of await page.getByTestId("clip-row").all()) expect((await r.boundingBox())!.height).toBeGreaterThanOrEqual(43);
  const box = await clipRow(page, "NGI drum").getByTestId("clip-copy").boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(43);
  expect(box!.width).toBeGreaterThanOrEqual(43);
  const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.body.scrollWidth - innerWidth]);
  expect(over.every((n) => n <= 0)).toBe(true);
});
