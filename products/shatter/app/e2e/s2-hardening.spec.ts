import { expect, test, type Page } from "@playwright/test";
import { b64, collideBytes, markdownPackage, snipPackage } from "../tests/fixtures/collide/make";

// S2 review hardening (Hrongar's own test; Lydia's s2-collide-tab.spec.ts is the contract): unsaved edits in a Collide tab
// survive switching session tabs, and the tab still says it is unsaved (`dirty`) when it comes back.

type St = { sessions: { id: string; name: string }[]; viewer: { kind?: string; collide?: { dirty: boolean; shapes: number; text: string | null } } };
type W = { __shatter?: { state?: () => St }; __shatterFake?: { clipAdded?: (c: unknown) => void; collideFiles?: { put(c: string, n: string, b: string): void } } };

const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const sessions = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const tab = (page: Page) => page.getByTestId("collide-tab");

async function newSession(page: Page) {
  const before = (await state(page)).sessions.map((s) => s.id);
  await sessions(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before.length + 1);
  return (await state(page)).sessions.find((s) => !before.includes(s.id))!;
}
async function addAndOpen(page: Page, sid: string, id: string, bytes: Uint8Array) {
  await page.evaluate(
    ({ sid, id, data }) => {
      const w = window as unknown as W;
      w.__shatterFake!.collideFiles!.put(id, `${id}.collide`, data);
      w.__shatterFake!.clipAdded!({ id, sessionId: sid, type: "file", origin: "collide", name: `item-${id}`, sourcePC: "pc-2", createdAt: "2026-12-16T09:30:01.000Z", scope: "communal", pullOnly: false, flagged: false, files: [{ name: `${id}.collide`, size: 10 }] });
    },
    { sid, id, data: b64(bytes) },
  );
  await page.getByRole("list", { name: "Clipboard" }).getByRole("listitem").filter({ hasText: `item-${id}` }).getByRole("button", { name: "Open in Collide", exact: true }).click();
  await expect(tab(page)).toBeVisible();
}
async function away(page: Page, a: { name: string }) {
  await newSession(page);
  await expect(tab(page)).toHaveCount(0);
  await sessions(page).getByRole("button", { name: a.name, exact: true }).first().click();
  await expect(tab(page)).toBeVisible();
}

test.use({ viewport: { width: 1440, height: 900 } });
test.beforeEach(async ({ page }) => {
  await page.goto("/?fake");
  await page.waitForFunction(() => typeof (window as unknown as W).__shatterFake?.collideFiles?.put === "function");
});

test("s2 hardening: a snip's unsaved shape and its unsaved flag come back after a session-tab switch", async ({ page }) => {
  const a = await newSession(page);
  await addAndOpen(page, a.id, "h1", collideBytes(snipPackage({ shapes: 1 })));
  await tab(page).getByRole("button", { name: /^Rectangle/ }).click();
  const box = (await tab(page).getByTestId("canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.55, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).viewer.collide?.shapes).toBe(2);
  expect((await state(page)).viewer.collide?.dirty).toBe(true);
  await away(page, a);
  await expect.poll(async () => (await state(page)).viewer.collide).toMatchObject({ shapes: 2, dirty: true });
  await expect(tab(page).locator(".savedstate")).toContainText("Unsaved");
});

test("s2 hardening: a Markdown tab's unsaved text and its unsaved flag come back after a session-tab switch", async ({ page }) => {
  const a = await newSession(page);
  await addAndOpen(page, a.id, "h2", collideBytes(markdownPackage({ file: "h2.md", text: "# Notes\n\nFirst line.\n" })));
  await tab(page).locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Not saved yet.");
  await expect.poll(async () => (await state(page)).viewer.collide?.dirty).toBe(true);
  await away(page, a);
  await expect.poll(async () => (await state(page)).viewer.collide).toMatchObject({ dirty: true });
  expect((await state(page)).viewer.collide?.text).toContain("Not saved yet.");
  await expect(tab(page).locator(".cm-content")).toContainText("Not saved yet.");
});
