// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// B07 acceptance (Lydia, written before the app): run detail panel against the fake server.
// Names, query params and hook fields are in CONTRACT-B07.md. Runs are picked by property.

const FAKE = process.env.BURST_FAKE_URL ?? "";
const TZ = "America/Chicago";
const WEEK = "2026-12-14";
const NOW = "2026-12-16T15:00:00Z";
const REPO = /^https:\/\/github\.com\/grantblock\/project_iron(\/|$)/i;

type Out = { joltPath: string };
type Run = {
  id: string; scheduleId?: string; agentId: string; deviceId: string; status: string; trigger: string;
  plannedStart?: string; startedAt?: string; endedAt?: string; durationMs?: number;
  summary?: string; sessionRef?: string; outputs: Out[];
  links?: { issue?: string; pullRequest?: string; branch?: string };
};
type Agent = { id: string; name: string; kind: string; role?: string };
type Device = { id: string; name: string };
type Schedule = { id: string; type: string; cron?: string };
type Hooked = { __burst?: { state?: () => any } };
type Call = { path: string; body: any };

test.use({ viewport: { width: 1440, height: 1000 } });

async function api<T>(request: APIRequestContext, path: string): Promise<T> {
  const res = await request.get(`${FAKE}${path}`, { headers: { Authorization: "Bearer test-token" } });
  expect(res.ok(), `${path} -> ${res.status()}`).toBeTruthy();
  return (await res.json()) as T;
}
async function calls(request: APIRequestContext): Promise<Call[]> {
  const res = await request.get(`${FAKE}/__test/calls`);
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as Call[]).map((c) => ({ ...c, body: typeof c.body === "string" ? safeJson(c.body) : c.body }));
}
function safeJson(s: string) { try { return JSON.parse(s); } catch { return s; } }

const startOf = (r: Run) => (r.startedAt ?? r.plannedStart)!;
function central(iso: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}
/** "4:44" style, hour without a leading zero, 12 or 24 hour clock accepted. */
function clockRegex(iso: string) {
  const c = central(iso);
  const h12 = c.hour % 12 === 0 ? 12 : c.hour % 12;
  const mm = String(c.minute).padStart(2, "0");
  return new RegExp(`\\b(0?${h12}|${c.hour}):${mm}\\b`);
}
const inWeek = (r: Run) => { const d = central(startOf(r)).date; return d >= "2026-12-14" && d <= "2026-12-20"; };

let runs: Run[]; let agents: Map<string, Agent>; let devices: Map<string, Device>; let schedules: Map<string, Schedule>;

test.beforeEach(async ({ request }) => {
  expect(FAKE, "BURST_FAKE_URL must be set").not.toBe("");
  await request.post(`${FAKE}/__test/reset`);
  runs = await api<Run[]>(request, "/api/runs");
  agents = new Map((await api<Agent[]>(request, "/api/agents")).map((a) => [a.id, a]));
  devices = new Map((await api<Device[]>(request, "/api/devices")).map((d) => [d.id, d]));
  schedules = new Map((await api<Schedule[]>(request, "/api/schedules")).map((s) => [s.id, s]));
});

async function select(page: Page, r: Run) {
  await page.goto(`/?week=${WEEK}&now=${encodeURIComponent(NOW)}`);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
  await page.locator(`[data-testid="block"][data-run-id="${r.id}"]`).click();
  await expect(page.getByTestId("run-detail")).toBeVisible();
}
const failedIron = () =>
  runs.filter((r) => r.status === "failed" && inWeek(r) && agents.get(r.agentId)?.kind === "iron");
/** The richest failed iron run of the week: schedule, outputs, session and links if the fixture has one. */
function pickFailed(): Run {
  const score = (r: Run) => (r.scheduleId ? 1 : 0) + (r.outputs.length ? 1 : 0) + (r.sessionRef ? 1 : 0) + (r.links && Object.keys(r.links).length ? 1 : 0) + (r.summary ? 1 : 0);
  const c = failedIron().sort((a, b) => score(b) - score(a));
  expect(c.length, "fixture needs a failed iron run in 2026-12-14..20").toBeGreaterThan(0);
  return c[0];
}

test.describe("B07 run detail", () => {
  test("shows agent, status chip, planned vs actual, duration, device, trigger", async ({ page }) => {
    const r = pickFailed();
    await select(page, r);
    const d = page.getByTestId("run-detail");
    await expect(page.getByTestId("detail-agent")).toContainText(agents.get(r.agentId)!.name);
    const chip = page.getByTestId("detail-status");
    await expect(chip).toHaveAttribute("data-status", "failed");
    await expect(chip).toContainText(/failed/i);
    if (r.plannedStart) await expect(page.getByTestId("detail-planned")).toHaveText(clockRegex(r.plannedStart));
    if (r.startedAt) await expect(page.getByTestId("detail-actual")).toHaveText(clockRegex(r.startedAt));
    const ms = r.durationMs ?? (r.endedAt && r.startedAt ? Date.parse(r.endedAt) - Date.parse(r.startedAt) : undefined);
    if (ms !== undefined) {
      const min = ms / 60000;
      const cand = [Math.floor(min), Math.round(min)];
      const texts = cand.map((m) => (m >= 60 ? `${Math.floor(m / 60)}h` : `${m}m`));
      const got = (await page.getByTestId("detail-duration").innerText()).replace(/\s+/g, " ");
      expect(texts.some((t) => got.includes(t)), `duration "${got}" should contain one of ${texts}`).toBe(true);
    }
    await expect(page.getByTestId("detail-device")).toContainText(devices.get(r.deviceId)!.name);
    await expect(page.getByTestId("detail-trigger")).toContainText(new RegExp(r.trigger, "i"));
    await expect(d).toContainText(agents.get(r.agentId)!.name);
  });

  test("selected state follows the block", async ({ page }) => {
    const r = pickFailed();
    await select(page, r);
    expect((await page.evaluate(() => (window as unknown as Hooked).__burst!.state!())).selectedRunId).toBe(r.id);
  });

  test("schedule in words and exactly 5 next occurrences", async ({ page }) => {
    const r = pickFailed();
    const sch = schedules.get(r.scheduleId ?? "");
    expect(sch, "failed run needs a schedule").toBeDefined();
    await select(page, r);
    const words = (await page.getByTestId("detail-schedule").innerText()).trim();
    expect(words.length).toBeGreaterThan(3);
    if (sch!.type === "recurring") expect(words).toMatch(/daily|weekly|every|monday|tuesday|wednesday|thursday|friday|saturday|sunday/i);
    if (sch!.type === "recurring") expect(words).toMatch(/central/i);
    await expect(page.locator('[data-testid="detail-next"] li')).toHaveCount(5);
    const items = await page.locator('[data-testid="detail-next"] li').allInnerTexts();
    expect(new Set(items.map((s) => s.trim())).size).toBe(5);
  });

  test("log tail lines are shown (last lines of GET /api/runs/:id/log?tail=200)", async ({ page, request }) => {
    const r = pickFailed();
    const res = await request.get(`${FAKE}/api/runs/${r.id}/log?tail=200`, { headers: { Authorization: "Bearer test-token" } });
    const lines = (await res.text()).split("\n").map((l) => l.trimEnd()).filter(Boolean);
    expect(lines.length, "fixture failed run needs log lines").toBeGreaterThan(0);
    await select(page, r);
    const log = page.getByTestId("detail-log");
    await expect(log).toContainText(lines[lines.length - 1]);
    for (const l of lines.slice(-3)) await expect(log).toContainText(l);
  });

  test("outputs list each Jolt file with an Open in Jolt control and one recorded call per click", async ({ page, request }) => {
    const r = failedIron().find((x) => x.outputs.length > 0) ?? runs.find((x) => inWeek(x) && x.outputs.length > 0);
    expect(r, "fixture needs a run in the week with outputs").toBeDefined();
    await select(page, r!);
    const items = page.getByTestId("detail-output");
    await expect(items).toHaveCount(r!.outputs.length);
    for (let i = 0; i < r!.outputs.length; i++) {
      await expect(items.nth(i)).toContainText("Open in Jolt");
      await expect(items.nth(i)).toContainText(r!.outputs[i].joltPath.split("/").pop()!);
    }
    expect(await calls(request)).toEqual([]);
    await items.first().getByText("Open in Jolt").click();
    await expect.poll(async () => (await calls(request)).length).toBe(1);
    await page.waitForTimeout(300);
    const c = await calls(request);
    expect(c).toHaveLength(1);
    expect(c[0].path).toBe("/api/integrations/jolt/open");
    expect(c[0].body).toMatchObject({ joltPath: r!.outputs[0].joltPath });
  });

  test("Open in Shatter records exactly one call with the sessionRef", async ({ page, request }) => {
    const r = failedIron().find((x) => x.sessionRef) ?? runs.find((x) => inWeek(x) && x.sessionRef);
    expect(r, "fixture needs a run in the week with a sessionRef").toBeDefined();
    await select(page, r!);
    expect(await calls(request)).toEqual([]);
    await page.getByTestId("open-shatter").click();
    await expect.poll(async () => (await calls(request)).length).toBe(1);
    await page.waitForTimeout(300);
    const c = await calls(request);
    expect(c).toHaveLength(1);
    expect(c[0].path).toBe("/api/integrations/shatter/open");
    expect(c[0].body).toMatchObject({ sessionRef: r!.sessionRef });
  });

  test("Send to Distill records exactly one call with the run id and a summary", async ({ page, request }) => {
    const r = pickFailed();
    await select(page, r);
    await expect(page.getByTestId("detail-summary")).toBeVisible();
    expect(await calls(request)).toEqual([]);
    await page.getByTestId("send-distill").click();
    await expect.poll(async () => (await calls(request)).length).toBe(1);
    await page.waitForTimeout(300);
    const c = await calls(request);
    expect(c).toHaveLength(1);
    expect(c[0].path).toBe("/api/integrations/distill/append");
    expect(c[0].body.runId).toBe(r.id);
    expect(typeof c[0].body.summary).toBe("string");
    expect(c[0].body.summary.length).toBeGreaterThan(0);
    if (r.summary) expect(c[0].body.summary).toContain(r.summary);
  });

  test("an iron run shows GitHub links, all to grantblock/project_iron", async ({ page }) => {
    const r = failedIron().find((x) => x.links && Object.keys(x.links).length > 0) ?? runs.find((x) => inWeek(x) && agents.get(x.agentId)?.kind === "iron" && x.links && Object.keys(x.links).length > 0);
    expect(r, "fixture needs an iron run with links").toBeDefined();
    await select(page, r!);
    const links = page.locator('[data-testid="detail-github"] a');
    await expect(links).toHaveCount(Object.values(r!.links!).filter(Boolean).length);
    for (const h of await links.evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""))) expect(h).toMatch(REPO);
    // no other github link anywhere in the panel
    const all = await page.locator('[data-testid="run-detail"] a[href*="github.com"]').evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
    for (const h of all) expect(h).toMatch(REPO);
  });

  test("a non-iron run shows no GitHub links", async ({ page }) => {
    const r = runs.find((x) => inWeek(x) && agents.get(x.agentId) && agents.get(x.agentId)!.kind !== "iron");
    expect(r, "fixture needs a non-iron run in the week").toBeDefined();
    await select(page, r!);
    await expect(page.locator('[data-testid="detail-github"] a')).toHaveCount(0);
    await expect(page.locator('[data-testid="run-detail"] a[href*="github.com"]')).toHaveCount(0);
  });
});
