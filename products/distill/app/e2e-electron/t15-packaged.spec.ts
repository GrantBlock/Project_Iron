// SPDX-License-Identifier: AGPL-3.0-only
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeNetting } from "../test/fake-netting";

// T15 acceptance (Lydia, before the build): smoke tests of the PACKAGED Linux app, `release/linux-unpacked/distill` (normal) and `release-demo/linux-unpacked/distill` (demo flavour). They start the
// package the way a user does: no DISTILL_E2E, no app folder. Both folders come from `pnpm build:linux-smoke` (scripts/build-linux-unpacked.mjs); when one is not built the tests skip with that
// instruction. Nothing here builds, signs or runs a Windows build. Contract: test/T15-CONTRACT.md "The packaged smoke".
const appDir = fileURLToPath(new URL("..", import.meta.url));
const NORMAL = join(appDir, "release", "linux-unpacked");
const DEMO = join(appDir, "release-demo", "linux-unpacked");
const exeOf = (dir: string) => join(dir, "distill");
const HOW = "run `pnpm build:linux-smoke` first (it builds release/linux-unpacked and release-demo/linux-unpacked)";
const rootOnLinux = process.platform === "linux" && process.getuid?.() === 0;
test.describe.configure({ timeout: 120_000 });
test.skip(process.platform !== "linux", "the packaged smoke runs against the Linux unpacked build");

/** The test-only variables of the dev app and the real hosts; a packaged app must ignore every one. */
const TEST_ENV = (url: string, home: string): Record<string, string> => ({
  DISTILL_E2E: "1",
  DISTILL_DEV_URL: "http://127.0.0.1:1/",
  DISTILL_NETTING_URL: url,
  DISTILL_NETTING_TOKEN: "t15-token",
  DISTILL_AGENT_URL: url,
  DISTILL_AGENT_TOKEN: "t15-agent",
  DISTILL_CLAUDE_URL: url,
  DISTILL_PC_NAME: "t15-pc",
  DISTILL_FAKE_CREDENTIALS_FILE: join(home, "creds.json"),
});

async function start(dir: string, o: { args?: string[]; env?: Record<string, string> } = {}): Promise<{ app: ElectronApplication; page: Page; home: string; close(): Promise<void> }> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t15-")));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^DISTILL_/.test(k)) env[k] = v;
  Object.assign(env, o.env);
  const args = [`--user-data-dir=${join(home, "user-data")}`, ...(rootOnLinux ? ["--no-sandbox"] : []), ...(o.args ?? [])];
  const app = await electron.launch({ executablePath: exeOf(dir), args, env });
  const page = await app.firstWindow();
  return { app, page, home, close: async () => { await app.close().catch(() => undefined); rmSync(home, { recursive: true, force: true }); } };
}
const shell = async (page: Page) => {
  await expect(page).toHaveTitle("Distill");
  await expect(page.getByTestId("app-root")).toBeVisible({ timeout: 30_000 });
};
const badge = (page: Page) => page.getByTestId("demo-badge");
const noteRows = (page: Page) => page.getByTestId("note-row");

/** Folder or file names of the fakes and the tests in an asar header (not the bare text "e2e", which Excalidraw's fonts and SHA-256 hex contain; ISSUES 108). */
const FAKES_IN_HEADER = /"e2e(-electron)?"|"test"|fakes\.cjs|fake-netting|fake-ai|fake-transcribe/;

type AsarEntry = { offset: string; size: number };
type AsarDir = { files: Record<string, AsarEntry & AsarDir> };
/** Reads an asar: [4, header pickle size, payload size, JSON length] as 4 x uint32, the JSON, then the data at 8 + header pickle size (not 16 + JSON length: they differ when the JSON length is not a multiple of 4). */
function readAsar(file: string): { header: string; json: AsarDir; read(e: AsarEntry): string } {
  const bytes = readFileSync(file);
  const jsonLen = bytes.readUInt32LE(12);
  const header = bytes.subarray(16, 16 + jsonLen).toString("utf8");
  const dataStart = 8 + bytes.readUInt32LE(4);
  return { header, json: JSON.parse(header) as AsarDir, read: (e) => bytes.subarray(dataStart + Number(e.offset), dataStart + Number(e.offset) + e.size).toString("utf8") };
}

test("the header pattern catches what it must: a header with \"e2e\", \"e2e-electron\", \"test\" or \"fakes.cjs\", and passes font names and hex", () => {
  for (const bad of ['{"files":{"e2e":{"files":{}}}}', '{"e2e-electron":{}}', '{"test":{"files":{}}}', '{"dist-electron":{"files":{"fakes.cjs":{"size":1}}}}', '"fake-netting"']) expect(FAKES_IN_HEADER.test(bad), bad).toBe(true);
  for (const ok of ['"Excalifont-e2e5.woff2"', '"integrity":{"hash":"ab12e2e9f"}', '"main.cjs"', '"latest"']) expect(FAKES_IN_HEADER.test(ok), ok).toBe(false);
});

test.describe("the normal package (release/linux-unpacked)", () => {
  test.skip(!existsSync(exeOf(NORMAL)), `release/linux-unpacked is not built: ${HOW}`);

  test("starts packaged and shows the shell: the title, the app, the window; no badge, no sample notes", async () => {
    const { app, page, close } = await start(NORMAL);
    try {
      await shell(page);
      expect(page.url()).toMatch(/^distill:\/\/app\//);
      expect(page.url()).not.toContain("demo");
      expect(await app.evaluate(({ app: a }) => ({ packaged: a.isPackaged, name: a.getName() }))).toEqual({ packaged: true, name: "Distill" });
      expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
      await expect(badge(page)).toHaveCount(0);
      await expect(noteRows(page)).toHaveCount(0);
      expect(await page.evaluate(() => typeof (window as unknown as { distill?: unknown }).distill)).toBe("object");
    } finally {
      await close();
    }
  });

  test("the test-only variables are ignored: no main-process hook, the dev URL is not loaded, the fake host and Claude are never asked, no libraries appear", async () => {
    const host = await startFakeNetting();
    const { app, page, home, close } = await start(NORMAL, { env: { ...TEST_ENV(host.url, tmpdir()), DISTILL_FAKE_CREDENTIALS_FILE: "" } });
    try {
      await shell(page);
      expect(page.url()).toMatch(/^distill:\/\/app\//); // not DISTILL_DEV_URL
      expect(await app.evaluate(() => typeof (globalThis as { __distillMain?: unknown }).__distillMain)).toBe("undefined");
      await page.waitForTimeout(2500); // long enough for any sync or status poll to have started
      expect(host.coreRequests()).toEqual([]);
      expect(host.aiRequests()).toEqual([]);
      expect(host.transcribeRequests()).toEqual([]);
      expect(host.writes()).toEqual([]);
      await expect(badge(page)).toHaveCount(0);
      await expect(noteRows(page)).toHaveCount(0);
      void home;
    } finally {
      await close();
      await host.stop();
    }
  });

  test("the demo switch does nothing in the normal build: --distill-demo and DISTILL_DEMO=1 show no badge and start no fakes", async () => {
    const { page, close } = await start(NORMAL, { args: ["--distill-demo"], env: { DISTILL_DEMO: "1" } });
    try {
      await shell(page);
      expect(page.url()).not.toContain("demo");
      await expect(badge(page)).toHaveCount(0);
      await expect(noteRows(page)).toHaveCount(0);
    } finally {
      await close();
    }
  });

  test("no fakes are in the package: app.asar has no fakes.cjs, no fake-netting and no fake-ai, and package.json has no distillDemo", async () => {
    const asar = join(NORMAL, "resources", "app.asar");
    const unpacked = join(NORMAL, "resources", "app");
    if (existsSync(asar)) {
      const { header, json, read } = readAsar(asar);
      expect(header).toContain("main.cjs");
      expect(header).not.toMatch(FAKES_IN_HEADER);
      const pkgJson = JSON.parse(read(json.files["package.json"])) as { distillDemo?: unknown };
      expect(pkgJson.distillDemo, "the packaged package.json has no distillDemo").toBeUndefined();
    } else {
      expect(existsSync(join(unpacked, "dist-electron", "fakes.cjs"))).toBe(false);
      expect(JSON.parse(readFileSync(join(unpacked, "package.json"), "utf8")).distillDemo).toBeUndefined();
    }
  });
});

test.describe("the demo flavour (release-demo/linux-unpacked)", () => {
  test.skip(!existsSync(exeOf(DEMO)), `release-demo/linux-unpacked is not built: ${HOW}`);

  test("the demo package does carry the fakes and the demo mark (this proves the asar reader works)", async () => {
    const asar = join(DEMO, "resources", "app.asar");
    test.skip(!existsSync(asar), "the demo package is not an asar");
    const { header, json, read } = readAsar(asar);
    expect(header).toContain("main.cjs");
    expect(header).toContain("fakes.cjs");
    expect((JSON.parse(read(json.files["package.json"])) as { distillDemo?: unknown }).distillDemo).toBe(true);
  });

  test("started with --distill-demo: the shell, the \"Demo data\" badge, and the packaged fakes' sample libraries with notes", async () => {
    const { page, close } = await start(DEMO, { args: ["--distill-demo"] });
    try {
      await shell(page);
      await expect(badge(page)).toBeVisible({ timeout: 30_000 });
      await expect(badge(page)).toHaveText(/^Demo data$/);
      await expect(noteRows(page).first()).toBeVisible({ timeout: 30_000 });
      expect(await noteRows(page).count()).toBeGreaterThanOrEqual(2);
      await expect(page.getByTestId("library-header").first()).toBeVisible();
    } finally {
      await close();
    }
  });

  test("started with DISTILL_DEMO=1 instead of the switch: the same", async () => {
    const { page, close } = await start(DEMO, { env: { DISTILL_DEMO: "1" } });
    try {
      await shell(page);
      await expect(badge(page)).toHaveText(/^Demo data$/, { timeout: 30_000 });
      await expect(noteRows(page).first()).toBeVisible({ timeout: 30_000 });
    } finally {
      await close();
    }
  });

  test("started like a normal app (no switch): no badge, no sample notes, no fakes", async () => {
    const { page, close } = await start(DEMO);
    try {
      await shell(page);
      await page.waitForTimeout(2000);
      await expect(badge(page)).toHaveCount(0);
      await expect(noteRows(page)).toHaveCount(0);
    } finally {
      await close();
    }
  });

  test("the badge is a label: a demo run takes no test variables (DISTILL_E2E, a dev URL) and has no main-process hook", async () => {
    const host = await startFakeNetting();
    const { app, page, close } = await start(DEMO, { args: ["--distill-demo"], env: TEST_ENV(host.url, tmpdir()) });
    try {
      await shell(page);
      expect(page.url()).toMatch(/^distill:\/\/app\/\?demo=1$/);
      expect(await app.evaluate(() => typeof (globalThis as { __distillMain?: unknown }).__distillMain)).toBe("undefined");
      await page.waitForTimeout(2000);
      expect(host.coreRequests(), "the demo uses its own fake host, not the one in the environment").toEqual([]);
      await expect(badge(page)).toBeVisible();
    } finally {
      await close();
      await host.stop();
    }
  });
});
