import { expect, test, type Page } from "@playwright/test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFakeLauncher, type FakeLauncher } from "../tests/fixtures/fake-launcher.mjs";
import { launch } from "./launch";

// S16 acceptance (Lydia, written before the code): Frag on demo tabs, in the real Electron app
// (`xvfb-run -a pnpm e2e:electron --trace off -g s16`). Contract: ../../tickets/S16-CONTRACT.md. Browser build: no spec, because the Frag sidebar
// exists only with window.fragHost (the desktop app); e2e/t5-clipboard.spec.ts even checks that the browser sidebar has no Frag.
//
// Two fake apps from S13's fake launcher (tests/fixtures/fake-launcher.mjs), each serving a real page on its own port:
// `hoard` at /hoard/ and `frag` at /. Opened with the Builds panel's Open button (the S13 flow). Frag's engine is the same fake claude as
// e2e-electron/frag.spec.ts (FRAG_CLAUDE_BIN; no real claude is ever run), so the capture path is the one frag.spec.ts uses.
// Stale view: unchanged T8b rule, covered by e2e-electron/frag.spec.ts and FragAdapter.s16.test.tsx (the launcher's Stop does not stall a loaded page).
// What an answer in the right thread means here: each question is a unique text; a thread "contains" it only if it is that app's thread.

const FAKE_CLAUDE = fileURLToPath(new URL("../../../frag/app/e2e-electron/fixtures/fake-claude.mjs", import.meta.url));
const ANSWER = "Fake Claude: the shot shows the Frag window.";

type FragHook = { threadKey: string | null; label: string | null; threads: string[] };
type St = { activeSession: string | null; sessions: { id: string; name: string }[]; tabs: { kind: string; title: string; sessionId: string | null }[]; frag?: FragHook; viewer: { frame: string } };
type W = { __shatter?: { state?: () => St } };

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
let hoardPort = 0;
let fragPort = 0;
const keyHoard = () => `http://localhost:${hoardPort}/hoard`;
const keyFrag = () => `http://localhost:${fragPort}`;
test.beforeEach(async () => {
  hoardPort = await freePort();
  fragPort = await freePort();
  launcher = createFakeLauncher({
    apps: [
      { name: "hoard", port: hoardPort, path: "/hoard/", version: "0.1.0", branch: "development", page: `<!doctype html><title>Hoard page</title><body style="margin:0;background:#1e6b52"><h1 style="color:#fff">Hoard</h1></body>` },
      { name: "frag", port: fragPort, path: "/", version: "0.1.0", branch: "development", page: `<!doctype html><title>Frag page</title><body style="margin:0;background:#d9822b"><h1 style="color:#fff">Frag</h1></body>` },
    ],
  });
  launcherUrl = `http://127.0.0.1:${await launcher.listen(0, "127.0.0.1")}`;
});
test.afterEach(async () => {
  await launcher.close().catch(() => undefined);
});

const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const frag = async (page: Page) => (await state(page)).frag;
const section = (page: Page) => page.getByTestId("sidebar").getByRole("region", { name: "Project Iron builds", exact: true });
const row = (page: Page, name: string) => section(page).getByRole("list", { name: "Builds", exact: true }).getByRole("listitem").and(page.locator(`[data-app="${name}"]`));
const btn = (page: Page, verb: string, name: string) => row(page, name).getByRole("button", { name: `${verb} ${name}`, exact: true });
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Clipboard" });
const thread = (page: Page) => sidebar(page).getByTestId("frag-thread");
const captures = (userData: string) => {
  const dir = join(userData, "Frag", "Local", "captures");
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".png")).sort() : [];
};
const pngSize = (file: Buffer) => ({ width: file.readUInt32BE(16), height: file.readUInt32BE(20) });

async function boot() {
  const l = await launch({
    isolateHome: true,
    env: { FRAG_CLAUDE_BIN: FAKE_CLAUDE, SHATTER_IRON_DEMO_URL: launcherUrl },
    settings: (h) => ({ mode: "host", port: 40000 + Math.floor(Math.random() * 20000), host: "", saveLocation: join(h, "sessions") }),
  });
  const page = await l.app.firstWindow();
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
  await page.waitForFunction(() => typeof (window as unknown as { fragHost?: unknown }).fragHost === "object");
  await expect(section(page)).toHaveAttribute("data-state", "online", { timeout: 8000 });
  for (const name of ["hoard", "frag"]) {
    await btn(page, "Start", name).click();
    await expect(row(page, name).getByTestId("build-dot")).toHaveAttribute("data-state", "running", { timeout: 10_000 });
  }
  return { ...l, page };
}
async function newSession(page: Page) {
  const n = (await state(page)).sessions.length;
  await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(n + 1);
}
async function openApp(page: Page, name: string, port: number) {
  await btn(page, "Open", name).click();
  const view = page.getByTestId("web-view");
  await expect(view).toHaveAttribute("src", new RegExp(`^http://localhost:${port}/`));
  await expect.poll(() => view.evaluate((el) => (el as unknown as { isLoading(): boolean }).isLoading()), { timeout: 15_000 }).toBe(false);
}
async function ask(page: Page, text: string, answers: number) {
  const composer = page.getByTestId("frag-composer");
  await composer.getByRole("textbox", { name: "Message" }).fill(text);
  await composer.getByRole("button", { name: "Send" }).click();
  await expect(thread(page).getByText(ANSWER)).toHaveCount(answers, { timeout: 20_000 });
  await expect(thread(page)).toContainText(text);
}

test("Hoard and Frag in two session tabs: a shot of each lands in its own thread; switching tabs switches the thread", async () => {
  const { page, userData, close } = await boot();
  try {
    // Hoard, in the first session.
    await newSession(page);
    await openApp(page, "hoard", hoardPort);
    await expect.poll(async () => (await frag(page))?.threadKey).toBe(keyHoard());
    expect((await frag(page))!.label).toBe("Shatter · hoard");
    await ask(page, "Q-hoard-1", 1);
    await expect(thread(page).getByTestId("msg-shot")).toContainText("Shatter · hoard");
    expect(captures(userData)).toHaveLength(1);

    // Frag, in a second session: a thread of its own, empty.
    await newSession(page);
    await expect(thread(page)).not.toContainText("Q-hoard-1");
    await openApp(page, "frag", fragPort);
    await expect.poll(async () => (await frag(page))?.threadKey).toBe(keyFrag());
    expect((await frag(page))!.label).toBe("Shatter · frag");
    await expect(thread(page).getByText(ANSWER)).toHaveCount(0);
    await expect(thread(page)).not.toContainText("Q-hoard-1");
    await ask(page, "Q-frag-1", 1);
    await expect(thread(page).getByTestId("msg-shot")).toContainText("Shatter · frag");
    expect(captures(userData)).toHaveLength(2);
    expect([...(await frag(page))!.threads].sort()).toEqual([keyFrag(), keyHoard()].sort());

    // Switching tabs switches the thread (and the key), both ways, as often as asked.
    const tabs = page.getByRole("tablist").getByRole("tab");
    for (let round = 0; round < 2; round++) {
      await tabs.first().click();
      await expect(thread(page)).toContainText("Q-hoard-1");
      await expect(thread(page)).not.toContainText("Q-frag-1");
      expect((await frag(page))!.threadKey).toBe(keyHoard());
      await tabs.nth(1).click();
      await expect(thread(page)).toContainText("Q-frag-1");
      await expect(thread(page)).not.toContainText("Q-hoard-1");
      expect((await frag(page))!.threadKey).toBe(keyFrag());
    }

    // A second question in Hoard's tab goes to Hoard's thread, with the capture of Hoard's tab: three shots in all.
    await tabs.first().click();
    await ask(page, "Q-hoard-2", 2);
    await expect(thread(page)).toContainText("Q-hoard-1");
    await expect(thread(page).getByTestId("msg-shot")).toHaveCount(2);
    expect(captures(userData)).toHaveLength(3);
    await tabs.nth(1).click();
    await expect(thread(page)).not.toContainText("Q-hoard-2");
    await expect(thread(page).getByTestId("msg-shot")).toHaveCount(1);
  } finally {
    await close();
  }
});

test("both apps opened with Open in ONE session (the second replaces the first view) still give two threads, and reopening Hoard returns to its thread", async () => {
  const { page, userData, close } = await boot();
  try {
    await newSession(page);
    await openApp(page, "hoard", hoardPort);
    await ask(page, "Q-hoard-1", 1);

    await openApp(page, "frag", fragPort);
    expect((await state(page)).sessions).toHaveLength(1);
    await expect.poll(async () => (await frag(page))?.threadKey).toBe(keyFrag());
    await expect(thread(page)).not.toContainText("Q-hoard-1");
    await expect(thread(page).getByText(ANSWER)).toHaveCount(0);
    await ask(page, "Q-frag-1", 1);
    expect(captures(userData)).toHaveLength(2);

    await openApp(page, "hoard", hoardPort);
    await expect.poll(async () => (await frag(page))?.threadKey).toBe(keyHoard());
    await expect(thread(page)).toContainText("Q-hoard-1");
    await expect(thread(page)).not.toContainText("Q-frag-1");
    await ask(page, "Q-hoard-2", 2);
    expect([...(await frag(page))!.threads].sort()).toEqual([keyFrag(), keyHoard()].sort());
  } finally {
    await close();
  }
});

test("Open with no session in front (the session 'Project Iron demos'): the same keys, the same labels", async () => {
  const { page, close } = await boot();
  try {
    expect((await state(page)).sessions).toHaveLength(0);
    await openApp(page, "hoard", hoardPort);
    await expect.poll(async () => (await state(page)).sessions.map((s) => s.name)).toEqual(["Project Iron demos"]);
    await expect.poll(async () => (await frag(page))?.threadKey).toBe(keyHoard());
    await ask(page, "Q-hoard-1", 1);
    await expect(thread(page).getByTestId("msg-shot")).toContainText("Shatter · hoard");
  } finally {
    await close();
  }
});

test("a Phone frame: the capture is web-frame's rect (the PNG is the frame, not the ground); the thread is still Hoard's", async () => {
  const { page, userData, close } = await boot();
  try {
    await newSession(page);
    await openApp(page, "hoard", hoardPort);
    await page.getByRole("region", { name: "Viewing area", exact: true }).getByRole("toolbar", { name: "Session bar", exact: true }).getByRole("group", { name: "Device frame", exact: true }).getByRole("button", { name: "Phone", exact: true }).click();
    await expect(page.getByTestId("web-frame")).toHaveAttribute("data-frame", "phone");
    await expect.poll(async () => (await state(page)).viewer.frame).toBe("phone");
    await ask(page, "Q-phone", 1);
    expect((await frag(page))!.threadKey).toBe(keyHoard());

    const files = captures(userData);
    expect(files).toHaveLength(1);
    const { width, height } = pngSize(readFileSync(join(userData, "Frag", "Local", "captures", files[0])));
    const dpr = await page.evaluate(() => window.devicePixelRatio);
    const frame = (await page.getByTestId("web-frame").boundingBox())!;
    const ground = (await page.getByTestId("web-ground").boundingBox())!;
    // The frame's rect, rounded outward (at most 2 device px of slack), and clearly not the ground.
    expect(Math.abs(width - Math.ceil(frame.width) * dpr)).toBeLessThanOrEqual(2 * dpr);
    expect(Math.abs(height - Math.ceil(frame.height) * dpr)).toBeLessThanOrEqual(2 * dpr);
    expect(width).toBeLessThan(ground.width * dpr - 40);
    // The picture is the same shape as the Phone frame (412 x 915), scaled as a whole.
    expect(Math.abs(width / height - 412 / 915)).toBeLessThan(0.02);
  } finally {
    await close();
  }
});
