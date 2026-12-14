// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// B13 acceptance (Lydia, written before the code): lane headers, DST-day heights, indeterminate kind checkbox, sidebar
// scroll, Conflicts count refresh on live updates. Contract: CONTRACT-B13.md.
const FAKE = process.env.BURST_FAKE_URL ?? "";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:30:00Z";
const FROM = "2026-12-14T06:00:00Z";
const TO = "2026-12-21T06:00:00Z";
const AUTH = { Authorization: "Bearer test-token" };

type Hooked = { __burst?: { state?: () => any } };
type Run = { id: string; agentId: string; deviceId: string; status: string; startedAt?: string; endedAt?: string; plannedStart?: string };
type Conflict = { id: string; rule: string; runIds: string[] };
type Named = { id: string; name: string; kind?: string };

test.use({ viewport: { width: 1440, height: 1000 } });

async function api<T>(request: APIRequestContext, path: string): Promise<T> {
  const res = await request.get(`${FAKE}${path}`, { headers: AUTH });
  expect(res.ok(), `${path} -> ${res.status()}`).toBeTruthy();
  return (await res.json()) as T;
}
async function load(page: Page, query: string) {
  await page.goto(`/?${query}`);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.waitForSelector('[data-testid="block"]');
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
const count = async (page: Page) => {
  const t = (await page.locator('[data-testid="conflicts-count"]').innerText()).trim();
  return /^\d+$/.test(t.replace(/\D/g, "")) && t !== "–" ? Number(t.replace(/\D/g, "")) : NaN;
};

test.beforeEach(async ({ request }) => {
  expect(FAKE, "BURST_FAKE_URL must be set").not.toBe("");
  await request.post(`${FAKE}/__test/reset`);
});

for (const view of ["week", "day"] as const) {
  for (const lanes of ["agent", "device"] as const) {
    test(`${view} with lanes=${lanes}: every lane has a visible lane-header with the name, above its blocks`, async ({ page, request }) => {
      const names = new Map<string, string>(
        (await api<Named[]>(request, lanes === "agent" ? "/api/agents" : "/api/devices")).map((x) => [x.id, x.name]),
      );
      const date = view === "day" ? "&date=2026-12-14" : "";
      await load(page, `view=${view}&week=${WEEK}${date}&lanes=${lanes}&now=${encodeURIComponent(NOW)}`);
      const laneEls = page.locator('[data-testid="lane"]');
      const n = await laneEls.count();
      expect(n).toBeGreaterThan(1);
      for (let i = 0; i < n; i++) {
        const lane = laneEls.nth(i);
        const id = (await lane.getAttribute("data-lane-id"))!;
        const name = names.get(id);
        expect(name, `a name for ${id}`).toBeTruthy();
        // A header for this lane id, inside the lane or directly above it in the same day column.
        const col = lane.locator("xpath=ancestor::*[@data-testid='day-col'][1]");
        const header = (await lane.locator('[data-testid="lane-header"]').count())
          ? lane.locator('[data-testid="lane-header"]').first()
          : col.locator(`[data-testid="lane-header"][data-lane-id="${id}"]`).first();
        await expect(header, `lane-header for ${id}`).toBeVisible();
        await expect(header).toHaveAttribute("data-lane-id", id);
        await expect(header).toContainText(name!);
        const hb = (await header.boundingBox())!;
        const lb = (await lane.boundingBox())!;
        expect(hb.y, `header of ${id} sits at the lane's top`).toBeLessThanOrEqual(lb.y + 2);
        const blocks = lane.locator('[data-testid="block"]');
        if (await blocks.count()) {
          const bb = (await blocks.first().boundingBox())!;
          expect(bb.y + 1, `first block of ${id} is not above its header`).toBeGreaterThanOrEqual(hb.y);
        }
      }
    });
  }
}

for (const view of ["day", "week"] as const) {
  test(`DST day 2027-03-14 (${view}): a block after 3 AM is drawn at duration x pxPerHour`, async ({ page, request }) => {
    const run = (await api<Run[]>(request, "/api/runs?from=2027-03-14T06:00:00Z&to=2027-03-15T05:00:00Z")).find(
      (r) => r.startedAt && r.endedAt && Date.parse(r.startedAt) >= Date.parse("2027-03-14T08:00:00Z"),
    );
    expect(run, "fixture has a finished run after the 2027-03-14 change").toBeTruthy();
    const minutes = (Date.parse(run!.endedAt!) - Date.parse(run!.startedAt!)) / 60000;
    const q = view === "day" ? "view=day&date=2027-03-14" : "view=week&week=2027-03-08";
    await load(page, `${q}&now=${encodeURIComponent("2027-03-16T12:00:00Z")}`);
    const block = page.locator(`[data-testid="block"][data-run-id="${run!.id}"]`).first();
    await block.scrollIntoViewIfNeeded();
    const col = page.locator('[data-testid="day-col"][data-date="2027-03-14"]').first();
    const rowBox = (await col.locator('[data-testid="hour-row"][data-hour="5"]').first().boundingBox())!;
    const pxPerHour = rowBox.height;
    const b = (await block.boundingBox())!;
    expect(Math.abs(b.height - (minutes / 60) * pxPerHour), `height ${b.height} vs ${(minutes / 60) * pxPerHour}`).toBeLessThanOrEqual(2);
    // And its top matches its Central start (04:44 CDT) from the hour rows.
    const row4 = (await col.locator('[data-testid="hour-row"][data-hour="4"]').first().boundingBox())!;
    expect(Math.abs(b.y - (row4.y + (44 / 60) * pxPerHour))).toBeLessThanOrEqual(2);
  });
}

test("a kind checkbox is indeterminate when one of its agents is unchecked, and clears when all are checked again", async ({ page, request }) => {
  const agents = await api<Named[]>(request, "/api/agents");
  const byKind = new Map<string, Named[]>();
  for (const a of agents) byKind.set(a.kind!, [...(byKind.get(a.kind!) ?? []), a]);
  const [kind, members] = [...byKind].find(([, m]) => m.length >= 2)!;
  const other = [...byKind.keys()].find((k) => k !== kind)!;
  await load(page, `week=${WEEK}&now=${encodeURIComponent(NOW)}`);
  const kindBox = page.locator(`[data-testid="filter-kind"][data-kind="${kind}"]`);
  const prop = (k: string) => page.locator(`[data-testid="filter-kind"][data-kind="${k}"]`).evaluate((e) => (e as HTMLInputElement).indeterminate);
  expect(await prop(kind)).toBe(false);
  await page.locator(`[data-testid="filter-agent"][data-agent-id="${members[0].id}"]`).uncheck();
  await expect.poll(() => prop(kind)).toBe(true);
  expect(await prop(other), "other kinds stay determinate").toBe(false);
  await page.locator(`[data-testid="filter-agent"][data-agent-id="${members[0].id}"]`).check();
  await expect.poll(() => prop(kind)).toBe(false);
  await expect(kindBox).toBeChecked();
});

test("the left sidebar column scrolls at 1440x600", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await load(page, `week=${WEEK}&now=${encodeURIComponent(NOW)}`);
  const info = await page.evaluate(() => {
    const left = document.querySelector('[data-col="left"]') as HTMLElement;
    const all = [left, ...Array.from(left.querySelectorAll<HTMLElement>("*"))];
    const scroller = all.find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight);
    return {
      found: !!scroller,
      scrollerHeight: scroller?.getBoundingClientRect().height ?? 0,
      leftHeight: left.getBoundingClientRect().height,
      docOverflow: document.documentElement.scrollHeight - window.innerHeight,
    };
  });
  expect(info.found, "an element of the left column with overflow-y auto/scroll and scrollHeight > clientHeight").toBe(true);
  expect(info.leftHeight).toBeLessThanOrEqual(600);
  expect(info.scrollerHeight).toBeLessThanOrEqual(600);
  expect(info.docOverflow, "the page itself does not grow").toBeLessThanOrEqual(1);
  // The last sidebar item can be reached by scrolling.
  const last = page.locator('[data-col="left"] [data-testid="conflicts-list"]');
  await last.scrollIntoViewIfNeeded();
  const b = (await last.boundingBox())!;
  expect(b.y).toBeLessThan(600);
});

test.describe("Conflicts count follows live run events within 5 s, no reload", () => {
  const post = async (request: APIRequestContext, e: object) => {
    const res = await request.post(`${FAKE}/api/run-events`, { headers: AUTH, data: e });
    expect(res.ok(), JSON.stringify(e)).toBeTruthy();
  };

  test("ending one run of an overlap lowers the count", async ({ page, request }) => {
    const runs = await api<Run[]>(request, `/api/runs?from=${FROM}&to=${TO}`);
    const byId = new Map(runs.map((r) => [r.id, r]));
    const conflicts = await api<Conflict[]>(request, `/api/conflicts?from=${FROM}&to=${TO}`);
    const pair = conflicts
      .filter((c) => c.rule === "device-concurrency" && c.runIds.length === 2)
      .map((c) => c.runIds.map((id) => byId.get(id)!))
      .find(([a, b]) => a.startedAt && a.endedAt && b.startedAt && b.endedAt);
    expect(pair, "fixture has a two-run device overlap with start and end").toBeTruthy();
    const [first, second] = [...pair!].sort((x, y) => Date.parse(x.startedAt!) - Date.parse(y.startedAt!));
    const endTs = new Date(Date.parse(second.startedAt!) - 60000).toISOString();
    expect(Date.parse(endTs)).toBeGreaterThan(Date.parse(first.startedAt!));
    await load(page, `week=${WEEK}&now=${encodeURIComponent(NOW)}`);
    await expect.poll(() => count(page), { timeout: 5000 }).toBeGreaterThan(0);
    const before = await count(page);
    await page.evaluate(() => { (window as unknown as { __marker?: number }).__marker = 13; });
    await expect.poll(async () => (await state(page)).live, { timeout: 5000 }).toBe("connected");
    await post(request, { runId: first.id, seq: 9000, ts: endTs, type: "ended", payload: { status: "succeeded" } });
    await expect.poll(() => count(page), { timeout: 5000 }).toBeLessThan(before);
    expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBe(13);
  });

  test("a new run that overlaps another on the same device raises the count", async ({ page, request }) => {
    // A manual Claude Code run on pc-1 (the fake creates it from a started event) overlapping r-1214-cc-manual's slot,
    // picked by property: the first finished pc-1 run of the week, and a second pc-1 run placed inside it.
    const runs = await api<Run[]>(request, `/api/runs?from=${FROM}&to=${TO}`);
    const host = runs.find((r) => r.deviceId === "pc-1" && r.agentId === "claude-pc-1" && r.startedAt && r.endedAt && r.status === "succeeded");
    expect(host, "a finished Claude Code run on pc-1").toBeTruthy();
    const mid = Date.parse(host!.startedAt!) + 5 * 60000;
    await load(page, `week=${WEEK}&now=${encodeURIComponent(NOW)}`);
    await expect.poll(() => count(page), { timeout: 5000 }).toBeGreaterThanOrEqual(0);
    const before = await count(page);
    await expect.poll(async () => (await state(page)).live, { timeout: 5000 }).toBe("connected");
    const id = "b13-seeded-overlap";
    await post(request, { runId: id, seq: 9001, ts: new Date(mid).toISOString(), type: "started", payload: { status: "running" } });
    await post(request, { runId: id, seq: 9002, ts: new Date(mid + 10 * 60000).toISOString(), type: "ended", payload: { status: "succeeded" } });
    await expect.poll(() => count(page), { timeout: 5000 }).toBeGreaterThan(before);
  });
});
