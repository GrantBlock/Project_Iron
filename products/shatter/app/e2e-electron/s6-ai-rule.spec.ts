import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AI_OFF_MESSAGE } from "../../../../packages/frag/engine";
import { NETTING_ANSWER, startFakeNetting, type FakeNetting } from "./fixtures/fake-netting";

// S6 acceptance (Lydia, written before the code): the AI rule in the real Electron app (`xvfb-run -a pnpm e2e:electron`).
// Contract: products/shatter/tickets/S6-CONTRACT.md. All AI goes through Netting core; with no Netting host reachable Frag asks Claude directly only if this PC
// is connected to Claude (Claude Code signed in); otherwise Frag's AI actions are hidden (not just disabled).
//
// No real `claude` is ever run: FRAG_CLAUDE_BIN is fixtures/marker-claude.mjs, which appends a line to FAKE_CLAUDE_MARKER and then behaves as Frag's fake
// (FAKE_CLAUDE_SIGNED_OUT=1: not signed in). The Netting core is fixtures/fake-netting.ts (a Node server on 127.0.0.1). Honoured because Shatter is not packaged.
//
// (a) no Netting host + fake claude not signed in      -> AI actions hidden, the AI-off line shown, hook frag.route "off"
// (b) fake Netting core, set in Settings -> Frag       -> status refreshes after Save (well before the 30 s clock), ask goes to Netting, claude is never started
//     (b2) the same, host saved before the start        -> the marker file is never even created
// (c) Netting stopped + fake claude signed in          -> route "claude", AI shows, ask answered by the fake claude, nothing sent to Netting
//     (c2) Netting up, then stopped while running      -> within 45 s (30 s refresh) the route turns "claude"
// (d) values persist across a restart and are in no session file (nor settings.json)
// (e) an invalid Netting host cannot be saved

const MARKER_CLAUDE = fileURLToPath(new URL("./fixtures/marker-claude.mjs", import.meta.url));
const appDir = fileURLToPath(new URL("..", import.meta.url));
const FAKE_CLAUDE_ANSWER = "Fake Claude: the shot shows the Frag window.";
const rootOnLinux = process.platform === "linux" && process.getuid?.() === 0;
const freePort = () => 40000 + Math.floor(Math.random() * 20000);
const CLAUDE_PATH = "/opt/example-tools/claude-custom";

type Hooked = { __shatter?: { state?: () => { frag?: { route: string | null; threadKey: string | null } } } };

interface Booted {
  app: ElectronApplication;
  page: Page;
  home: string;
  userData: string;
  sessions: string;
  marker: string;
  /** Close the app, keep the folders (for a restart). */
  stop(): Promise<void>;
  /** Close the app and delete the folders. */
  close(): Promise<void>;
}

/** Starts Shatter on `home` (made when not given): its own user-data folder, host mode, sessions under <home>/sessions, fake claude with a marker. */
async function boot(opts: { home?: string; signedOut?: boolean; frag?: Record<string, string> } = {}): Promise<Booted> {
  const home = opts.home ?? realpathSync(mkdtempSync(join(tmpdir(), "shatter-s6-")));
  const userData = join(home, "user-data");
  const userHome = join(home, "home");
  const sessions = join(home, "sessions");
  const marker = join(home, "claude-marker.txt");
  mkdirSync(userData, { recursive: true });
  mkdirSync(userHome, { recursive: true });
  if (!existsSync(join(userData, "settings.json"))) writeFileSync(join(userData, "settings.json"), `${JSON.stringify({ mode: "host", port: freePort(), host: "", saveLocation: sessions }, null, 2)}\n`);
  if (opts.frag) writeFileSync(join(userData, "frag.json"), `${JSON.stringify(opts.frag)}\n`);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !["SHATTER_DEV_URL", "SHATTER_E2E", "FAKE_CLAUDE_SIGNED_OUT"].includes(k)) env[k] = v;
  Object.assign(env, { SHATTER_E2E: "1", FRAG_CLAUDE_BIN: MARKER_CLAUDE, FAKE_CLAUDE_MARKER: marker, HOME: userHome, USERPROFILE: userHome });
  if (opts.signedOut) env.FAKE_CLAUDE_SIGNED_OUT = "1";
  const args = [appDir, `--user-data-dir=${userData}`];
  if (rootOnLinux) args.push("--no-sandbox");
  const app = await electron.launch({ args, env });
  const page = await app.firstWindow();
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
  await page.waitForFunction(() => typeof (window as unknown as { fragHost?: unknown }).fragHost === "object");
  return {
    app,
    page,
    home,
    userData,
    sessions,
    marker,
    stop: async () => void (await app.close().catch(() => undefined)),
    close: async () => {
      await app.close().catch(() => undefined);
      rmSync(home, { recursive: true, force: true });
    },
  };
}

const markerLines = (b: Booted) => (existsSync(b.marker) ? readFileSync(b.marker, "utf8").split("\n").filter(Boolean) : []);
const route = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!().frag?.route ?? null);
const composer = (page: Page) => page.getByTestId("frag-composer");
const sessionsPane = (page: Page) => page.getByRole("complementary", { name: "Sessions" });

async function newSession(page: Page) {
  await sessionsPane(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect(page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab")).toHaveCount(1);
}

/** Settings tab: Frag card, fields filled, the Settings bar's Save. Then back to the session tab. */
async function saveFrag(page: Page, values: { host?: string; path?: string }) {
  await sessionsPane(page).getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("settings");
  const card = settings.getByRole("region", { name: "Frag", exact: true });
  await expect(card).toBeVisible();
  if (values.host !== undefined) await card.getByRole("textbox", { name: "Netting host", exact: true }).fill(values.host);
  if (values.path !== undefined) await card.getByRole("textbox", { name: "Claude Code path", exact: true }).fill(values.path);
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab").filter({ hasNotText: "Settings" }).first().click();
  await expect(composer(page)).toBeVisible();
}

/** No AI action anywhere in the page: no Send, no Message box, no Subject picker, the line that says why, route "off". */
async function expectAiHidden(page: Page) {
  await expect(page.getByTestId("ai-off").first()).toHaveText(AI_OFF_MESSAGE);
  await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Subject", exact: true })).toHaveCount(0);
  await expect(composer(page).locator("textarea, select, form, button")).toHaveCount(0);
  // Capture stays: the header with Pause capture.
  await expect(page.getByTestId("frag-header").getByRole("button", { name: "Pause capture" })).toBeVisible();
  expect(await route(page)).toBe("off");
}

async function expectAiShown(page: Page, expected: "netting" | "claude") {
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
  await expect(composer(page).getByRole("button", { name: "Send", exact: true })).toBeVisible();
  await expect(page.getByTestId("ai-off")).toHaveCount(0);
  expect(await route(page)).toBe(expected);
}

async function ask(page: Page, text: string) {
  await composer(page).getByRole("textbox", { name: "Message", exact: true }).fill(text);
  await composer(page).getByRole("button", { name: "Send", exact: true }).click();
}

let netting: FakeNetting | null = null;
test.afterEach(async () => {
  await netting?.stop();
  netting = null;
});
test.setTimeout(120_000);

test("(a) no Netting host and the fake claude not signed in: AI actions are hidden, the AI-off line says why", async () => {
  const b = await boot({ signedOut: true });
  try {
    await newSession(b.page);
    await expectAiHidden(b.page);
    // The engine did look: `claude auth status` was asked, and nothing else was started.
    expect(markerLines(b)).toEqual(expect.arrayContaining(["auth status"]));
    expect(markerLines(b).filter((l) => !l.startsWith("auth"))).toEqual([]);
    // Nothing is stored just because Settings was never opened.
    expect(existsSync(join(b.userData, "frag.json"))).toBe(false);
  } finally {
    await b.close();
  }
});

test("(a) the same with a Netting host that nothing answers on: hidden", async () => {
  netting = await startFakeNetting();
  const dead = netting.host;
  await netting.stop();
  const b = await boot({ signedOut: true, frag: { nettingHost: dead, claudePath: "" } });
  try {
    await newSession(b.page);
    await expectAiHidden(b.page);
  } finally {
    await b.close();
  }
});

test("(b) a Netting host set in Settings -> Frag: AI turns on without a restart, the ask goes to it, and the fake claude is never started", async () => {
  netting = await startFakeNetting();
  const b = await boot({ signedOut: true });
  try {
    await newSession(b.page);
    await expectAiHidden(b.page);
    await saveFrag(b.page, { host: `  ${netting.host}  ` });
    // Refreshed by the Save itself (the 30 s clock would be far too late for this timeout).
    await expect.poll(() => route(b.page), { timeout: 10_000 }).toBe("netting");
    await expectAiShown(b.page, "netting");
    expect(netting.requests.some((r) => r.method === "GET" && r.url === "/v1/health")).toBe(true);

    // From here on claude must not be started at all.
    rmSync(b.marker, { force: true });
    await ask(b.page, "What is on screen?");
    await expect(b.page.getByTestId("frag-thread").getByText(NETTING_ANSWER)).toBeVisible({ timeout: 20_000 });
    const asks = netting.requests.filter((r) => r.method === "POST" && r.url === "/v1/ai/run");
    expect(asks).toHaveLength(1);
    const sent = JSON.parse(asks[0].body) as { action: string; input: { prompt: string } };
    expect(sent.action).toBe("frag.ask");
    expect(sent.input.prompt).toContain("What is on screen?");
    expect(existsSync(b.marker)).toBe(false);
    expect(markerLines(b)).toEqual([]);
    // The value is stored trimmed, in frag.json.
    expect(JSON.parse(readFileSync(join(b.userData, "frag.json"), "utf8"))).toEqual({ nettingHost: netting.host, claudePath: "" });
  } finally {
    await b.close();
  }
});

test("(b2) a Netting host saved before the start, the fake claude signed in: the route is netting and claude is never started, not even to check", async () => {
  netting = await startFakeNetting();
  const b = await boot({ frag: { nettingHost: netting.host, claudePath: "" } });
  try {
    await newSession(b.page);
    await expect.poll(() => route(b.page), { timeout: 10_000 }).toBe("netting");
    await expectAiShown(b.page, "netting");
    await ask(b.page, "Is the line running?");
    await expect(b.page.getByTestId("frag-thread").getByText(NETTING_ANSWER)).toBeVisible({ timeout: 20_000 });
    expect(netting.requests.filter((r) => r.method === "POST" && r.url === "/v1/ai/run")).toHaveLength(1);
    expect(existsSync(b.marker)).toBe(false);
  } finally {
    await b.close();
  }
});

test("(c) Netting stopped and the fake claude signed in: the route is claude, AI shows, the ask is answered by claude and nothing goes to Netting", async () => {
  netting = await startFakeNetting();
  const dead = netting.host;
  await netting.stop();
  const b = await boot({ frag: { nettingHost: dead, claudePath: "" } });
  try {
    await newSession(b.page);
    await expect.poll(() => route(b.page), { timeout: 15_000 }).toBe("claude");
    await expectAiShown(b.page, "claude");
    await ask(b.page, "What is on screen?");
    await expect(b.page.getByTestId("frag-thread").getByText(FAKE_CLAUDE_ANSWER)).toBeVisible({ timeout: 20_000 });
    expect(markerLines(b).some((l) => l.startsWith("-p"))).toBe(true);
    expect(netting.requests.filter((r) => r.method === "POST")).toEqual([]);
  } finally {
    await b.close();
  }
});

test("(c2) Netting goes away while Shatter runs: the status refresh (30 s) turns the route to claude, AI stays on; it comes back: netting again", async () => {
  netting = await startFakeNetting();
  const b = await boot({ frag: { nettingHost: netting.host, claudePath: "" } });
  try {
    await newSession(b.page);
    await expect.poll(() => route(b.page), { timeout: 10_000 }).toBe("netting");
    await netting.stop();
    await expect.poll(() => route(b.page), { timeout: 45_000, intervals: [1000] }).toBe("claude");
    await expectAiShown(b.page, "claude");
    await netting.start();
    await expect.poll(() => route(b.page), { timeout: 45_000, intervals: [1000] }).toBe("netting");
  } finally {
    await b.close();
  }
});

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

test("(d) the values persist across a restart, are in frag.json only, and are in no session folder file", async () => {
  netting = await startFakeNetting();
  const first = await boot({ signedOut: true });
  let second: Booted | null = null;
  try {
    await newSession(first.page);
    await saveFrag(first.page, { host: netting.host, path: CLAUDE_PATH });
    await expect.poll(() => route(first.page), { timeout: 10_000 }).toBe("netting");
    expect(JSON.parse(readFileSync(join(first.userData, "frag.json"), "utf8"))).toEqual({ nettingHost: netting.host, claudePath: CLAUDE_PATH });
    await ask(first.page, "Save something in the session.");
    await expect(first.page.getByTestId("frag-thread").getByText(NETTING_ANSWER)).toBeVisible({ timeout: 20_000 });
    await first.stop();

    second = await boot({ home: first.home, signedOut: true });
    // The saved host is used at once after the start: no Settings visit needed.
    await expect.poll(() => route(second!.page), { timeout: 15_000 }).toBe("netting");
    await sessionsPane(second.page).getByRole("button", { name: "Settings", exact: true }).click();
    const card = second.page.getByTestId("settings").getByRole("region", { name: "Frag", exact: true });
    await expect(card.getByRole("textbox", { name: "Netting host", exact: true })).toHaveValue(netting.host);
    await expect(card.getByRole("textbox", { name: "Claude Code path", exact: true })).toHaveValue(CLAUDE_PATH);

    // Never in Shatter's own files: no session folder file, not settings.json.
    const secrets = [netting.host, `:${netting.port}`, CLAUDE_PATH];
    const sessionFiles = filesUnder(first.sessions);
    expect(sessionFiles.length).toBeGreaterThan(0);
    for (const f of sessionFiles) {
      const text = readFileSync(f, "utf8");
      for (const s of secrets) expect(text, `${f} must not contain ${s}`).not.toContain(s);
    }
    expect(readFileSync(join(first.userData, "settings.json"), "utf8")).not.toContain(netting.host);
    expect(readFileSync(join(first.userData, "settings.json"), "utf8")).not.toContain(CLAUDE_PATH);
    expect(sessionFiles.every((f) => !f.endsWith("frag.json"))).toBe(true);
    expect(existsSync(join(first.sessions, "frag.json"))).toBe(false);
  } finally {
    await second?.close();
    rmSync(first.home, { recursive: true, force: true });
  }
});

test("(d2) a frag.json that is broken JSON at the start: empty settings, no crash, AI follows the claude rule", async () => {
  const b = await boot({ signedOut: true });
  await b.stop();
  writeFileSync(join(b.userData, "frag.json"), "{ this is not json");
  const again = await boot({ home: b.home, signedOut: true });
  try {
    await newSession(again.page);
    await expectAiHidden(again.page);
    await sessionsPane(again.page).getByRole("button", { name: "Settings", exact: true }).click();
    const card = again.page.getByTestId("settings").getByRole("region", { name: "Frag", exact: true });
    await expect(card.getByRole("textbox", { name: "Netting host", exact: true })).toHaveValue("");
    await expect(card.getByRole("textbox", { name: "Claude Code path", exact: true })).toHaveValue("");
  } finally {
    await again.close();
  }
});

test("(e) a Netting host with a user name and password is refused: marked invalid, Save is off, nothing is written", async () => {
  const b = await boot({ signedOut: true });
  try {
    await newSession(b.page);
    await sessionsPane(b.page).getByRole("button", { name: "Settings", exact: true }).click();
    const settings = b.page.getByTestId("settings");
    const card = settings.getByRole("region", { name: "Frag", exact: true });
    const host = card.getByRole("textbox", { name: "Netting host", exact: true });
    await expect(host).toHaveAttribute("placeholder", "[netting-host]");
    await host.fill("http://user:hunter2@127.0.0.1:3700");
    await expect(host).toHaveAttribute("aria-invalid", "true");
    await expect(card.getByRole("alert")).toContainText("Netting host");
    await expect(card.getByRole("alert")).not.toContainText("hunter2");
    await expect(settings.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    expect(existsSync(join(b.userData, "frag.json"))).toBe(false);
  } finally {
    await b.close();
  }
});
