// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { CONVEYOR, SHARED, SHARED_ROOT, UPDATED_PC2, hostPath, sharedFiles, withLine } from "../test/t8-fixtures";
import { CHANGED, CLAUDE_ACCOUNT, DEFAULTS, FAKE_CLAUDE_KEY, FAKE_HOST, OTHER_CLAUDE_KEY, filesHolding, walk } from "../test/t14-fixtures";
import { launch } from "./launch";

// T14 acceptance (Lydia, before the code): Settings, the status bar and the sync pill in the real app (`xvfb-run -a pnpm e2e:electron`), with the fake
// Netting host and a fake OS credential store (a JSON file outside userData, named by DISTILL_FAKE_CREDENTIALS_FILE, honoured only unpackaged with
// DISTILL_E2E=1: contract "The credential bridge"). The disk is the judge: `<userData>/settings.json`, `settings.bad.json`, `libraries.json` and the
// fake store's file; and the grep test over every file the app leaves behind, state() and the logs. No real Claude call, no real keychain.
// Contract and test ids: test/T14-CONTRACT.md.
test.describe.configure({ timeout: 150_000 });

type SettingsState = { defaultScope: string; netting: { host: string; paired: boolean }; claudeConnection: { enabled: boolean; keySet: boolean }; editor: Record<string, unknown>; pen: Record<string, unknown>; theme: { mode: string; aura: string } };
interface State { theme: string; aura: string; tabs: { id: string; path: string | null; title: string; dirty: boolean; view: string }[]; libraries: { id: string; name: string; scope: string }[]; settings: SettingsState; settingsNotice: string | null; statusBar: string; sync: { state: string; queued: number; conflicts: { path: string }[] } }
type Hooked = { __distill?: { state?: () => State } };

const A = "Conveyor retrofit.md";
const LOCAL = { id: "lib-local", name: "Plant Notes" };

interface App {
  home: string;
  userData: string;
  localRoot: string;
  creds: string;
  app: ElectronApplication;
  page: Page;
  logs: string[];
  state: () => Promise<State>;
  restart: () => Promise<void>;
  close: () => Promise<void>;
}

const credsFile = (a: { creds: string }) => join(a.creds, "fake-credentials.json");
const stored = (a: { creds: string }): Record<string, string> => (existsSync(credsFile(a)) ? (JSON.parse(readFileSync(credsFile(a), "utf8")) as Record<string, string>) : {});
const settingsOnDisk = (a: { userData: string }) => JSON.parse(readFileSync(join(a.userData, "settings.json"), "utf8")) as unknown;
const id = (page: Page, name: string) => page.getByTestId(name);
const pill = (page: Page) => page.getByTestId("sync-pill");
const editor = (page: Page) => page.getByTestId("editor");
const row = (page: Page, lib: string, rel: string) => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${rel}"]`).getByTestId("note-row");
const root = (page: Page) => page.evaluate(() => ({ app: document.documentElement.dataset.appTheme ?? null, aura: document.documentElement.dataset.auraTheme ?? null }));

interface StartOptions {
  host?: FakeNetting | null;
  /** Called with the new folders before the app starts (write files into userData, for example). */
  prepare?: (dirs: { userData: string; localRoot: string }) => void;
  withShared?: boolean;
}

async function startApp(o: StartOptions = {}): Promise<App> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t14-")));
  const creds = realpathSync(mkdtempSync(join(tmpdir(), "distill-t14-creds-")));
  const userData = join(home, "user-data");
  const localRoot = join(home, "Plant Notes");
  mkdirSync(userData, { recursive: true });
  mkdirSync(localRoot, { recursive: true });
  writeFileSync(join(localRoot, "Alpha.md"), "# Alpha\n\nFirst note text here.\n");
  writeFileSync(join(localRoot, "Beta.md"), "# Beta\n\nSecond note text.\n");
  const libs: unknown[] = [{ id: LOCAL.id, name: LOCAL.name, root: localRoot, scope: "local", isObsidianVault: false }];
  if (o.withShared !== false) libs.push({ id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false });
  writeFileSync(join(userData, "libraries.json"), JSON.stringify({ version: 1, libraries: libs }));
  o.prepare?.({ userData, localRoot });
  const env: Record<string, string> = { DISTILL_PC_NAME: "pc-1", DISTILL_FAKE_CREDENTIALS_FILE: join(creds, "fake-credentials.json") };
  if (o.host) Object.assign(env, { DISTILL_NETTING_URL: o.host.url, DISTILL_NETTING_TOKEN: o.host.token });
  const a = { home, creds, userData, localRoot, logs: [] as string[] } as App;
  let session = await launch({ home, env });
  const attach = async () => {
    a.app = session.app;
    const proc = session.app.process();
    proc.stdout?.on("data", (d: Buffer) => a.logs.push(String(d)));
    proc.stderr?.on("data", (d: Buffer) => a.logs.push(String(d)));
    const page = await session.app.firstWindow();
    page.on("console", (m) => a.logs.push(m.text()));
    page.on("pageerror", (e) => a.logs.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    a.page = page;
  };
  await attach();
  Object.assign(a, {
    state: () => a.page.evaluate(() => (window as unknown as Hooked).__distill!.state!()),
    restart: async () => {
      await session.close({ keep: true });
      session = await launch({ home, env });
      await attach();
    },
    close: async () => {
      await session.close();
      rmSync(creds, { recursive: true, force: true });
    },
  });
  return a;
}

async function withApp(o: StartOptions, body: (a: App) => Promise<void>) {
  const a = await startApp(o);
  try {
    await body(a);
  } finally {
    await a.close().catch(() => undefined);
  }
}

async function withHostApp(body: (a: App, host: FakeNetting) => Promise<void>, o: StartOptions = {}) {
  const host = await startFakeNetting();
  for (const [p, text] of Object.entries(sharedFiles())) host.seed(hostPath(p), text, { pc: "pc-3" });
  try {
    await withApp({ ...o, host }, (a) => body(a, host));
    for (const w of host.writes().filter((x) => x.method === "PUT")) expect(w.ifMatch !== null || w.ifNoneMatch === "*", `PUT ${w.path} without If-Match`).toBe(true);
  } finally {
    await host.stop().catch(() => undefined);
  }
}

const openSettings = async (page: Page) => {
  await id(page, "open-settings").click();
  await expect(id(page, "settings-view")).toBeVisible();
};
async function setAll(page: Page, v: typeof CHANGED | Record<string, any>, key?: string | null) { // eslint-disable-line @typescript-eslint/no-explicit-any
  await id(page, v.defaultScope === "local" ? "scope-local" : "scope-shared").click();
  await id(page, "setting-netting-host").fill(v.netting.host);
  const enabled = id(page, "setting-claude-enabled");
  if (v.claudeConnection.enabled) await enabled.check();
  else await enabled.uncheck();
  if (key) await id(page, "setting-claude-key").fill(key);
  if (key === null) await id(page, "setting-claude-key-remove").click();
  await id(page, "setting-font-size").fill(String(v.editor.fontSize));
  await id(page, "setting-line-width").selectOption(v.editor.lineWidth);
  const src = id(page, "setting-source-default");
  if (v.editor.sourceByDefault) await src.check();
  else await src.uncheck();
  const sp = id(page, "setting-spellcheck");
  if (v.editor.spellcheck) await sp.check();
  else await sp.uncheck();
  await id(page, "setting-pen-tool").selectOption(v.pen.defaultTool);
  const pr = id(page, "setting-pen-pressure");
  if (v.pen.pressure) await pr.check();
  else await pr.uncheck();
  await id(page, `theme-${v.theme.mode}`).click();
  await id(page, "setting-aura").selectOption(v.theme.aura);
}
async function expectControls(page: Page, v: typeof CHANGED | Record<string, any>, keyStored: boolean) { // eslint-disable-line @typescript-eslint/no-explicit-any
  await expect(id(page, v.defaultScope === "local" ? "scope-local" : "scope-shared")).toBeChecked();
  await expect(id(page, "setting-netting-host")).toHaveValue(v.netting.host);
  if (v.claudeConnection.enabled) await expect(id(page, "setting-claude-enabled")).toBeChecked();
  else await expect(id(page, "setting-claude-enabled")).not.toBeChecked();
  await expect(id(page, "setting-claude-key")).toHaveValue("");
  await expect(id(page, "setting-claude-key-status")).toContainText(keyStored ? /stored/i : /no key/i);
  await expect(id(page, "setting-font-size")).toHaveValue(String(v.editor.fontSize));
  await expect(id(page, "setting-line-width")).toHaveValue(v.editor.lineWidth);
  if (v.editor.sourceByDefault) await expect(id(page, "setting-source-default")).toBeChecked();
  else await expect(id(page, "setting-source-default")).not.toBeChecked();
  if (v.editor.spellcheck) await expect(id(page, "setting-spellcheck")).toBeChecked();
  else await expect(id(page, "setting-spellcheck")).not.toBeChecked();
  await expect(id(page, "setting-pen-tool")).toHaveValue(v.pen.defaultTool);
  if (v.pen.pressure) await expect(id(page, "setting-pen-pressure")).toBeChecked();
  else await expect(id(page, "setting-pen-pressure")).not.toBeChecked();
  await expect(id(page, `theme-${v.theme.mode}`)).toBeChecked();
  await expect(id(page, "setting-aura")).toHaveValue(v.theme.aura);
}

const SECOND = {
  version: 1,
  defaultScope: "shared",
  netting: { host: "" },
  claudeConnection: { enabled: false },
  editor: { fontSize: 12, lineWidth: "narrow", sourceByDefault: false, spellcheck: true },
  pen: { defaultTool: "eraser", pressure: true },
  theme: { mode: "dark", aura: "moss" },
} as const;

test("[T14-1] every setting changed in the real app, saved with ONE Save, is there after a restart: on disk, in state(), in the controls and in the look; a second round overwrites them", async () => {
  await withApp({}, async (a) => {
    await a.page.waitForFunction(() => document.documentElement.dataset.appTheme !== undefined);
    expect((await a.state()).settings).toEqual({ defaultScope: "shared", netting: { host: "", paired: false }, claudeConnection: { enabled: false, keySet: false }, editor: DEFAULTS.editor, pen: DEFAULTS.pen, theme: DEFAULTS.theme });
    expect(existsSync(join(a.userData, "settings.json")), "a new device writes nothing until a Save").toBe(false);

    await openSettings(a.page);
    await setAll(a.page, CHANGED, FAKE_CLAUDE_KEY);
    await id(a.page, "settings-save").click();
    await expect(id(a.page, "settings-saved")).toBeVisible({ timeout: 10000 });
    expect(settingsOnDisk(a)).toEqual(CHANGED);
    expect(stored(a), "the key went to the OS credential store (the fake), under the Claude account").toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    expect(readFileSync(join(a.userData, "settings.json"), "utf8")).not.toContain(FAKE_CLAUDE_KEY);
    expect(await root(a.page)).toEqual({ app: "aura", aura: "umber" });

    await a.restart();
    const s = await a.state();
    expect(s.settings).toEqual({ defaultScope: "local", netting: { host: FAKE_HOST, paired: false }, claudeConnection: { enabled: true, keySet: true }, editor: CHANGED.editor, pen: CHANGED.pen, theme: CHANGED.theme });
    expect([s.theme, s.aura]).toEqual(["aura", "umber"]);
    expect(s.settingsNotice).toBeNull();
    expect(await root(a.page)).toEqual({ app: "aura", aura: "umber" });
    await openSettings(a.page);
    await expectControls(a.page, CHANGED, true);
    await id(a.page, "settings-close").click();

    // and in the editor: a note opened now starts in Source, at 19 px, 760 px wide, with spell check off
    await row(a.page, LOCAL.id, "Alpha.md").click();
    await expect(editor(a.page)).toBeVisible();
    await expect.poll(async () => (await a.state()).tabs[0]?.view).toBe("source");
    expect(await editor(a.page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBe(19);
    expect(Math.abs((await id(a.page, "editor-page").boundingBox())!.width - 760)).toBeLessThanOrEqual(2);
    await expect(editor(a.page)).toHaveAttribute("spellcheck", "false");

    // round two: every setting to yet another value, the key removed
    await openSettings(a.page);
    await setAll(a.page, SECOND, null);
    await id(a.page, "settings-save").click();
    await expect(id(a.page, "settings-saved")).toBeVisible({ timeout: 10000 });
    expect(settingsOnDisk(a)).toEqual(SECOND);
    expect(stored(a)).toEqual({});
    await a.restart();
    expect((await a.state()).settings).toEqual({ defaultScope: "shared", netting: { host: "", paired: false }, claudeConnection: { enabled: false, keySet: false }, editor: SECOND.editor, pen: SECOND.pen, theme: SECOND.theme });
    expect(await root(a.page)).toEqual({ app: "dark", aura: null });
    await openSettings(a.page);
    await expectControls(a.page, SECOND, false);
    expect(readdirSync(a.userData).filter((f) => /^settings/.test(f))).toEqual(["settings.json"]);
  });
});

test("[T14-2] a bad settings.json: the defaults are used with a notice, the file is kept as settings.bad.json, and the next start is quiet", async () => {
  const BAD_FILES: [string, string][] = [
    ["not JSON", "{not json"],
    ["a value out of range", JSON.stringify({ ...DEFAULTS, editor: { ...DEFAULTS.editor, fontSize: 99 } })],
  ];
  for (const [what, text] of BAD_FILES) {
    await withApp({ prepare: ({ userData }) => writeFileSync(join(userData, "settings.json"), text) }, async (a) => {
      await expect(id(a.page, "settings-notice"), what).toBeVisible({ timeout: 15000 });
      await expect(id(a.page, "settings-notice")).toContainText("settings.bad.json");
      const s = await a.state();
      expect(s.settings, what).toEqual({ defaultScope: "shared", netting: { host: "", paired: false }, claudeConnection: { enabled: false, keySet: false }, editor: DEFAULTS.editor, pen: DEFAULTS.pen, theme: DEFAULTS.theme });
      expect(s.settingsNotice).toContain("settings.bad.json");
      expect(readFileSync(join(a.userData, "settings.bad.json"), "utf8"), "kept byte for byte").toBe(text);
      expect(existsSync(join(a.userData, "settings.json"))).toBe(false);
      // the app works with the defaults, and a Save writes a good file beside the kept one
      await openSettings(a.page);
      await id(a.page, "setting-font-size").fill("18");
      await id(a.page, "settings-save").click();
      await expect(id(a.page, "settings-saved")).toBeVisible({ timeout: 10000 });
      expect(settingsOnDisk(a)).toEqual({ ...DEFAULTS, editor: { ...DEFAULTS.editor, fontSize: 18 } });
      expect(readFileSync(join(a.userData, "settings.bad.json"), "utf8")).toBe(text);
      await a.restart();
      expect((await a.state()).settingsNotice, "no notice the next time").toBeNull();
      await expect(id(a.page, "settings-notice")).toHaveCount(0);
      expect((await a.state()).settings.editor.fontSize).toBe(18);
    });
  }
});

test("[T14-3] the pill shows all five states, driven by the fake host: no host, synced, offline with a queue (stop), syncing (slow, start), conflict (another PC wrote); a click on Conflict opens the first conflict", async () => {
  // No Netting host.
  await withApp({}, async (a) => {
    await expect(pill(a.page)).toHaveText("No Netting host", { timeout: 15000 });
    await expect(pill(a.page)).toHaveAttribute("data-state", "no-host");
    expect((await a.state()).sync).toEqual({ state: "no-host", queued: 0, conflicts: [] });
  });

  await withHostApp(async (a, host) => {
    // Synced.
    await expect(pill(a.page)).toHaveText("Synced", { timeout: 20000 });
    await expect(pill(a.page)).toHaveAttribute("data-state", "online");
    await row(a.page, SHARED.id, A).click();
    await expect(editor(a.page)).toBeVisible();
    await expect.poll(() => existsSync(join(a.userData, "cache", SHARED.id, A)) && readFileSync(join(a.userData, "cache", SHARED.id, A), "utf8").length > 0, { timeout: 15000 }).toBe(true);

    // Stop: Offline, then an edit is queued.
    await host.stop();
    await expect(pill(a.page)).toHaveText("Offline", { timeout: 25000 });
    await expect(pill(a.page)).toHaveAttribute("data-state", "offline");
    await editor(a.page).getByText("Order UHMW").first().click();
    await a.page.keyboard.press("End");
    await a.page.keyboard.type(" Due Dec 18.");
    await expect(pill(a.page)).toHaveText("Offline, 1 queued", { timeout: 25000 });
    await expect(a.page.getByTestId("statusbar-sync")).toHaveText("Offline, 1 queued");
    const offline = await a.state();
    expect(offline.sync).toMatchObject({ state: "offline", queued: 1 });
    expect(offline.statusBar).toMatch(/ · Offline, 1 queued$/);

    // Start, slow: the drain is under way for a while: Syncing, then Synced.
    host.setDelay(4000);
    await host.start();
    await expect(pill(a.page)).toHaveText("Syncing", { timeout: 30000 });
    await expect(pill(a.page)).toHaveAttribute("data-state", "syncing");
    await expect(a.page.getByTestId("statusbar-sync")).toHaveText("Syncing…");
    expect((await a.state()).statusBar).toMatch(/ · Syncing…$/);
    await expect(pill(a.page)).toHaveText("Synced", { timeout: 40000 });
    await expect(a.page.getByTestId("statusbar-sync")).toHaveCount(0);
    expect(Buffer.from(host.read(hostPath(A))!).toString("utf8")).toContain("Due Dec 18.");
    host.setDelay(0);

    // Stop again, edit, another PC writes the same note, start: Conflict.
    await host.stop();
    await expect(pill(a.page)).toHaveText("Offline", { timeout: 25000 });
    await editor(a.page).getByText("Book the install").first().click();
    await a.page.keyboard.press("End");
    await a.page.keyboard.type(" Window is Jan 8.");
    await expect(pill(a.page)).toHaveText("Offline, 1 queued", { timeout: 25000 });
    host.externalWrite(hostPath(A), withLine(CONVEYOR, "Reset the side guide", "Reset the side guide to 11-1/2 in.", UPDATED_PC2), { pc: "pc-2" });
    await host.start();
    await expect(pill(a.page)).toHaveText("Conflict · 1", { timeout: 40000 });
    await expect(pill(a.page)).toHaveAttribute("data-state", "conflict");
    const s = await a.state();
    expect(s.sync.state).toBe("conflict");
    expect(s.sync.conflicts.map((c) => c.path)).toEqual([A]);
    await expect(id(a.page, "conflict-window")).toBeVisible({ timeout: 15000 });
    await id(a.page, "conflict-close").click();
    await expect(id(a.page, "conflict-window")).toHaveCount(0);
    await pill(a.page).click();
    await expect(id(a.page, "conflict-window")).toBeVisible();
    await expect(id(a.page, "conflict-path")).toContainText(`${SHARED.name}/${A}`);
    expect(host.writes().filter((w) => w.method === "PUT" && w.status === 200).length, "closing the window and clicking the pill write nothing").toBe(1);
  });
});

test("[T14-4] a host that answers slowly at start shows Syncing until it has answered, then Synced", async () => {
  const host = await startFakeNetting();
  for (const [p, text] of Object.entries(sharedFiles())) host.seed(hostPath(p), text, { pc: "pc-3" });
  host.setDelay(6000);
  try {
    await withApp({ host }, async (a) => {
      await expect(pill(a.page)).toHaveText("Syncing", { timeout: 20000 });
      await expect(pill(a.page)).toHaveAttribute("data-state", "syncing");
      await expect(a.page.getByTestId("statusbar-sync")).toHaveText("Syncing…");
      expect((await a.state()).statusBar).toBe("No note open · Syncing…");
      await expect(pill(a.page)).toHaveText("Synced", { timeout: 40000 });
      expect((await a.state()).statusBar).toBe("No note open");
    });
  } finally {
    await host.stop().catch(() => undefined);
  }
});

test("[T14-5] no secret in settings.json, in any file the app leaves in userData, in state(), in the page, or in the logs: the fake Claude key and the Netting token", async () => {
  await withHostApp(async (a, host) => {
    await expect(pill(a.page)).toHaveText("Synced", { timeout: 20000 });
    await openSettings(a.page);
    await setAll(a.page, CHANGED, FAKE_CLAUDE_KEY);
    await id(a.page, "settings-save").click();
    await expect(id(a.page, "settings-saved")).toBeVisible({ timeout: 10000 });
    expect(Object.values(stored(a)), "the positive control: the fake store holds the key").toContain(FAKE_CLAUDE_KEY);
    // change the key, refuse a save, go through an offline spell: things that log
    await id(a.page, "setting-claude-key").fill(OTHER_CLAUDE_KEY);
    await id(a.page, "settings-save").click();
    await expect(id(a.page, "settings-saved")).toBeVisible({ timeout: 10000 });
    await id(a.page, "setting-font-size").fill("99");
    await id(a.page, "setting-claude-key").fill(FAKE_CLAUDE_KEY);
    await id(a.page, "settings-save").click();
    await expect(id(a.page, "settings-error")).toBeVisible();
    await id(a.page, "settings-cancel").click();
    await id(a.page, "settings-close").click();
    await row(a.page, SHARED.id, A).click();
    await expect(editor(a.page)).toBeVisible();
    await editor(a.page).getByText("Order UHMW").first().click();
    await a.page.keyboard.press("End");
    await a.page.keyboard.type(" Grep line.");
    await expect.poll(async () => (await a.state()).tabs[0]?.dirty, { timeout: 10000 }).toBe(false);
    await host.stop();
    await expect(pill(a.page)).toHaveText(/^Offline/, { timeout: 25000 });
    await host.start();
    await expect(pill(a.page)).toHaveText("Synced", { timeout: 30000 });
    await a.restart();
    await a.page.waitForTimeout(500);

    const secrets: [string, string][] = [["Claude key", FAKE_CLAUDE_KEY], ["other Claude key", OTHER_CLAUDE_KEY], ["Netting token", host.token]];
    for (const [name, secret] of secrets) {
      expect(filesHolding(a.userData, secret), `${name} in userData (settings.json, libraries.json, cache, queue, Chromium's own files)`).toEqual([]);
      expect(readFileSync(join(a.userData, "settings.json"), "utf8"), `${name} in settings.json`).not.toContain(secret);
      expect(JSON.stringify(await a.state()), `${name} in state()`).not.toContain(secret);
      const page = await a.page.evaluate(() => ({ html: document.documentElement.outerHTML, local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }) }));
      for (const [k, v] of Object.entries(page)) expect(v, `${name} in the page's ${k}`).not.toContain(secret);
      expect(a.logs.join("\n"), `${name} in the logs (renderer console, main stdout and stderr)`).not.toContain(secret);
    }
    // the key is in the fake OS store and nowhere else under the test's folders (the library folders hold notes only)
    expect(filesHolding(a.home, FAKE_CLAUDE_KEY)).toEqual([]);
    expect(filesHolding(a.home, OTHER_CLAUDE_KEY)).toEqual([]);
    expect(stored(a)[CLAUDE_ACCOUNT]).toBe(OTHER_CLAUDE_KEY);
    expect(walk(a.userData).some((f) => /settings\.json$/.test(f))).toBe(true);
  });
});

test("[T14-6] Libraries in the real app: add a Local folder, rename it, remove it (the files stay); libraries.json and the sidebar follow, and a restart keeps the result; a folder that is not there is refused", async () => {
  await withApp({ withShared: false }, async (a) => {
    const extra = join(a.home, "Shop notes folder");
    mkdirSync(extra, { recursive: true });
    writeFileSync(join(extra, "Gauge.md"), "# Gauge\n\nCalibrate monthly.\n");
    const libs = () => (JSON.parse(readFileSync(join(a.userData, "libraries.json"), "utf8")) as { libraries: { id: string; name: string; root: string; scope: string }[] }).libraries;
    const rowOf = (name: string) => id(a.page, "lib-row").filter({ has: a.page.getByTestId("lib-name").filter({ hasText: new RegExp(`^${name}$`) }) });
    await openSettings(a.page);

    await id(a.page, "lib-add-path").fill(join(a.home, "no such folder"));
    await id(a.page, "lib-add-name").fill("Nowhere");
    await id(a.page, "lib-add-local").click();
    await expect(id(a.page, "lib-add-error")).toContainText(/does not exist|not found/i);
    expect(libs().map((l) => l.name)).toEqual([LOCAL.name]);

    await id(a.page, "lib-add-path").fill(extra);
    await id(a.page, "lib-add-name").fill("Shop notes");
    await id(a.page, "lib-add-local").click();
    await expect(rowOf("Shop notes")).toBeVisible();
    expect(libs().map((l) => [l.name, l.root, l.scope])).toEqual([[LOCAL.name, a.localRoot, "local"], ["Shop notes", extra, "local"]]);
    await expect.poll(async () => (await a.state()).libraries.map((l) => l.name), { timeout: 8000 }).toEqual([LOCAL.name, "Shop notes"]);
    const newId = libs()[1].id;
    await id(a.page, "settings-close").click();
    await expect(row(a.page, newId, "Gauge.md")).toBeVisible({ timeout: 10000 });

    await openSettings(a.page);
    await rowOf("Shop notes").getByTestId("lib-rename").click();
    await id(a.page, "lib-rename-input").fill("Gauge room");
    await id(a.page, "lib-rename-input").press("Enter");
    await expect(rowOf("Gauge room")).toBeVisible();
    expect(libs()[1]).toMatchObject({ id: newId, name: "Gauge room", root: extra });
    expect(readFileSync(join(extra, ".distill", "library.json"), "utf8"), "a per-device name: the library's own file is not rewritten").not.toContain("Gauge room");

    await a.restart();
    expect((await a.state()).libraries.map((l) => l.name)).toEqual([LOCAL.name, "Gauge room"]);
    await openSettings(a.page);
    await rowOf("Gauge room").getByTestId("lib-remove").click();
    await id(a.page, "lib-remove-confirm").click();
    await expect(id(a.page, "lib-row")).toHaveCount(1);
    expect(libs().map((l) => l.name)).toEqual([LOCAL.name]);
    expect(readFileSync(join(extra, "Gauge.md"), "utf8")).toBe("# Gauge\n\nCalibrate monthly.\n");
    expect(existsSync(join(a.userData, "settings.json")), "library changes are not a settings Save").toBe(false);
  });
});

test("[T14-7] the status bar and state() in the real app: scope badge, library/path, Saved HH:MM, words; state().statusBar is that line", async () => {
  await withApp({ withShared: false }, async (a) => {
    await row(a.page, LOCAL.id, "Alpha.md").click();
    await expect(editor(a.page)).toBeVisible();
    await editor(a.page).click();
    await a.page.keyboard.press("Control+End");
    await a.page.keyboard.type(" Four more words.");
    await expect.poll(async () => (await a.state()).tabs[0].dirty, { timeout: 10000 }).toBe(false);
    await expect(id(a.page, "statusbar-scope")).toHaveText("LOCAL");
    await expect(id(a.page, "statusbar-path")).toHaveText(`${LOCAL.name}/Alpha.md`);
    await expect(id(a.page, "statusbar-saved")).toHaveText(/^Saved \d\d:\d\d$/);
    await expect(id(a.page, "statusbar-words")).toHaveText(/^\d+ words$/);
    const parts = await Promise.all(["statusbar-scope", "statusbar-path", "statusbar-saved", "statusbar-words"].map(async (t) => (await id(a.page, t).innerText()).trim()));
    expect((await a.state()).statusBar).toBe(parts.join(" · "));
  });
});
