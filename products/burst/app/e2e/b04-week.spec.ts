// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

// B04 acceptance (Lydia, written before the app): Week view against the fake server.
// Names, query params and hook fields are in CONTRACT-B04.md. Fixture ids are never hard-coded:
// runs are picked by property from the fake's own API.

const FAKE = process.env.BURST_FAKE_URL ?? "";
const TZ = "America/Chicago";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:00:00Z"; // Wed 2026-12-16 09:00 Central
const DST_WEEK = "2027-03-08";
const DST_NOW = "2027-03-10T12:00:00Z";
const TOL = 2; // px

type Run = {
  id: string;
  scheduleId?: string;
  agentId: string;
  deviceId: string;
  status: string;
  plannedStart?: string;
  startedAt?: string;
  endedAt?: string;
};
type Schedule = { id: string; type: string; cron?: string; rrule?: string; expectedDurationMin?: number };
type Hooked = { __burst?: { state?: () => any } };

test.use({ viewport: { width: 1440, height: 1000 } });

async function api<T>(request: APIRequestContext, path: string): Promise<T> {
  const res = await request.get(`${FAKE}${path}`, { headers: { Authorization: "Bearer test-token" } });
  expect(res.ok(), `${path} -> ${res.status()}`).toBeTruthy();
  return (await res.json()) as T;
}

function central(iso: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) };
}
const startOf = (r: Run) => (r.startedAt ?? r.plannedStart)!;
const endMs = (r: Run, sch: Map<string, Schedule>) =>
  r.endedAt ? Date.parse(r.endedAt) : Date.parse(startOf(r)) + (sch.get(r.scheduleId ?? "")?.expectedDurationMin ?? 15) * 60000;

async function open(page: Page, week: string, now: string) {
  await page.goto(`/?week=${week}&now=${encodeURIComponent(now)}`);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.waitForSelector('[data-testid="block"]');
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__burst!.state!());
const block = (page: Page, id: string) => page.locator(`[data-testid="block"][data-run-id="${id}"]`);
const hourRow = (page: Page, h: number) => page.locator(`[data-testid="hour-row"][data-hour="${h}"]`).first();

/** Expected viewport top of a Central time, from the hour rows. */
async function expectedTop(page: Page, hour: number, minute: number) {
  const box = await hourRow(page, hour).boundingBox();
  expect(box, `hour-row ${hour} has a box`).not.toBeNull();
  return box!.y + (minute / 60) * box!.height;
}
async function box(l: Locator) {
  await l.scrollIntoViewIfNeeded();
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

let runs: Run[];
let schedules: Map<string, Schedule>;

test.beforeEach(async ({ request }) => {
  expect(FAKE, "BURST_FAKE_URL must be set").not.toBe("");
  await request.post(`${FAKE}/__test/reset`);
  runs = await api<Run[]>(request, "/api/runs");
  schedules = new Map((await api<Schedule[]>(request, "/api/schedules")).map((s) => [s.id, s]));
});

const inWeek = (r: Run) => {
  const d = central(startOf(r)).date;
  return d >= "2026-12-14" && d <= "2026-12-20";
};

test.describe("B04 week view", () => {
  test("hook reports the week start and block counts by status", async ({ page }) => {
    await open(page, WEEK, NOW);
    const s = await state(page);
    expect(s.week.start).toBe(WEEK);
    const dom: Record<string, number> = {};
    for (const st of await page.locator('[data-testid="block"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-status")!)))
      dom[st] = (dom[st] ?? 0) + 1;
    for (const [st, n] of Object.entries(dom)) expect(s.blocks[st], `blocks.${st}`).toBe(n);
  });

  test("seven day columns Monday to Sunday and 24 hour rows", async ({ page }) => {
    await open(page, WEEK, NOW);
    const dates = await page.locator('[data-testid="day-col"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-date")));
    expect(dates).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(await page.locator('[data-testid="hour-row"]').count()).toBe(24);
  });

  test("every fixture run of the week has a block with run id, status and agent", async ({ page }) => {
    await open(page, WEEK, NOW);
    const week = runs.filter(inWeek);
    expect(week.length).toBeGreaterThanOrEqual(9);
    for (const r of week) {
      const b = block(page, r.id);
      await expect(b, `block for ${r.id}`).toHaveCount(1);
      await expect(b).toHaveAttribute("data-status", r.status);
      expect(await b.getAttribute("data-agent")).toBeTruthy();
    }
  });

  test("a block's top matches its Central start time against the hour rows", async ({ page }) => {
    await open(page, WEEK, NOW);
    const week = runs.filter(inWeek);
    for (const r of week) {
      const c = central(startOf(r));
      const b = await box(block(page, r.id));
      const want = await expectedTop(page, c.hour, c.minute);
      expect(Math.abs(b.y - want), `run ${r.id} at ${c.hour}:${c.minute}`).toBeLessThanOrEqual(TOL);
      // and it sits in the right day column
      const col = await box(page.locator(`[data-testid="day-col"][data-date="${c.date}"]`));
      expect(b.x).toBeGreaterThanOrEqual(col.x - TOL);
      expect(b.x + b.width).toBeLessThanOrEqual(col.x + col.width + TOL);
    }
  });

  test("a longer run is taller than a shorter one and every block has a minimum height", async ({ page }) => {
    await open(page, WEEK, NOW);
    const week = runs.filter(inWeek);
    const heights: number[] = [];
    for (const r of week) heights.push((await box(block(page, r.id))).height);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(8);
    const ppm = (await hourRow(page, 4).boundingBox())!.height / 60;
    const ended = week.find((r) => r.endedAt && r.startedAt && Date.parse(r.endedAt) - Date.parse(r.startedAt) >= 30 * 60000);
    if (ended) {
      const mins = (Date.parse(ended.endedAt!) - Date.parse(ended.startedAt!)) / 60000;
      const h = (await box(block(page, ended.id))).height;
      expect(Math.abs(h - mins * ppm)).toBeLessThanOrEqual(TOL + 1);
    }
  });

  test("each status present renders a distinct data-status and a distinct look for the six main states", async ({ page }) => {
    await open(page, WEEK, NOW);
    const present = new Set(runs.filter(inWeek).map((r) => r.status));
    const seen = new Set(await page.locator('[data-testid="block"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-status")!)));
    for (const st of present) expect(seen.has(st), `status ${st} rendered`).toBe(true);
    const looks = new Map<string, string>();
    for (const st of ["planned", "running", "succeeded", "failed", "missed", "parked"]) {
      const l = page.locator(`[data-testid="block"][data-status="${st}"]`).first();
      if ((await l.count()) === 0) continue;
      looks.set(
        st,
        await l.evaluate((el) => {
          const c = getComputedStyle(el);
          return [c.backgroundColor, c.backgroundImage, c.borderTopStyle, c.borderTopColor, c.opacity].join("|");
        }),
      );
    }
    expect(looks.size).toBeGreaterThanOrEqual(3);
    expect(new Set(looks.values()).size, JSON.stringify([...looks])).toBe(looks.size);
  });

  test("two overlapping runs on one day sit side by side with non-overlapping x ranges", async ({ page }) => {
    await open(page, WEEK, NOW);
    const week = runs.filter(inWeek);
    let pair: [Run, Run] | undefined;
    for (const a of week)
      for (const b of week) {
        if (a.id >= b.id || central(startOf(a)).date !== central(startOf(b)).date) continue;
        const aS = Date.parse(startOf(a)), bS = Date.parse(startOf(b));
        if (aS < endMs(b, schedules) - 60000 && bS < endMs(a, schedules) - 60000) pair ??= [a, b];
      }
    expect(pair, "fixture must hold two runs overlapping in time on one Central day").toBeDefined();
    const [a, b] = [await box(block(page, pair![0].id)), await box(block(page, pair![1].id))];
    const apart = a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1;
    expect(apart, `a=${JSON.stringify(a)} b=${JSON.stringify(b)}`).toBe(true);
  });

  test("clicking a block selects it", async ({ page }) => {
    await open(page, WEEK, NOW);
    expect((await state(page)).selectedRunId ?? null).toBeNull();
    const r = runs.filter(inWeek).find((x) => x.status === "succeeded") ?? runs.filter(inWeek)[0];
    await block(page, r.id).click();
    await expect.poll(async () => (await state(page)).selectedRunId).toBe(r.id);
    const f = runs.filter(inWeek).find((x) => x.status === "failed");
    if (f) {
      await block(page, f.id).click();
      await expect.poll(async () => (await state(page)).selectedRunId).toBe(f.id);
    }
  });

  test("prev, next and today move the week by seven days", async ({ page }) => {
    await open(page, WEEK, NOW);
    await page.getByTestId("next").click();
    await expect.poll(async () => (await state(page)).week.start).toBe("2026-12-21");
    await page.getByTestId("next").click();
    await expect.poll(async () => (await state(page)).week.start).toBe("2026-12-28");
    await page.getByTestId("prev").click();
    await expect.poll(async () => (await state(page)).week.start).toBe("2026-12-21");
    await page.getByTestId("prev").click();
    await page.getByTestId("prev").click();
    await expect.poll(async () => (await state(page)).week.start).toBe("2026-12-07");
    await page.getByTestId("today").click();
    await expect.poll(async () => (await state(page)).week.start).toBe(WEEK);
  });

  test("the now-line shows in the current week at the pinned time and not in other weeks", async ({ page }) => {
    await open(page, WEEK, NOW);
    const line = page.getByTestId("now-line");
    await expect(line).toHaveCount(1);
    const lb = await box(line);
    const want = await expectedTop(page, 9, 0);
    expect(Math.abs(lb.y - want)).toBeLessThanOrEqual(TOL + 2);
    await page.getByTestId("next").click();
    await expect.poll(async () => (await state(page)).week.start).toBe("2026-12-21");
    await expect(page.getByTestId("now-line")).toHaveCount(0);
    await page.getByTestId("today").click();
    await expect(page.getByTestId("now-line")).toHaveCount(1);
  });

  test("DST week: a recurring daily schedule keeps the same local row before and after 2027-03-14", async ({ page }) => {
    await open(page, DST_WEEK, DST_NOW);
    expect((await state(page)).week.start).toBe(DST_WEEK);
    const dst = runs.filter((r) => r.scheduleId && schedules.get(r.scheduleId)?.cron && central(startOf(r)).date >= "2027-03-08" && central(startOf(r)).date <= "2027-03-14");
    const bySchedule = new Map<string, Run[]>();
    for (const r of dst) bySchedule.set(r.scheduleId!, [...(bySchedule.get(r.scheduleId!) ?? []), r]);
    const sets = [...bySchedule.values()].filter(
      (g) => g.some((r) => central(startOf(r)).date < "2027-03-14") && g.some((r) => central(startOf(r)).date >= "2027-03-14"),
    );
    expect(sets.length, "fixture needs a cron schedule with runs on both sides of 2027-03-14").toBeGreaterThan(0);
    for (const g of sets) {
      const before = g.find((r) => central(startOf(r)).date < "2027-03-14")!;
      const after = g.find((r) => central(startOf(r)).date >= "2027-03-14")!;
      // the two runs are 1h apart in UTC on a 1-day cadence only if local time held: compare local clocks
      const cb = central(startOf(before)), ca = central(startOf(after));
      const bb = await box(block(page, before.id)), ba = await box(block(page, after.id));
      expect(Math.abs(bb.y - (await expectedTop(page, cb.hour, cb.minute)))).toBeLessThanOrEqual(TOL);
      expect(Math.abs(ba.y - (await expectedTop(page, ca.hour, ca.minute)))).toBeLessThanOrEqual(TOL);
      if (cb.hour === ca.hour && cb.minute === ca.minute) expect(Math.abs(bb.y - ba.y)).toBeLessThanOrEqual(TOL);
      // the UTC offset really changed between them (guards a fixture that cannot prove DST)
      const utcB = new Date(startOf(before)).getUTCHours(), utcA = new Date(startOf(after)).getUTCHours();
      expect(utcB).not.toBe(utcA);
    }
  });
});
