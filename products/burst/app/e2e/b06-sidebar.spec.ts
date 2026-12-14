// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// B06 acceptance (Lydia, written before the app): left sidebar. Ids and hook fields in CONTRACT-B06.md.
// Runs/agents/devices are picked by property from the fake; no fixture ids are hard-coded.

const FAKE = process.env.BURST_FAKE_URL ?? "";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:00:00Z";
type Hooked = { __burst?: { state?: () => any }; __marker?: number };
type Agent = { id: string; name: string; kind: string };
type Run = { id: string; agentId: string; deviceId: string; status: string; plannedStart?: string; startedAt?: string };

test.use({ viewport: { width: 1440, height: 1000 } });

async function api<T>(request: APIRequestContext, path: string): Promise<T> {
  const res = await request.get(`${FAKE}${path}`, { headers: { Authorization: "Bearer test-token" } });
  expect(res.ok(), `${path} -> ${res.status()}`).toBeTruthy();
  return (await res.json()) as T;
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
const tid = (id: string) => `[data-testid="${id}"]`;

async function open(page: Page) {
  await page.goto(`/?week=${WEEK}&now=${encodeURIComponent(NOW)}`);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.waitForSelector(tid("block"));
}
/** data-run-id -> data-agent for every block on screen. */
async function blocks(page: Page) {
  return page.$$eval(tid("block"), (els) =>
    els.map((e) => ({ id: e.getAttribute("data-run-id")!, agent: e.getAttribute("data-agent")!, status: e.getAttribute("data-status")! })));
}
const isAgent = (b: { agent: string }, a: Agent) => b.agent === a.id || b.agent === a.name;

test.beforeEach(async ({ page, request }) => {
  await request.post(`${FAKE}/__test/reset`);
  await page.addInitScript(() => { try { localStorage.getItem("x"); } catch { /* ignore */ } });
});

test("mini month: shows the month, click moves the week", async ({ page }) => {
  await open(page);
  await expect(page.locator(tid("mini-month"))).toBeVisible();
  const days = page.locator(`${tid("mini-month")} ${tid("mini-day")}`);
  expect(await days.count()).toBeGreaterThanOrEqual(28);
  await page.locator(`${tid("mini-day")}[data-date="2026-12-24"]`).click(); // Thursday
  await expect.poll(async () => (await state(page)).week.start).toBe("2026-12-21");
  await expect(page.locator(`${tid("day-col")}[data-date="2026-12-24"]`)).toHaveCount(1);
  await page.locator(`${tid("mini-day")}[data-date="2026-12-09"]`).click();
  await expect.poll(async () => (await state(page)).week.start).toBe("2026-12-07");
});

test("agent checkbox hides its blocks without a reload; re-check restores; solo shows only it", async ({ page, request }) => {
  const agents = await api<Agent[]>(request, "/api/agents");
  await open(page);
  await page.evaluate(() => { (window as unknown as Hooked).__marker = 42; });
  const all = await blocks(page);
  const withBlocks = agents.filter((a) => all.some((b) => isAgent(b, a)));
  expect(withBlocks.length).toBeGreaterThanOrEqual(2);
  const target = withBlocks[0];
  const other = withBlocks[1];

  const box = page.locator(`${tid("filter-agent")}[data-agent-id="${target.id}"]`);
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect.poll(async () => (await blocks(page)).filter((b) => isAgent(b, target)).length).toBe(0);
  const after = await blocks(page);
  expect(after.filter((b) => isAgent(b, other)).length).toBe(all.filter((b) => isAgent(b, other)).length);
  expect((await state(page)).filters.hiddenAgents).toContain(target.id);
  expect(await page.evaluate(() => (window as unknown as Hooked).__marker)).toBe(42); // no reload

  await box.check();
  await expect.poll(async () => (await blocks(page)).length).toBe(all.length);
  expect((await state(page)).filters.hiddenAgents).not.toContain(target.id);

  await page.locator(`${tid("filter-agent-solo")}[data-agent-id="${other.id}"]`).click();
  await expect.poll(async () => (await blocks(page)).every((b) => isAgent(b, other))).toBe(true);
  const solo = await blocks(page);
  expect(solo.length).toBe(all.filter((b) => isAgent(b, other)).length);
  expect((await state(page)).filters.solo).toBe(other.id);
  expect(await page.evaluate(() => (window as unknown as Hooked).__marker)).toBe(42);
});

test("kind groups hide whole kinds", async ({ page, request }) => {
  const agents = await api<Agent[]>(request, "/api/agents");
  await open(page);
  const all = await blocks(page);
  const kinds = [...new Set(agents.filter((a) => all.some((b) => isAgent(b, a))).map((a) => a.kind))];
  expect(kinds.length).toBeGreaterThanOrEqual(2);
  const kind = kinds[0];
  const inKind = agents.filter((a) => a.kind === kind);
  await page.locator(`${tid("filter-kind")}[data-kind="${kind}"]`).uncheck();
  await expect.poll(async () => (await blocks(page)).filter((b) => inKind.some((a) => isAgent(b, a))).length).toBe(0);
  expect((await blocks(page)).length).toBeGreaterThan(0);
  expect((await state(page)).filters.hiddenKinds).toContain(kind);
});

test("status filter hides that status only", async ({ page }) => {
  await open(page);
  const all = await blocks(page);
  const statuses = [...new Set(all.map((b) => b.status))];
  expect(statuses.length).toBeGreaterThanOrEqual(2);
  const s = statuses[0];
  await page.locator(`${tid("filter-status")}[data-status="${s}"]`).uncheck();
  await expect.poll(async () => (await blocks(page)).filter((b) => b.status === s).length).toBe(0);
  expect((await blocks(page)).length).toBe(all.filter((b) => b.status !== s).length);
  expect((await state(page)).filters.hiddenStatuses).toContain(s);
});

test("device filter hides that device's runs", async ({ page, request }) => {
  const runs = await api<Run[]>(request, "/api/runs");
  const byId = new Map(runs.map((r) => [r.id, r]));
  await open(page);
  const all = await blocks(page);
  const devs = [...new Set(all.map((b) => byId.get(b.id)?.deviceId).filter(Boolean))] as string[];
  expect(devs.length).toBeGreaterThanOrEqual(2);
  const dev = devs[0];
  await page.locator(`${tid("filter-device")}[data-device-id="${dev}"]`).uncheck();
  await expect.poll(async () => (await blocks(page)).filter((b) => byId.get(b.id)?.deviceId === dev).length).toBe(0);
  expect((await blocks(page)).length).toBeGreaterThan(0);
  expect((await state(page)).filters.hiddenDevices).toContain(dev);
});

test("Local shows only this device's runs; Shared shows all", async ({ page, request }) => {
  const runs = await api<Run[]>(request, "/api/runs");
  const byId = new Map(runs.map((r) => [r.id, r]));
  await open(page);
  const all = await blocks(page);
  const mine = (await state(page)).thisDeviceId as string;
  expect(mine).toBeTruthy();
  expect(all.some((b) => byId.get(b.id)?.deviceId !== mine)).toBe(true); // fixture has other devices in the week
  await page.locator(tid("scope-local")).click();
  await expect.poll(async () => (await state(page)).scope).toBe("local");
  await expect.poll(async () => (await blocks(page)).every((b) => byId.get(b.id)?.deviceId === mine)).toBe(true);
  expect((await blocks(page)).length).toBe(all.filter((b) => byId.get(b.id)?.deviceId === mine).length);
  await page.locator(tid("scope-shared")).click();
  await expect.poll(async () => (await blocks(page)).length).toBe(all.length);
});

test("reload restores view, lanes, filters and scope", async ({ page, request }) => {
  const agents = await api<Agent[]>(request, "/api/agents");
  await open(page);
  const all = await blocks(page);
  const target = agents.find((a) => all.some((b) => isAgent(b, a)))!;
  const lanes0 = (await state(page)).lanes;
  await page.locator(tid("lanes-toggle")).click();
  await page.locator(`${tid("filter-agent")}[data-agent-id="${target.id}"]`).uncheck();
  await page.locator(tid("scope-local")).click();
  await page.locator(tid("view-month")).click();
  await expect.poll(async () => (await state(page)).view).toBe("month");
  const before = await state(page);
  expect(before.lanes).not.toEqual(lanes0);

  await page.reload();
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  const s = await state(page);
  expect(s.view).toBe("month");
  expect(s.scope).toBe("local");
  expect(s.lanes).toEqual(before.lanes);
  expect(s.filters.hiddenAgents).toContain(target.id);
  await expect(page.locator(`${tid("filter-agent")}[data-agent-id="${target.id}"]`)).not.toBeChecked();
});
