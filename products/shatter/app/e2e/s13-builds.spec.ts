import { expect, test, type Page } from "@playwright/test";

// S13 acceptance (Lydia, written before the app): the "Project Iron builds" section in the browser build (`pnpm e2e`),
// desktop 1440 × 900 and phone 390 × 844. The real IPC, the real launcher client and the real <webview> are checked in
// e2e-electron/s13-builds.spec.ts; the client and the panel in src/native/builds/*.test.ts and src/shell/BuildsPanel.test.tsx.
// Selectors, the `?fake` door and the hook are defined in ../../tickets/S13-CONTRACT.md (read it first).
//
// Summary of the door (dev build, `?fake` only): window.__shatterFake.builds = { online, apps, startDelayMs, stopDelayMs,
// calls: { op, name? }[], set(patch) } with 3 default apps: hoard (4401, /hoard/, web), collide (4402, /, web),
// netting (4403, web:false, note "no web build yet (desktop app only)"). Open shows T7's <iframe> stand-in, which this
// test answers with page.route.

type St = {
  activeSession: string | null;
  sessions: { id: string; name: string }[];
  tabs: { kind: string; title: string; sessionId: string | null }[];
  builds: { online: boolean; apps: { name: string; status: string; running: boolean; web: boolean }[] };
};
type Fake = { online: boolean; calls: { op: string; name?: string }[]; startDelayMs: number; stopDelayMs: number; set(p: Record<string, unknown>): void };
type W = { __shatter?: { state?: () => St }; __shatterFake?: { builds?: Fake } };

const OFFLINE_TEXT = "Demo launcher is not running on this PC. Start it with node tools/iron-demo/launcher.mjs (see tools/iron-demo/README.md).";
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const calls = (page: Page) => page.evaluate(() => (window as unknown as W).__shatterFake!.builds!.calls.map((c) => ({ ...c })));
const setFake = (page: Page, patch: Record<string, unknown>) => page.evaluate((p) => (window as unknown as W).__shatterFake!.builds!.set(p), patch);
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const section = (page: Page) => page.getByTestId("sidebar").getByRole("region", { name: "Project Iron builds", exact: true });
const row = (page: Page, name: string) => section(page).getByRole("list", { name: "Builds", exact: true }).getByRole("listitem").and(page.locator(`[data-app="${name}"]`));
const dot = (page: Page, name: string) => row(page, name).getByTestId("build-dot");
const btn = (page: Page, verb: string, name: string) => row(page, name).getByRole("button", { name: `${verb} ${name}`, exact: true });

async function showLeft(page: Page) {
  if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
}
async function boot(page: Page) {
  await page.route("http://localhost:4401/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fake hoard</title><h1>Fake hoard app page</h1>" }));
  await page.route("http://localhost:4402/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fake collide</title><h1>Fake collide app page</h1>" }));
  await page.goto("/?fake");
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function" && !!(window as unknown as W).__shatterFake?.builds);
  await showLeft(page);
  await expect(section(page)).toBeVisible();
}
async function newSession(page: Page) {
  await showLeft(page);
  const before = (await state(page)).sessions.length;
  await sessionsAside(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before + 1);
}
async function startAndWait(page: Page, name: string) {
  await showLeft(page);
  await btn(page, "Start", name).click();
  await expect(dot(page, name)).toHaveAttribute("data-state", "running", { timeout: 8000 });
}

for (const [label, size] of [["desktop 1440 × 900", { width: 1440, height: 900 }], ["phone 390 × 844", { width: 390, height: 844 }]] as const) {
  test.describe(label, () => {
    test.use({ viewport: size });

    test("3 apps from the launcher give 3 rows with name, version, branch; dots are red; web:false shows its note, no buttons", async ({ page }) => {
      await boot(page);
      await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 6000 });
      await expect(section(page).getByRole("heading", { name: "Project Iron builds" })).toBeVisible();
      const items = section(page).getByRole("list", { name: "Builds", exact: true }).getByRole("listitem");
      await expect(items).toHaveCount(3);
      await expect(items.evaluateAll((els) => els.map((e) => e.getAttribute("data-app")))).resolves.toEqual(["hoard", "collide", "netting"]);
      await expect(row(page, "hoard")).toContainText("0.1.0");
      await expect(row(page, "hoard")).toContainText("development");
      await expect(row(page, "collide")).toContainText("0.2.0");
      for (const n of ["hoard", "collide", "netting"]) {
        await expect(dot(page, n)).toHaveAttribute("data-state", "stopped");
        await expect(dot(page, n)).toHaveAttribute("data-tone", "red");
      }
      await expect(btn(page, "Start", "hoard")).toBeEnabled();
      await expect(btn(page, "Stop", "hoard")).toBeDisabled();
      await expect(btn(page, "Open", "hoard")).toBeDisabled();
      await expect(row(page, "netting").getByTestId("build-note")).toHaveText("no web build yet (desktop app only)");
      await expect(row(page, "netting").getByRole("button")).toHaveCount(0);
      expect((await state(page)).builds).toEqual({
        online: true,
        apps: [
          { name: "hoard", status: "stopped", running: false, web: true },
          { name: "collide", status: "stopped", running: false, web: true },
          { name: "netting", status: "stopped", running: false, web: false },
        ],
      });
    });

    test("Start goes through the launcher: amber while building and starting, green when running; Open then becomes enabled", async ({ page }) => {
      await boot(page);
      await setFake(page, { startDelayMs: 1500 });
      await btn(page, "Start", "hoard").click();
      await expect(dot(page, "hoard")).toHaveAttribute("data-tone", "amber", { timeout: 2000 });
      await expect(btn(page, "Open", "hoard")).toBeDisabled();
      await expect(btn(page, "Stop", "hoard")).toBeEnabled();
      await expect(dot(page, "hoard")).toHaveAttribute("data-state", "running", { timeout: 8000 });
      await expect(dot(page, "hoard")).toHaveAttribute("data-tone", "green");
      await expect(btn(page, "Open", "hoard")).toBeEnabled();
      await expect(btn(page, "Start", "hoard")).toBeDisabled();
      expect((await calls(page)).filter((c) => c.op === "start")).toEqual([{ op: "start", name: "hoard" }]);
      // the other rows did not change
      await expect(dot(page, "collide")).toHaveAttribute("data-state", "stopped");
    });

    test("Open shows the app's page in a web view in the session in front", async ({ page }) => {
      await boot(page);
      await newSession(page);
      const before = await state(page);
      await startAndWait(page, "hoard");
      await btn(page, "Open", "hoard").click();
      const view = page.getByRole("region", { name: "Viewing area", exact: true }).getByTestId("web-view");
      await expect(view).toHaveAttribute("src", "http://localhost:4401/hoard/");
      await expect(page.frameLocator('[data-testid="web-view"]').getByRole("heading", { name: "Fake hoard app page" })).toBeVisible();
      await expect(page.getByTestId("view-only-overlay")).toBeVisible();
      const after = await state(page);
      expect(after.activeSession).toBe(before.activeSession);
      expect(after.sessions).toHaveLength(before.sessions.length);
    });

    test("Open with no session in front creates the session 'Project Iron demos' and reuses it the next time", async ({ page }) => {
      await boot(page);
      expect((await state(page)).sessions).toHaveLength(0);
      await startAndWait(page, "hoard");
      await btn(page, "Open", "hoard").click();
      await expect.poll(async () => (await state(page)).sessions.map((s) => s.name)).toEqual(["Project Iron demos"]);
      const s1 = await state(page);
      expect(s1.activeSession).toBe(s1.sessions[0].id);
      await expect(page.getByTestId("web-view")).toHaveAttribute("src", "http://localhost:4401/hoard/");

      // Settings in front (no session): Open again reuses the same session
      await showLeft(page);
      await page.getByRole("button", { name: "Settings", exact: true }).first().click();
      await expect.poll(async () => (await state(page)).activeSession).toBeNull();
      await startAndWait(page, "collide");
      await btn(page, "Open", "collide").click();
      await expect(page.getByTestId("web-view")).toHaveAttribute("src", "http://localhost:4402/", { timeout: 5000 });
      const s2 = await state(page);
      expect(s2.sessions.map((s) => s.name)).toEqual(["Project Iron demos"]);
      expect(s2.activeSession).toBe(s1.sessions[0].id);
    });

    test("Stop turns the row red within 5 s and closes nothing else", async ({ page }) => {
      await boot(page);
      await newSession(page);
      await newSession(page); // a second session: its tab stays untouched
      await startAndWait(page, "hoard");
      await startAndWait(page, "collide");
      await btn(page, "Open", "hoard").click();
      await expect(page.getByTestId("web-view")).toHaveAttribute("src", "http://localhost:4401/hoard/");
      const tabsBefore = (await state(page)).tabs;
      const sessionsBefore = (await state(page)).sessions;

      const t0 = Date.now();
      await btn(page, "Stop", "hoard").click();
      await expect(dot(page, "hoard")).toHaveAttribute("data-tone", "red", { timeout: 5000 });
      await expect(dot(page, "hoard")).toHaveAttribute("data-state", "stopped");
      expect(Date.now() - t0).toBeLessThan(5500);
      expect((await calls(page)).filter((c) => c.op === "stop")).toEqual([{ op: "stop", name: "hoard" }]);
      await expect(btn(page, "Open", "hoard")).toBeDisabled();
      await expect(btn(page, "Start", "hoard")).toBeEnabled();

      // nothing else closed or changed: the app's view stays, the tabs and sessions are the same, the other row still runs
      await expect(page.getByTestId("web-view")).toHaveAttribute("src", "http://localhost:4401/hoard/");
      const after = await state(page);
      expect(after.tabs).toEqual(tabsBefore);
      expect(after.sessions).toEqual(sessionsBefore);
      await expect(dot(page, "collide")).toHaveAttribute("data-state", "running");
      await expect(dot(page, "collide")).toHaveAttribute("data-tone", "green");
    });

    test("launcher offline: the message, no rows; back online: the rows return", async ({ page }) => {
      await boot(page);
      await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 6000 });
      await setFake(page, { online: false });
      await expect(section(page)).toHaveAttribute("data-state", "offline", { timeout: 6000 });
      const text = (await section(page).getByRole("status").innerText()).replaceAll("`", "").replace(/\s+/g, " ").trim();
      expect(text).toBe(OFFLINE_TEXT);
      await expect(section(page).getByRole("list", { name: "Builds", exact: true })).toHaveCount(0);
      expect((await state(page)).builds.online).toBe(false);
      await setFake(page, { online: true });
      await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 6000 });
      await expect(section(page).getByRole("list", { name: "Builds", exact: true }).getByRole("listitem")).toHaveCount(3);
    });

    test("the section polls: a change at the launcher shows within a few seconds without a click", async ({ page }) => {
      await boot(page);
      await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 6000 });
      const n = (await calls(page)).filter((c) => c.op === "status").length;
      await expect.poll(async () => (await calls(page)).filter((c) => c.op === "status").length, { timeout: 7000 }).toBeGreaterThan(n + 1);
    });
  });
}

test("outside a dev build with ?fake there is no door", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
  expect(await page.evaluate(() => !!(window as unknown as W).__shatterFake?.builds)).toBe(false);
  // no backend: the section is there, offline
  await showLeft(page);
  await expect(section(page)).toHaveAttribute("data-state", "offline");
});
