// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// B05 acceptance (Lydia, written before the app): Day, Month, Lanes. Contract: CONTRACT-B05.md.
// Runs are picked by property from the fake's API; no fixture ids are hard-coded.
// "Blocks" = the merged set the app draws (Planner decision, ISSUES 13): /api/runs + /api/occurrences, merged like B03's
// mergeRuns (an occurrence with a run of the same scheduleId+plannedStart is that run; otherwise planned, or missed when
// plannedStart + 15 min < the pinned now), plus runs no occurrence predicts. Counts, cells, day blocks and lane ids all use it.

const FAKE = process.env.BURST_FAKE_URL ?? "";
const TZ = "America/Chicago";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:00:00Z"; // Wed 2026-12-16 09:00 Central
const NOW_DATE = "2026-12-16";
const TOL = 2;

type Run = { id: string; scheduleId?: string; agentId: string; deviceId: string; status: string; plannedStart?: string; plannedEnd?: string; startedAt?: string; endedAt?: string; predicted?: boolean };
type Occ = { scheduleId: string; agentId: string; deviceId: string; plannedStart: string; plannedEnd: string };
const GRACE_MS = 15 * 60000;
type Schedule = { id: string; expectedDurationMin?: number };
type Agent = { id: string; name: string };
type Hooked = { __burst?: { state?: () => any } };

test.use({ viewport: { width: 1440, height: 1000 } });

async function api<T>(request: APIRequestContext, path: string): Promise<T> {
  const res = await request.get(`${FAKE}${path}`, { headers: { Authorization: "Bearer test-token" } });
  expect(res.ok(), `${path} -> ${res.status()}`).toBeTruthy();
  return (await res.json()) as T;
}
function central(iso: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(iso)).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 Sun
const startOf = (r: Run) => (r.startedAt ?? r.plannedStart)!;
const dateOf = (r: Run) => central(startOf(r)).date;
const endMs = (r: Run, sch: Map<string, Schedule>) =>
  r.endedAt ? Date.parse(r.endedAt) : r.predicted ? Date.parse(r.plannedEnd!) : Date.parse(startOf(r)) + (sch.get(r.scheduleId ?? "")?.expectedDurationMin ?? 15) * 60000;

const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
async function open(page: Page, query: string, ready = '[data-testid="block"]') {
  await page.goto(`/?${query}&now=${encodeURIComponent(NOW)}`);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.waitForSelector(ready);
}
const blocksIn = async (page: Page) =>
  page.locator('[data-testid="block"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.runId ?? ""));

function mergeBlocks(rawRuns: Run[], occs: Occ[]): Run[] {
  const nowMs = Date.parse(NOW);
  const byKey = new Map<string, Run>();
  for (const r of rawRuns) if (r.scheduleId && r.plannedStart) byKey.set(`${r.scheduleId}@${Date.parse(r.plannedStart)}`, r);
  const used = new Set<string>();
  const out: Run[] = [];
  for (const o of occs) {
    const run = byKey.get(`${o.scheduleId}@${Date.parse(o.plannedStart)}`);
    if (run) { used.add(run.id); out.push(run); continue; }
    out.push({
      id: `occ:${o.scheduleId}@${o.plannedStart}`, scheduleId: o.scheduleId, agentId: o.agentId, deviceId: o.deviceId,
      status: Date.parse(o.plannedStart) + GRACE_MS < nowMs ? "missed" : "planned",
      plannedStart: o.plannedStart, plannedEnd: o.plannedEnd, predicted: true,
    });
  }
  for (const r of rawRuns) if (!used.has(r.id) && (r.startedAt ?? r.plannedStart)) out.push(r);
  return out;
}

let rawRuns: Run[];
let runs: Run[]; // merged blocks (runs + predicted occurrences)
let agents: Agent[];
let schedules: Map<string, Schedule>;

test.beforeEach(async ({ request }) => {
  expect(FAKE, "BURST_FAKE_URL must be set").not.toBe("");
  await request.post(`${FAKE}/__test/reset`);
  rawRuns = await api<Run[]>(request, "/api/runs");
  const occs = await api<Occ[]>(request, `/api/occurrences?from=${encodeURIComponent("2026-11-01T00:00:00Z")}&to=${encodeURIComponent("2027-02-01T00:00:00Z")}`);
  runs = mergeBlocks(rawRuns, occs);
  expect(runs.some((r) => r.predicted), "fixture predicts occurrences with no run").toBe(true);
  agents = await api<Agent[]>(request, "/api/agents");
  schedules = new Map((await api<Schedule[]>(request, "/api/schedules")).map((s) => [s.id, s]));
});

// ---------------------------------------------------------------- Day
test.describe("Day view", () => {
  test("?view=day shows only that Central day's blocks", async ({ page }) => {
    await open(page, `view=day&date=${NOW_DATE}`);
    const s = await state(page);
    expect(s.view).toBe("day");
    expect(s.date).toBe(NOW_DATE);
    await expect(page.locator('[data-testid="day-col"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="day-col"]')).toHaveAttribute("data-date", NOW_DATE);
    const ids = new Set(await blocksIn(page));
    const mine = runs.filter((r) => dateOf(r) === NOW_DATE);
    expect(mine.length).toBeGreaterThan(1);
    for (const r of mine) expect(ids.has(r.id), `block ${r.id} on ${NOW_DATE} is shown`).toBe(true);
    for (const r of runs.filter((x) => dateOf(x) !== NOW_DATE)) expect(ids.has(r.id), `block ${r.id} on ${dateOf(r)} is hidden`).toBe(false);
    const col = (await page.locator('[data-testid="day-col"]').boundingBox())!;
    for (const id of ids) {
      const b = (await page.locator(`[data-testid="block"][data-run-id="${id}"]`).first().boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(col.x - TOL);
      expect(b.x + b.width).toBeLessThanOrEqual(col.x + col.width + TOL);
    }
  });

  test("another day shows only its own blocks", async ({ page }) => {
    const date = "2026-12-14";
    await open(page, `view=day&date=${date}`);
    const ids = new Set(await blocksIn(page));
    const mine = runs.filter((r) => dateOf(r) === date);
    expect(mine.length).toBeGreaterThan(1);
    for (const r of mine) expect(ids.has(r.id)).toBe(true);
    for (const r of runs.filter((x) => dateOf(x) !== date)) expect(ids.has(r.id)).toBe(false);
  });

  test("24 equal hour rows; block top follows the row scale", async ({ page }) => {
    await open(page, `view=day&date=${NOW_DATE}`);
    const rows = page.locator('[data-testid="hour-row"]');
    await expect(rows).toHaveCount(24);
    const hs = await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    for (const h of hs) expect(Math.abs(h - hs[0])).toBeLessThanOrEqual(0.5);
    const r = runs.find((x) => dateOf(x) === NOW_DATE && x.status === "succeeded")!;
    const c = central(startOf(r));
    const row = page.locator(`[data-testid="hour-row"][data-hour="${c.hour}"]`).first();
    await row.scrollIntoViewIfNeeded();
    const rb = (await row.boundingBox())!;
    const blk = page.locator(`[data-testid="block"][data-run-id="${r.id}"]`).first();
    const bb = (await blk.boundingBox())!;
    expect(Math.abs(bb.y - (rb.y + (c.minute / 60) * rb.height))).toBeLessThanOrEqual(TOL);
    const minH = 8;
    const want = Math.max(minH, ((endMs(r, schedules) - Date.parse(startOf(r))) / 3600000) * rb.height);
    expect(Math.abs(bb.height - want)).toBeLessThanOrEqual(TOL + 1);
  });

  test("now-line only on today, at now's Central time", async ({ page }) => {
    await open(page, `view=day&date=${NOW_DATE}`);
    await expect(page.locator('[data-testid="now-line"]')).toHaveCount(1);
    const c = central(NOW);
    const row = page.locator(`[data-testid="hour-row"][data-hour="${c.hour}"]`).first();
    await row.scrollIntoViewIfNeeded();
    const rb = (await row.boundingBox())!;
    const nb = (await page.locator('[data-testid="now-line"]').boundingBox())!;
    expect(Math.abs(nb.y - (rb.y + (c.minute / 60) * rb.height))).toBeLessThanOrEqual(4);
    await open(page, "view=day&date=2026-12-15");
    await expect(page.locator('[data-testid="now-line"]')).toHaveCount(0);
  });

  test("view-day after a week load shows the day of now", async ({ page }) => {
    await open(page, `week=${WEEK}`);
    await page.getByTestId("view-day").click();
    const s = await state(page);
    expect(s.view).toBe("day");
    expect(s.date).toBe(NOW_DATE);
    await expect(page.locator('[data-testid="day-col"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="day-col"]')).toHaveAttribute("data-date", NOW_DATE);
    const ids = new Set(await blocksIn(page));
    for (const r of runs.filter((x) => dateOf(x) === NOW_DATE)) expect(ids.has(r.id)).toBe(true);
    for (const r of runs.filter((x) => dateOf(x) !== NOW_DATE)) expect(ids.has(r.id)).toBe(false);
  });
});

test("Week: state().blocks counts the merged set per status", async ({ page }) => {
  await open(page, `week=${WEEK}`);
  const week = new Set(Array.from({ length: 7 }, (_, i) => addDays(WEEK, i)));
  const want: Record<string, number> = {};
  for (const r of runs.filter((x) => week.has(dateOf(x)))) want[r.status] = (want[r.status] ?? 0) + 1;
  await expect.poll(async () => (await state(page)).blocks).toEqual(want);
  expect((await blocksIn(page)).length).toBe(Object.values(want).reduce((a, b) => a + b, 0));
});

// ---------------------------------------------------------------- Month
test.describe("Month view", () => {
  const MONTH_Q = `view=month&date=${NOW_DATE}`;

  test("Mon-start grid of whole weeks covering December 2026", async ({ page }) => {
    await open(page, MONTH_Q, '[data-testid="month-cell"]');
    expect((await state(page)).view).toBe("month");
    const dates = await page.locator('[data-testid="month-cell"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.date ?? ""));
    expect(dates.length % 7).toBe(0);
    expect(dates.length).toBeGreaterThanOrEqual(28);
    expect(dow(dates[0])).toBe(1);
    expect(dow(dates[dates.length - 1])).toBe(0);
    for (let i = 1; i < dates.length; i++) expect(dates[i]).toBe(addDays(dates[i - 1], 1));
    expect(dates).toContain("2026-12-01");
    expect(dates).toContain("2026-12-31");
  });

  test("month-count per status equals the merged blocks (runs + predicted occurrences) of that status that day", async ({ page }) => {
    await open(page, MONTH_Q, '[data-testid="month-cell"]');
    const statuses = [...new Set(runs.map((r) => r.status))];
    const cells = page.locator('[data-testid="month-cell"]');
    const n = await cells.count();
    let checkedNonZero = 0;
    for (let i = 0; i < n; i++) {
      const cell = cells.nth(i);
      const date = (await cell.getAttribute("data-date"))!;
      const shown = await cell.locator('[data-testid="month-count"]').evaluateAll((els) =>
        els.map((e) => ({ status: (e as HTMLElement).dataset.status ?? "", n: Number(/\d+/.exec(e.textContent ?? "")?.[0] ?? NaN) })));
      for (const st of statuses) {
        const want = runs.filter((r) => r.status === st && dateOf(r) === date).length;
        const got = shown.find((x) => x.status === st);
        if (want > 0) { expect(got, `${date} ${st} count shown`).toBeDefined(); expect(got!.n, `${date} ${st}`).toBe(want); checkedNonZero++; }
        else if (got) expect(got.n, `${date} ${st}`).toBe(0);
      }
    }
    expect(checkedNonZero).toBeGreaterThanOrEqual(9);
  });

  test("at most 3 blocks in a cell, the first 3 of a busy day", async ({ page }) => {
    await open(page, MONTH_Q, '[data-testid="month-cell"]');
    const cells = page.locator('[data-testid="month-cell"]');
    const n = await cells.count();
    for (let i = 0; i < n; i++) expect(await cells.nth(i).locator('[data-testid="block"]').count()).toBeLessThanOrEqual(3);
    const perDay = new Map<string, Run[]>();
    for (const r of runs) perDay.set(dateOf(r), [...(perDay.get(dateOf(r)) ?? []), r]);
    const [busyDate, busyRuns] = [...perDay.entries()].filter(([d]) => d.startsWith("2026-12")).sort((a, b) => b[1].length - a[1].length)[0];
    expect(busyRuns.length).toBeGreaterThan(3);
    const cell = page.locator(`[data-testid="month-cell"][data-date="${busyDate}"]`);
    expect(await cell.locator('[data-testid="block"]').count()).toBe(3);
    const first3 = [...busyRuns].sort((a, b) => Date.parse(startOf(a)) - Date.parse(startOf(b))).slice(0, 3).map((r) => r.id);
    const shownIds = await cell.locator('[data-testid="block"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.runId));
    expect(new Set(shownIds)).toEqual(new Set(first3));
  });

  test("clicking a cell opens Day of that date", async ({ page }) => {
    await open(page, MONTH_Q, '[data-testid="month-cell"]');
    const date = "2026-12-15";
    await page.locator(`[data-testid="month-cell"][data-date="${date}"]`).click({ position: { x: 4, y: 4 } });
    await expect.poll(async () => (await state(page)).view).toBe("day");
    expect((await state(page)).date).toBe(date);
    await expect(page.locator('[data-testid="day-col"]')).toHaveAttribute("data-date", date);
    const ids = new Set(await blocksIn(page));
    for (const r of runs.filter((x) => dateOf(x) === date)) expect(ids.has(r.id)).toBe(true);
    for (const r of runs.filter((x) => dateOf(x) !== date)) expect(ids.has(r.id)).toBe(false);
  });
});

// ---------------------------------------------------------------- Lanes
type Dim = "agent" | "device";
const laneOf = (r: Run, dim: Dim) => (dim === "agent" ? r.agentId : r.deviceId);

async function expectLanes(page: Page, dim: Dim, visible: Run[]) {
  await page.getByTestId(`lanes-${dim}`).click();
  await expect.poll(async () => (await state(page)).lanes).toBe(dim);
  const lanes = await page.locator('[data-testid="lane"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.laneId ?? ""));
  const want = new Set(visible.map((r) => laneOf(r, dim)));
  expect(want.size).toBeGreaterThan(1);
  expect(new Set(lanes)).toEqual(want);
  // every block sits inside (x range) a lane of its own id
  const byId = new Map(visible.map((r) => [r.id, r]));
  const lb = await page.locator('[data-testid="lane"]').evaluateAll((els) =>
    els.map((e) => { const b = e.getBoundingClientRect(); return { id: (e as HTMLElement).dataset.laneId ?? "", x: b.x, w: b.width }; }));
  const bl = await page.locator('[data-testid="block"]').evaluateAll((els) =>
    els.map((e) => { const b = e.getBoundingClientRect(); return { run: (e as HTMLElement).dataset.runId ?? "", x: b.x, w: b.width }; }));
  for (const b of bl) {
    const r = byId.get(b.run);
    if (!r) continue;
    const inside = lb.some((l) => l.id === laneOf(r, dim) && b.x >= l.x - TOL && b.x + b.w <= l.x + l.w + TOL);
    expect(inside, `block ${b.run} inside its ${dim} lane`).toBe(true);
  }
}

test.describe("Lanes", () => {
  test("Off has no lanes; the buttons set state().lanes", async ({ page }) => {
    await open(page, `view=day&date=${NOW_DATE}`);
    await page.getByTestId("lanes-agent").click();
    await expect.poll(async () => (await state(page)).lanes).toBe("agent");
    await page.getByTestId("lanes-device").click();
    await expect.poll(async () => (await state(page)).lanes).toBe("device");
    await page.getByTestId("lanes-off").click();
    await expect.poll(async () => (await state(page)).lanes).toBe("off");
    await expect(page.locator('[data-testid="lane"]')).toHaveCount(0);
  });

  for (const dim of ["agent", "device"] as Dim[]) {
    test(`Day, lanes by ${dim}: one lane per ${dim} present, blocks inside their lane`, async ({ page }) => {
      const date = "2026-12-14";
      await open(page, `view=day&date=${date}`);
      await expectLanes(page, dim, runs.filter((r) => dateOf(r) === date));
    });

    test(`Week, lanes by ${dim}: one lane id per ${dim} present in the week`, async ({ page }) => {
      await open(page, `week=${WEEK}`);
      const week = new Set(Array.from({ length: 7 }, (_, i) => addDays(WEEK, i)));
      await expectLanes(page, dim, runs.filter((r) => week.has(dateOf(r))));
    });
  }

  test("Day, lanes by device: two overlapping runs on one device sit side by side", async ({ page }) => {
    // pick a Central day with two runs on one device that overlap more than 1 min
    let pair: [Run, Run] | undefined;
    for (const a of rawRuns) for (const b of rawRuns) {
      if (a.id >= b.id || a.deviceId !== b.deviceId || dateOf(a) !== dateOf(b) || !a.startedAt || !b.startedAt) continue;
      const ov = Math.min(endMs(a, schedules), endMs(b, schedules)) - Math.max(Date.parse(startOf(a)), Date.parse(startOf(b)));
      if (ov > 60000 && !pair) pair = [a, b];
    }
    expect(pair, "fixture has two overlapping runs on one device").toBeDefined();
    const [a, b] = pair!;
    await open(page, `view=day&date=${dateOf(a)}`);
    await page.getByTestId("lanes-device").click();
    await expect.poll(async () => (await state(page)).lanes).toBe("device");
    const lane = page.locator(`[data-testid="lane"][data-lane-id="${a.deviceId}"]`).first();
    const lb = (await lane.boundingBox())!;
    const ba = (await page.locator(`[data-testid="block"][data-run-id="${a.id}"]`).first().boundingBox())!;
    const bb = (await page.locator(`[data-testid="block"][data-run-id="${b.id}"]`).first().boundingBox())!;
    for (const x of [ba, bb]) {
      expect(x.x).toBeGreaterThanOrEqual(lb.x - TOL);
      expect(x.x + x.width).toBeLessThanOrEqual(lb.x + lb.width + TOL);
    }
    const overlapX = Math.min(ba.x + ba.width, bb.x + bb.width) - Math.max(ba.x, bb.x);
    expect(overlapX, "x ranges do not overlap").toBeLessThanOrEqual(TOL);
  });
});
