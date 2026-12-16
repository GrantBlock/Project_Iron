import { expect, test, type Page } from "@playwright/test";
import { createServer } from "node:net";
import { join } from "node:path";
import { createFakeLauncher, type FakeLauncher } from "../tests/fixtures/fake-launcher.mjs";
import { launch } from "./launch";

// S13 acceptance (Lydia, written before the code): the Project Iron builds section through the real IPC, the real
// launcher client and a real <webview> (`xvfb-run -a pnpm e2e:electron --trace off -g s13`). The browser spec
// e2e/s13-builds.spec.ts stands in an iframe and a fake door; the client's rules are in src/native/builds/*.test.ts.
//
// The fake launcher (tests/fixtures/fake-launcher.mjs, a small Node http server that implements
// tools/iron-demo/test/CONTRACT.md) has 3 apps: alpha (serves a REAL page on a free port while running), beta (web, but
// serves nothing: the status changes only) and gamma (web:false, with a note). It is reached through
// SHATTER_IRON_DEMO_URL (read only under SHATTER_E2E=1, which launch.ts sets). Contract: ../../tickets/S13-CONTRACT.md.

type St = { activeSession: string | null; sessions: { id: string; name: string }[]; tabs: { kind: string; title: string; sessionId: string | null }[]; builds: { online: boolean; apps: { name: string; status: string }[] } };
type W = {
  __shatter?: { state?: () => St };
  shatter?: { builds: { status(): Promise<{ online: boolean; apps: { name: string; port: number; status: string }[] }>; start(name: string): Promise<unknown>; stop(name: string): Promise<unknown> } };
};
const OFFLINE_TEXT = "Demo launcher is not running on this PC. Start it with node tools/iron-demo/launcher.mjs (see tools/iron-demo/README.md).";
const PAGE = `<!doctype html><title>S13 real page</title><h1 id="h">Alpha is served</h1>`;

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

let launcher: FakeLauncher;
let launcherUrl = "";
let alphaPort = 0;
test.beforeEach(async () => {
  alphaPort = await freePort();
  launcher = createFakeLauncher({
    apps: [
      { name: "alpha", port: alphaPort, path: "/demo/", version: "0.1.0", branch: "development", page: PAGE },
      { name: "beta", port: await freePort(), version: "0.2.0", branch: "development" },
      { name: "gamma", port: await freePort(), web: false, note: "no web build yet (desktop app only)" },
    ],
  });
  launcherUrl = `http://127.0.0.1:${await launcher.listen(0, "127.0.0.1")}`;
});
test.afterEach(async () => {
  await launcher.close().catch(() => undefined);
});

const settings = (h: string) => ({ mode: "host", port: 40000 + Math.floor(Math.random() * 20000), host: "", saveLocation: join(h, "sessions") });
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const section = (page: Page) => page.getByTestId("sidebar").getByRole("region", { name: "Project Iron builds", exact: true });
const row = (page: Page, name: string) => section(page).getByRole("list", { name: "Builds", exact: true }).getByRole("listitem").and(page.locator(`[data-app="${name}"]`));
const dot = (page: Page, name: string) => row(page, name).getByTestId("build-dot");
const btn = (page: Page, verb: string, name: string) => row(page, name).getByRole("button", { name: `${verb} ${name}`, exact: true });
const launcherCalls = () => launcher.requests.filter((r) => r.method === "POST").map((r) => `${r.method} ${r.url}`);

async function boot(env: Record<string, string> = { SHATTER_IRON_DEMO_URL: launcherUrl }) {
  const l = await launch({ isolateHome: true, env, settings });
  const page = await l.app.firstWindow();
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
  return { ...l, page };
}

test("main uses the test launcher URL only under SHATTER_E2E=1; 3 apps give 3 rows through the real IPC", async () => {
  const { app, page, close } = await boot();
  try {
    expect(await app.evaluate(() => (globalThis as unknown as { __shatterMain: { buildsBase: string | null } }).__shatterMain.buildsBase)).toBe(launcherUrl);
    await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 8000 });
    const items = section(page).getByRole("list", { name: "Builds", exact: true }).getByRole("listitem");
    await expect(items).toHaveCount(3);
    await expect(row(page, "alpha")).toContainText("0.1.0");
    await expect(row(page, "alpha")).toContainText("development");
    await expect(dot(page, "alpha")).toHaveAttribute("data-tone", "red");
    await expect(row(page, "gamma").getByTestId("build-note")).toHaveText("no web build yet (desktop app only)");
    await expect(row(page, "gamma").getByRole("button")).toHaveCount(0);
    // the bridge answers like the launcher
    const s = await page.evaluate(() => (window as unknown as W).shatter!.builds.status());
    expect(s.online).toBe(true);
    expect(s.apps.map((a) => a.name)).toEqual(["alpha", "beta", "gamma"]);
    // the page is not given any other way to reach a host: only names go over IPC
    expect(launcher.requests.every((r) => r.method === "GET" && r.url === "/status")).toBe(true);
  } finally {
    await close();
  }
});

test("Start turns the row green, Open shows the real page in a <webview>, Stop turns it red within 5 s and closes nothing else", async () => {
  const { page, close } = await boot();
  try {
    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    await expect.poll(async () => (await state(page)).sessions.length).toBe(2);
    await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 8000 });

    await btn(page, "Start", "alpha").click();
    await expect(dot(page, "alpha")).toHaveAttribute("data-state", "running", { timeout: 10_000 });
    await expect(dot(page, "alpha")).toHaveAttribute("data-tone", "green");
    await btn(page, "Start", "beta").click();
    await expect(dot(page, "beta")).toHaveAttribute("data-state", "running", { timeout: 10_000 });
    expect(launcherCalls()).toEqual(["POST /apps/alpha/start", "POST /apps/beta/start"]);

    await btn(page, "Open", "alpha").click();
    const view = page.getByTestId("web-view");
    await expect(view).toHaveAttribute("src", `http://localhost:${alphaPort}/demo/`);
    expect(await view.evaluate((el) => el.tagName.toLowerCase())).toBe("webview");
    await expect(view).toHaveAttribute("partition", "shatter-web");
    await expect(page.locator("iframe:not(webview iframe)")).toHaveCount(0);
    await expect.poll(() => view.evaluate((el) => (el as unknown as { isLoading(): boolean }).isLoading()), { timeout: 10_000 }).toBe(false);
    expect(await view.evaluate((el) => (el as unknown as { executeJavaScript(c: string): Promise<string> }).executeJavaScript("document.title"))).toBe("S13 real page");
    await expect(page.getByTestId("view-only-overlay")).toBeVisible();

    const before = await state(page);
    const t0 = Date.now();
    await btn(page, "Stop", "alpha").click();
    await expect(dot(page, "alpha")).toHaveAttribute("data-tone", "red", { timeout: 5000 });
    expect(Date.now() - t0).toBeLessThan(5500);
    expect(launcherCalls().slice(-1)[0]).toBe("POST /apps/alpha/stop");
    // closes nothing else
    await expect(page.locator("webview")).toHaveCount(1);
    await expect(page.getByTestId("web-view")).toHaveAttribute("src", `http://localhost:${alphaPort}/demo/`);
    const after = await state(page);
    expect(after.tabs).toEqual(before.tabs);
    expect(after.sessions).toEqual(before.sessions);
    expect(after.activeSession).toBe(before.activeSession);
    await expect(dot(page, "beta")).toHaveAttribute("data-state", "running");
  } finally {
    await close();
  }
});

test("Open with no session in front creates the session 'Project Iron demos'", async () => {
  const { page, close } = await boot();
  try {
    expect((await state(page)).sessions).toHaveLength(0);
    await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 8000 });
    await btn(page, "Start", "alpha").click();
    await expect(dot(page, "alpha")).toHaveAttribute("data-state", "running", { timeout: 10_000 });
    await btn(page, "Open", "alpha").click();
    await expect.poll(async () => (await state(page)).sessions.map((s) => s.name)).toEqual(["Project Iron demos"]);
    const s = await state(page);
    expect(s.activeSession).toBe(s.sessions[0].id);
    await expect(page.getByTestId("web-view")).toHaveAttribute("src", `http://localhost:${alphaPort}/demo/`);
    await expect.poll(() => page.getByTestId("web-view").evaluate((el) => (el as unknown as { getTitle(): string }).getTitle()), { timeout: 10_000 }).toBe("S13 real page");
  } finally {
    await close();
  }
});

test("main refuses a name the launcher did not list; no request reaches the launcher", async () => {
  const { page, close } = await boot();
  try {
    await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 8000 });
    const err = await page.evaluate(async () => {
      try {
        await (window as unknown as W).shatter!.builds.start("nope");
        return "";
      } catch (e) {
        return (e as Error).message;
      }
    });
    expect(err).toMatch(/unknown app/i);
    const err2 = await page.evaluate(async () => {
      try {
        await (window as unknown as W).shatter!.builds.stop("../status");
        return "";
      } catch (e) {
        return (e as Error).message;
      }
    });
    expect(err2).toMatch(/unknown app/i);
    expect(launcherCalls()).toEqual([]);
  } finally {
    await close();
  }
});

test("launcher stopped: the offline message; started again: the rows return", async () => {
  const { page, close } = await boot();
  try {
    await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 8000 });
    const port = Number(new URL(launcherUrl).port);
    await launcher.close();
    await expect(section(page)).toHaveAttribute("data-state", "offline", { timeout: 8000 });
    const text = (await section(page).getByRole("status").innerText()).replaceAll("`", "").replace(/\s+/g, " ").trim();
    expect(text).toBe(OFFLINE_TEXT);
    await expect(section(page).getByRole("list", { name: "Builds", exact: true })).toHaveCount(0);
    expect((await state(page)).builds.online).toBe(false);

    // the same port again: the section finds the launcher without a restart
    launcher = createFakeLauncher({ apps: [{ name: "alpha", port: alphaPort, page: PAGE }] });
    await launcher.listen(port, "127.0.0.1");
    await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 8000 });
    await expect(section(page).getByRole("list", { name: "Builds", exact: true }).getByRole("listitem")).toHaveCount(1);
  } finally {
    await close();
  }
});

test("a SHATTER_IRON_DEMO_URL that is not loopback is refused: base null, offline, the launcher is never asked", async () => {
  const { app, page, close } = await boot({ SHATTER_IRON_DEMO_URL: "http://192.0.2.7:4400" });
  try {
    expect(await app.evaluate(() => (globalThis as unknown as { __shatterMain: { buildsBase: string | null } }).__shatterMain.buildsBase)).toBeNull();
    await expect(section(page)).toHaveAttribute("data-state", "offline", { timeout: 8000 });
    expect(launcher.requests).toEqual([]);
  } finally {
    await close();
  }
});
