// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// B08 acceptance (Lydia, written before the app): live status over WS. See CONTRACT-B08.md.
const FAKE = process.env.BURST_FAKE_URL ?? "";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:00:00Z";
type Hooked = { __burst?: { state?: () => any }; __marker?: number };
type Run = { id: string; status: string; plannedStart?: string; startedAt?: string };

test.use({ viewport: { width: 1440, height: 1000 } });

const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
const block = (page: Page, id: string) => page.locator(`[data-testid="block"][data-run-id="${id}"]`);

async function pickPlannedRun(request: APIRequestContext): Promise<Run> {
  const res = await request.get(`${FAKE}/api/runs?from=${WEEK}T06:00:00Z&to=2026-12-21T06:00:00Z`, { headers: { Authorization: "Bearer test-token" } });
  expect(res.ok()).toBeTruthy();
  const runs = (await res.json()) as Run[];
  const run = runs.find((r) => r.status === "planned" && Date.parse(r.plannedStart ?? "") > Date.parse(NOW)) ?? runs.find((r) => r.status === "planned");
  expect(run, "fixture has a planned run in the week").toBeTruthy();
  return run!;
}
async function postStatus(request: APIRequestContext, runId: string, seq: number, status: string, type: string) {
  const res = await request.post(`${FAKE}/api/run-events`, {
    headers: { Authorization: "Bearer test-token" },
    data: { runId, seq, ts: new Date(Date.UTC(2026, 11, 16, 15, 0, 0) + seq * 1000).toISOString(), type, payload: { status } },
  });
  expect(res.ok(), `post ${status}`).toBeTruthy();
}
async function open(page: Page) {
  await page.goto(`/?week=${WEEK}&now=${encodeURIComponent(NOW)}`);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.waitForSelector('[data-testid="block"]');
  await page.evaluate(() => { (window as unknown as Hooked).__marker = 7; });
}

test.beforeEach(async ({ request }) => {
  await request.post(`${FAKE}/__test/reset`);
});

test("run events change the block's status within 5 s, no reload", async ({ page, request }) => {
  const run = await pickPlannedRun(request);
  await open(page);
  await expect.poll(async () => (await state(page)).live, { timeout: 5000 }).toBe("connected");
  await expect(block(page, run.id)).toHaveAttribute("data-status", "planned");

  await postStatus(request, run.id, 900, "running", "status");
  await expect(block(page, run.id)).toHaveAttribute("data-status", "running", { timeout: 5000 });
  await postStatus(request, run.id, 901, "succeeded", "status");
  await expect(block(page, run.id)).toHaveAttribute("data-status", "succeeded", { timeout: 5000 });
  expect(await page.evaluate(() => (window as unknown as Hooked).__marker)).toBe(7);
  const counts = (await state(page)).blocks;
  expect(counts.succeeded).toBeGreaterThan(0);
});

test("after the socket is dropped, an event posted while down shows after reconnect", async ({ page, request }) => {
  const run = await pickPlannedRun(request);
  await open(page);
  await expect.poll(async () => (await state(page)).live, { timeout: 5000 }).toBe("connected");

  const seen = new Set<string>();
  const poller = setInterval(() => { void state(page).then((s) => seen.add(s.live)).catch(() => undefined); }, 100);
  try {
    const drop = await request.post(`${FAKE}/__test/drop-live`);
    expect(drop.ok()).toBeTruthy();
    await expect.poll(async () => (await state(page)).live, { timeout: 5000 }).toBe("reconnecting");
    await postStatus(request, run.id, 910, "running", "status"); // while the fake refuses reconnects
    await expect(block(page, run.id)).toHaveAttribute("data-status", "running", { timeout: 10000 });
    await expect.poll(async () => (await state(page)).live, { timeout: 10000 }).toBe("connected");
  } finally {
    clearInterval(poller);
  }
  expect(await page.evaluate(() => (window as unknown as Hooked).__marker)).toBe(7);
  expect([...seen].every((v) => v === "connected" || v === "reconnecting")).toBe(true);
});
