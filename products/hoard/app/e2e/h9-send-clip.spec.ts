import { expect, test } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { CLIP_LIMIT, fakeClipList, fakeClipPosts, openCompose, openJolt, setClips } from "./helpers/jolt";
import { openPaired, resetFake } from "./helpers/pair";

// H9 acceptance (Stretch): send a text clip from the phone. Selectors: TEST-CONTRACT.md "H9 test contract".

const SEED = [{ text: "headscale nodes list --user grant", pinned: true, sourcePC: "[pc-1]", sourceApp: "Terminal", createdAt: "2026-12-11T10:00:00.000Z" }];
const EVIL = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script><b>bold?</b>';
const sentOnFake = async (page: import("@playwright/test").Page, text: string) => (await fakeClipList(page.request)).filter((c) => c.preview === text);
const input = (page: import("@playwright/test").Page) => tid(page, "clip-input");

test.beforeEach(async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
  await openPaired(page);
  await setClips(page.request, SEED);
  await openJolt(page);
});
test.afterEach(async ({ request, context }) => {
  await context.setOffline(false);
  await resetFake(request);
});

test("Clipboard shows a 'Send a clip' button; Files does not", async ({ page }) => {
  await expect(tid(page, "clip-send-open")).toHaveCount(0);
  await tid(page, "jolt-segment-clipboard").click();
  await expect(tid(page, "clip-send-open")).toBeVisible();
  await expect(tid(page, "clip-send-open")).toContainText(/send a clip/i);
  expect((await tid(page, "clip-send-open").boundingBox())!.height).toBeGreaterThanOrEqual(43);
});

test("opening it shows a text area and a Send button, both touch size, no horizontal scroll", async ({ page }) => {
  await openCompose(page);
  await expect(tid(page, "clip-send")).toBeVisible();
  expect((await tid(page, "clip-send").boundingBox())!.height).toBeGreaterThanOrEqual(43);
  expect((await input(page).boundingBox())!.height).toBeGreaterThanOrEqual(43);
  const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.body.scrollWidth - innerWidth]);
  expect(over.every((n) => n <= 0)).toBe(true);
});

test("empty and whitespace-only text cannot be sent", async ({ page }) => {
  await openCompose(page);
  await expect(tid(page, "clip-send")).toBeDisabled();
  await input(page).fill("   \n  ");
  await expect(tid(page, "clip-send")).toBeDisabled();
  await tid(page, "clip-send").click({ force: true }).catch(() => undefined);
  await page.waitForTimeout(300);
  expect(await fakeClipPosts(page.request)).toHaveLength(0);
  await input(page).fill("x");
  await expect(tid(page, "clip-send")).toBeEnabled();
});

test("a sent text clip is on the fake's Shared clipboard once, type text, origin this phone", async ({ page }) => {
  await openCompose(page);
  await input(page).fill("Pick up NGI drum motor 80 mm");
  await tid(page, "clip-send").click();
  await expect(tid(page, "clip-status")).toHaveAttribute("data-state", "sent");
  await expect.poll(async () => (await sentOnFake(page, "Pick up NGI drum motor 80 mm")).length).toBe(1);
  const [clip] = await sentOnFake(page, "Pick up NGI drum motor 80 mm");
  expect(clip.type).toBe("text");
  expect(clip.origin).toMatch(/^\[phone-\d+\]$/);
  expect(clip.masked).toBe(false);
  await page.waitForTimeout(500);
  expect(await sentOnFake(page, "Pick up NGI drum motor 80 mm")).toHaveLength(1);
  const posts = await fakeClipPosts(page.request);
  expect(posts).toHaveLength(1);
  expect(posts[0].headers["idempotency-key"], "POST /jolt/clips needs an Idempotency-Key").toBeTruthy();
  await expect(input(page)).toHaveValue("");
});

test("it appears in Recent, tagged from the phone, once, and the text is copyable", async ({ page }) => {
  await openCompose(page);
  await input(page).fill("from my phone");
  await tid(page, "clip-send").click();
  const rows = tid(page, "clip-group-recent").getByTestId("clip-row").filter({ hasText: "from my phone" });
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByTestId("clip-source")).toContainText(/\[phone-\d+\]/);
  await expect(rows.first()).toHaveAttribute("data-from-phone", "true");
  await expect(tid(page, "clip-group-pinned").getByTestId("clip-row")).toHaveCount(1);
  await page.waitForTimeout(800); // the SSE clip.added and a refetch must not add a second row
  await expect(rows).toHaveCount(1);
  await expect(tid(page, "clip-group-recent").getByTestId("clip-row").first()).toContainText("from my phone");
});

test("Paste fills the text area from the phone's clipboard (shown only when reading is allowed)", async ({ page }) => {
  await page.evaluate(() => navigator.clipboard.writeText("pasted from the phone clipboard"));
  await openCompose(page);
  await expect(tid(page, "clip-paste")).toBeVisible();
  expect((await tid(page, "clip-paste").boundingBox())!.height).toBeGreaterThanOrEqual(43);
  await tid(page, "clip-paste").click();
  await expect(input(page)).toHaveValue("pasted from the phone clipboard");
});

test("Paste is hidden when the browser has no clipboard reading", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => ({ writeText: async () => undefined }) });
  });
  await page.reload();
  await page.waitForFunction(() => typeof (window as unknown as { __hoard?: unknown }).__hoard === "object");
  await openJolt(page);
  await openCompose(page);
  await expect(tid(page, "clip-paste")).toHaveCount(0);
  await expect(input(page)).toBeVisible();
});

test("offline: Send queues, says so, and replays exactly once on reconnect", async ({ page, context }) => {
  await openCompose(page);
  await context.setOffline(true);
  await input(page).fill("queued while offline");
  await tid(page, "clip-send").click();
  await expect(tid(page, "clip-status")).toHaveAttribute("data-state", "queued");
  await expect(tid(page, "clip-status")).toContainText(/queued|offline|send when/i);
  expect((await hoardState(page)).outbox).toMatchObject({ pending: 1 });
  expect(await sentOnFake(page, "queued while offline")).toHaveLength(0);
  await context.setOffline(false);
  await expect.poll(async () => (await sentOnFake(page, "queued while offline")).length, { timeout: 30_000 }).toBe(1);
  await expect.poll(async () => ((await hoardState(page)).outbox as { pending: number }).pending, { timeout: 15_000 }).toBe(0);
  await page.waitForTimeout(1500); // no second replay
  expect(await sentOnFake(page, "queued while offline")).toHaveLength(1);
  const keys = (await fakeClipPosts(page.request)).map((p) => p.headers["idempotency-key"]);
  expect(new Set(keys).size, "every attempt of one clip carries the same key").toBe(1);
  await expect(tid(page, "clip-group-recent").getByTestId("clip-row").filter({ hasText: "queued while offline" })).toHaveCount(1);
});

test("a clip over 64 KB is refused with a message; nothing is sent and the text is kept", async ({ page }) => {
  await openCompose(page);
  const big = "a".repeat(CLIP_LIMIT + 1);
  await input(page).fill(big);
  const send = tid(page, "clip-send");
  if (await send.isEnabled()) await send.click();
  await expect(tid(page, "clip-error")).toBeVisible();
  await expect(tid(page, "clip-error")).toContainText(/64 ?KB|too (long|big|large)|limit/i);
  expect(await fakeClipPosts(page.request)).toHaveLength(0);
  expect((await hoardState(page)).outbox).toMatchObject({ pending: 0 });
  expect((await fakeClipList(page.request)).every((c) => c.preview.length < 1000)).toBe(true);
  await expect(input(page)).toHaveValue(big);
});

test("a clip of exactly 64 KB is accepted", async ({ page }) => {
  await openCompose(page);
  await input(page).fill("b".repeat(CLIP_LIMIT));
  await tid(page, "clip-send").click();
  await expect(tid(page, "clip-status")).toHaveAttribute("data-state", "sent");
  await expect.poll(async () => (await fakeClipPosts(page.request)).length).toBe(1);
  await expect(tid(page, "clip-error")).toHaveCount(0);
});

test("clip text is rendered as text: HTML in it never becomes an element or runs", async ({ page }) => {
  await openCompose(page);
  await input(page).fill(EVIL);
  await tid(page, "clip-send").click();
  const row = tid(page, "clip-group-recent").getByTestId("clip-row").first();
  await expect(row.getByTestId("clip-text")).toHaveText(EVIL);
  await expect(row.locator("img, script, b")).toHaveCount(0);
  await expect(tid(page, "clip-group-recent").locator("img, script")).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: unknown }).__pwned)).toBeUndefined();
  expect((await sentOnFake(page, EVIL))[0].type).toBe("text");
});
