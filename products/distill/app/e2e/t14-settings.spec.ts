// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fake4, installFakeBridge4, type T4Seed } from "../test/t4-fake-bridge";
import { installT14, t14, type T14Options } from "../test/t14-fake-bridge";
import { installT8Sync, t8, type T8Snapshot } from "../test/t8-fake-bridge";
import { PC2, SHARED, WIN_MINE, WIN_PATH, WIN_REQUEST } from "../test/t8-fixtures";
import { CHANGED, CLAUDE_ACCOUNT, DEFAULTS, FAKE_CLAUDE_KEY, FAKE_HOST, OTHER_CLAUDE_KEY } from "../test/t14-fixtures";

// T14 acceptance (Lydia, before the code): Settings, the status bar and the sync pill in the browser build (`pnpm e2e`), on the fake bridge with the
// T14 members of test/t14-fake-bridge.ts (`settings`, `libraryAdmin`, a fake OS credential store) and the T8 sync fake for the pill. What lands on disk, what
// survives a restart and what the fake Netting host does are judged by test/t14-*.test.ts and e2e-electron/t14-settings.spec.ts; here the screens.
// Contract and test ids: test/T14-CONTRACT.md. Waits are polls; the only timed waits prove an absence. No real key, host or address: the key is FAKE_CLAUDE_KEY.
test.use({ viewport: { width: 1600, height: 1000 }, actionTimeout: 15_000 });

type SettingsState = { defaultScope: string; netting: { host: string; paired: boolean }; claudeConnection: { enabled: boolean; keySet: boolean }; editor: Record<string, unknown>; pen: Record<string, unknown>; theme: { mode: string; aura: string } };
interface State { theme: string; aura: string; tabs: { id: string; path: string | null; title: string; dirty: boolean; view: string }[]; activeTab: string | null; lastSavedAt: string | null; libraries: { id: string; name: string; scope: string }[]; settings: SettingsState; settingsNotice: string | null; statusBar: string; sync: T8Snapshot }
type Hooked = { __distill?: { state?: () => State } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const pill = (page: Page) => page.getByTestId("sync-pill");
const view = (page: Page) => page.getByTestId("settings-view");
const id = (page: Page, name: string) => page.getByTestId(name);
const noteRow = (page: Page, lib: string, path: string) => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`).getByTestId("note-row");
const ALPHA = "# Alpha\n\nFirst note text here.\n";
const BETA = "# Beta\n\nSecond note text.\n";
const seed = (): T4Seed => ({
  libraries: [
    { id: "lib-local", name: "Plant Notes", scope: "local", files: { "Alpha.md": ALPHA, "Beta.md": BETA } },
    { id: SHARED.id, name: SHARED.name, scope: "shared", files: { [WIN_PATH]: WIN_MINE } },
  ],
  host: "online",
});
const ONLINE: T8Snapshot = { state: "online", queued: 0, conflicts: [] };

async function boot(page: Page, o: { t14?: T14Options | null; sync?: T8Snapshot } = {}) {
  await page.addInitScript(installFakeBridge4, seed());
  await page.addInitScript(installT8Sync, { request: WIN_REQUEST, snapshot: o.sync ?? ONLINE });
  if (o.t14 !== null) await page.addInitScript(installT14, o.t14 ?? {});
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  await expect(noteRow(page, "lib-local", "Alpha.md")).toBeVisible();
}
const openSettings = async (page: Page) => {
  await id(page, "open-settings").click();
  await expect(view(page)).toBeVisible();
};
const openAlpha = async (page: Page) => {
  await noteRow(page, "lib-local", "Alpha.md").click();
  await expect(id(page, "editor")).toBeVisible();
};
/** Put every setting at its CHANGED value in the draft (nothing is saved until Save). The key is typed too if given. */
async function fillAll(page: Page, key?: string) {
  await id(page, "scope-local").click();
  await id(page, "setting-netting-host").fill(FAKE_HOST);
  await id(page, "setting-claude-enabled").check();
  if (key) await id(page, "setting-claude-key").fill(key);
  await id(page, "setting-font-size").fill(String(CHANGED.editor.fontSize));
  await id(page, "setting-line-width").selectOption(CHANGED.editor.lineWidth);
  await id(page, "setting-source-default").check();
  await id(page, "setting-spellcheck").uncheck();
  await id(page, "setting-pen-tool").selectOption(CHANGED.pen.defaultTool);
  await id(page, "setting-pen-pressure").uncheck();
  await id(page, "theme-aura").click();
  await id(page, "setting-aura").selectOption(CHANGED.theme.aura);
}
const px = (l: Locator, prop: string) => l.evaluate((el, p) => parseFloat(getComputedStyle(el).getPropertyValue(p)), prop);
const root = (page: Page) => page.evaluate(() => ({ app: document.documentElement.dataset.appTheme ?? null, aura: document.documentElement.dataset.auraTheme ?? null }));

test.describe("[T14] opening Settings", () => {
  test("a Settings button in the left sidebar opens the Settings view, Close brings the notes back; Ctrl+, opens it too", async ({ page }) => {
    await boot(page);
    await openAlpha(page);
    await openSettings(page);
    await expect(view(page)).toHaveAttribute("role", "region");
    await expect(view(page)).toHaveAttribute("aria-label", "Settings");
    for (const s of ["libraries", "scope", "netting", "claude", "editor", "pen", "theme"]) await expect(id(page, `settings-section-${s}`), s).toBeVisible();
    await id(page, "settings-close").click();
    await expect(view(page)).toHaveCount(0);
    await expect(id(page, "editor")).toContainText("First note text here.");
    await page.keyboard.press("Control+,");
    await expect(view(page)).toBeVisible();
  });

  test("open tabs and their unsaved text are untouched while Settings is open", async ({ page }) => {
    await boot(page);
    await openAlpha(page);
    await id(page, "editor").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" more");
    const before = (await state(page)).tabs;
    await openSettings(page);
    expect((await state(page)).tabs.map((t) => t.path)).toEqual(before.map((t) => t.path));
    await id(page, "settings-close").click();
    await expect(id(page, "editor")).toContainText("more");
    await expect.poll(async () => (await state(page)).tabs[0].dirty, { timeout: 5000 }).toBe(false);
  });

  test("it shows the saved values: the defaults on a new device", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await expect(id(page, "scope-shared")).toBeChecked();
    await expect(id(page, "scope-local")).not.toBeChecked();
    await expect(id(page, "setting-netting-host")).toHaveValue("");
    await expect(id(page, "setting-netting-host")).toHaveAttribute("placeholder", "[netting-host]");
    await expect(id(page, "setting-claude-enabled")).not.toBeChecked();
    await expect(id(page, "setting-claude-key")).toHaveValue("");
    await expect(id(page, "setting-claude-key")).toHaveAttribute("type", "password");
    await expect(id(page, "setting-claude-key-status")).toContainText(/no key/i);
    await expect(id(page, "setting-font-size")).toHaveValue(String(DEFAULTS.editor.fontSize));
    await expect(id(page, "setting-line-width")).toHaveValue("normal");
    await expect(id(page, "setting-source-default")).not.toBeChecked();
    await expect(id(page, "setting-spellcheck")).toBeChecked();
    await expect(id(page, "setting-pen-tool")).toHaveValue("pen");
    await expect(id(page, "setting-pen-pressure")).toBeChecked();
    await expect(id(page, "theme-system")).toBeChecked();
    await expect(id(page, "setting-aura")).toHaveValue("sage");
    await expect(id(page, "setting-pair-status")).toBeVisible();
  });

  test("Save is disabled until something changed; Cancel throws the draft away and the controls show the saved values again", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await expect(id(page, "settings-save")).toBeDisabled();
    await id(page, "setting-font-size").fill("20");
    await expect(id(page, "settings-save")).toBeEnabled();
    await id(page, "theme-dark").click();
    await id(page, "settings-cancel").click();
    await expect(id(page, "setting-font-size")).toHaveValue("15");
    await expect(id(page, "theme-system")).toBeChecked();
    await expect(id(page, "settings-save")).toBeDisabled();
    expect((await root(page)).app).not.toBe("dark");
    expect(await t14(page).saves()).toEqual([]);
  });

  test("the Pair this device button is a stub: it says pairing needs Netting core (A), stores nothing, and state().settings.netting.paired is false", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await id(page, "setting-pair").click();
    await expect(id(page, "setting-pair-status")).toContainText(/netting core/i);
    expect((await state(page)).settings.netting.paired).toBe(false);
    expect(await t14(page).credentialCalls()).toEqual([]);
    expect(await t14(page).saves()).toEqual([]);
  });

  test("a bridge without settings (the web build, older fakes) has no Settings button, and state().settings is the defaults", async ({ page }) => {
    await boot(page, { t14: null });
    await expect(id(page, "open-settings")).toHaveCount(0);
    const s = await state(page);
    expect(s.settings).toEqual({ defaultScope: "shared", netting: { host: "", paired: false }, claudeConnection: { enabled: false, keySet: false }, editor: DEFAULTS.editor, pen: DEFAULTS.pen, theme: DEFAULTS.theme });
    expect(s.settingsNotice).toBeNull();
  });
});

test.describe("[T14] One Save", () => {
  test("every setting changed in the draft goes out in ONE save call; nothing is saved before the click and the result is on screen and in state()", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await fillAll(page);
    expect(await t14(page).saves(), "nothing is sent while the draft is being edited").toEqual([]);
    expect(await t14(page).stored()).toBeNull();
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    const saves = await t14(page).saves();
    expect(saves).toEqual([{ settings: CHANGED, key: "keep" }]);
    expect(await t14(page).stored()).toEqual(CHANGED);
    const s = (await state(page)).settings;
    expect(s).toEqual({ defaultScope: "local", netting: { host: FAKE_HOST, paired: false }, claudeConnection: { enabled: true, keySet: false }, editor: CHANGED.editor, pen: CHANGED.pen, theme: CHANGED.theme });
    await expect(id(page, "settings-save")).toBeDisabled();
  });

  test("a wrong value refuses the whole Save: every wrong field is listed, nothing else is applied or stored, and the draft stays for the fix", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await id(page, "theme-dark").click();
    await id(page, "setting-line-width").selectOption("wide");
    await id(page, "setting-font-size").fill("99");
    await id(page, "setting-netting-host").fill("https://user:pw@netting-host.example/v1");
    await id(page, "settings-save").click();
    await expect(id(page, "settings-error")).toBeVisible();
    await expect(id(page, "settings-error")).toHaveAttribute("role", "alert");
    const fields = await id(page, "settings-error-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-field")).sort());
    expect(fields).toEqual(["editor.fontSize", "netting.host"]);
    for (const e of await id(page, "settings-error-item").all()) expect(((await e.innerText()) ?? "").trim().length).toBeGreaterThan(5);
    expect(await t14(page).stored(), "nothing stored").toBeNull();
    expect((await state(page)).settings.theme.mode, "the valid changes are not applied either").toBe("system");
    expect((await root(page)).app).not.toBe("dark");
    await expect(id(page, "settings-saved")).toHaveCount(0);
    // the draft is still there; fix the two and Save once more: all of it lands together
    await expect(id(page, "theme-dark")).toBeChecked();
    await expect(id(page, "setting-line-width")).toHaveValue("wide");
    await id(page, "setting-font-size").fill("18");
    await id(page, "setting-netting-host").fill(FAKE_HOST);
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    await expect(id(page, "settings-error")).toHaveCount(0);
    const stored = (await t14(page).stored()) as Record<string, Record<string, unknown>>;
    expect(stored.editor).toEqual({ ...DEFAULTS.editor, fontSize: 18, lineWidth: "wide" });
    expect(stored.theme.mode).toBe("dark");
    expect(stored.netting.host).toBe(FAKE_HOST);
    expect((await root(page)).app).toBe("dark");
  });

  test("the credential store refusing the key refuses the whole Save: the error names the key, no setting is applied, the old ones stay stored", async ({ page }) => {
    await boot(page, { t14: { stored: DEFAULTS } });
    await t14(page).failCredentialSet();
    await openSettings(page);
    await fillAll(page, FAKE_CLAUDE_KEY);
    await id(page, "settings-save").click();
    await expect(id(page, "settings-error")).toBeVisible();
    expect(await id(page, "settings-error-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-field")))).toEqual(["claudeKey"]);
    expect(await t14(page).stored()).toEqual(DEFAULTS);
    expect(await t14(page).credentials()).toEqual({});
    expect((await state(page)).settings.editor).toEqual(DEFAULTS.editor);
    expect((await root(page)).aura).not.toBe("umber");
    expect((await state(page)).settings.theme).toEqual(DEFAULTS.theme);
    expect(await page.evaluate(() => document.body.innerText)).not.toContain(FAKE_CLAUDE_KEY);
    // the store is back: the same Save, unchanged, now works
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    expect(await t14(page).stored()).toEqual(CHANGED);
    expect(await t14(page).credentials()).toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
  });

  test("the settings file failing to write refuses the whole Save too, and the key is not left in the store", async ({ page }) => {
    await boot(page, { t14: { stored: DEFAULTS, credentials: { [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY } } });
    await t14(page).failSettingsWrite();
    await openSettings(page);
    await fillAll(page, OTHER_CLAUDE_KEY);
    await id(page, "settings-save").click();
    await expect(id(page, "settings-error")).toBeVisible();
    expect(await t14(page).stored()).toEqual(DEFAULTS);
    expect(await t14(page).credentials()).toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    expect((await state(page)).settings.defaultScope).toBe("shared");
  });
});

test.describe("[T14] the Claude connection and the credential bridge", () => {
  test("the key typed is sent with the Save to the fake credential store only; it is then cleared from the field, and appears nowhere in the page", async ({ page }) => {
    const logs: string[] = [];
    page.on("console", (m) => logs.push(m.text()));
    await boot(page);
    await openSettings(page);
    await id(page, "setting-claude-enabled").check();
    await id(page, "setting-claude-key").fill(FAKE_CLAUDE_KEY);
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    expect(await t14(page).credentials()).toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    expect((await t14(page).saves())[0].key).toBe("set");
    expect(await t14(page).stored(), "the settings file's contents hold no key").toEqual({ ...DEFAULTS, claudeConnection: { enabled: true } });
    expect(JSON.stringify(await t14(page).stored())).not.toContain(FAKE_CLAUDE_KEY);
    await expect(id(page, "setting-claude-key")).toHaveValue("");
    await expect(id(page, "setting-claude-key-status")).toContainText(/stored/i);
    expect((await state(page)).settings.claudeConnection).toEqual({ enabled: true, keySet: true });
    // the grep test, in the page: state(), the text and html, both web storages, the console, and everything the bridge ever answered
    expect(JSON.stringify(await state(page))).not.toContain(FAKE_CLAUDE_KEY);
    const dump = await page.evaluate(() => ({ text: document.body.innerText, html: document.documentElement.outerHTML, local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }) }));
    for (const [k, v] of Object.entries(dump)) expect(v, k).not.toContain(FAKE_CLAUDE_KEY);
    expect(await t14(page).replies()).not.toContain(FAKE_CLAUDE_KEY);
    expect(logs.join("\n")).not.toContain(FAKE_CLAUDE_KEY);
  });

  test("a Save with the key field empty keeps the stored key (no credential call at all)", async ({ page }) => {
    await boot(page, { t14: { stored: DEFAULTS, credentials: { [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY } } });
    await openSettings(page);
    await expect(id(page, "setting-claude-key-status")).toContainText(/stored/i);
    await id(page, "setting-font-size").fill("17");
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    expect((await t14(page).saves()).map((s) => s.key)).toEqual(["keep"]);
    expect(await t14(page).credentialCalls()).toEqual([]);
    expect((await state(page)).settings.claudeConnection.keySet).toBe(true);
  });

  test("Remove key removes it from the store on Save (not before), and the status goes back to no key", async ({ page }) => {
    await boot(page, { t14: { stored: DEFAULTS, credentials: { [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY } } });
    await openSettings(page);
    await id(page, "setting-claude-key-remove").click();
    expect(await t14(page).credentials(), "still there until Save").toEqual({ [CLAUDE_ACCOUNT]: FAKE_CLAUDE_KEY });
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    expect(await t14(page).credentials()).toEqual({});
    expect((await t14(page).saves()).map((s) => s.key)).toEqual(["remove"]);
    await expect(id(page, "setting-claude-key-status")).toContainText(/no key/i);
    expect((await state(page)).settings.claudeConnection.keySet).toBe(false);
  });

  test("a key with a space is refused as the field claudeKey, and nothing is stored", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await id(page, "setting-claude-key").fill("FAKE KEY WITH SPACES");
    await id(page, "settings-save").click();
    expect(await id(page, "settings-error-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-field")))).toEqual(["claudeKey"]);
    expect(await t14(page).credentials()).toEqual({});
  });
});

test.describe("[T14] editor settings are applied to the editor", () => {
  async function saveEditor(page: Page, set: () => Promise<void>) {
    await openSettings(page);
    await set();
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    await id(page, "settings-close").click();
    await expect(view(page)).toHaveCount(0);
  }

  test("font size: the text of an open note changes at once, in live preview and in Source", async ({ page }) => {
    await boot(page);
    await openAlpha(page);
    await saveEditor(page, async () => void (await id(page, "setting-font-size").fill("21")));
    expect(await px(id(page, "editor"), "font-size")).toBe(21);
    await page.keyboard.press("Control+e");
    await expect.poll(async () => (await state(page)).tabs[0].view).toBe("source");
    expect(await px(id(page, "editor"), "font-size")).toBe(21);
    await page.keyboard.press("Control+e");
    await saveEditor(page, async () => void (await id(page, "setting-font-size").fill("13")));
    expect(await px(id(page, "editor"), "font-size")).toBe(13);
  });

  test("line width: narrow, normal and wide set the width of the page card to 600, 680 and 760 px", async ({ page }) => {
    await boot(page);
    await openAlpha(page);
    for (const [w, want] of [["narrow", 600], ["wide", 760], ["normal", 680]] as const) {
      await saveEditor(page, async () => void (await id(page, "setting-line-width").selectOption(w)));
      const b = (await id(page, "editor-page").boundingBox())!;
      expect(Math.abs(b.width - want), `${w}: ${b.width}`).toBeLessThanOrEqual(2);
    }
  });

  test("spell check: the editor's spellcheck attribute follows the setting, in the note already open", async ({ page }) => {
    await boot(page);
    await openAlpha(page);
    await expect(id(page, "editor")).toHaveAttribute("spellcheck", "true");
    await saveEditor(page, async () => void (await id(page, "setting-spellcheck").uncheck()));
    await expect(id(page, "editor")).toHaveAttribute("spellcheck", "false");
    await saveEditor(page, async () => void (await id(page, "setting-spellcheck").check()));
    await expect(id(page, "editor")).toHaveAttribute("spellcheck", "true");
  });

  test("Source by default: notes opened afterwards (and new notes) start in Source; the tab already open keeps its view; turning it off goes back to live", async ({ page }) => {
    await boot(page);
    await openAlpha(page);
    await saveEditor(page, async () => void (await id(page, "setting-source-default").check()));
    await noteRow(page, "lib-local", "Beta.md").click();
    await expect.poll(async () => (await state(page)).tabs.map((t) => [t.title, t.view])).toEqual([["Alpha", "live"], ["Beta", "source"]]);
    await page.keyboard.press("Control+n");
    await expect.poll(async () => (await state(page)).tabs.length).toBe(3);
    expect((await state(page)).tabs[2].view).toBe("source");
    await saveEditor(page, async () => void (await id(page, "setting-source-default").uncheck()));
    await page.keyboard.press("Control+n");
    await expect.poll(async () => (await state(page)).tabs.length).toBe(4);
    expect((await state(page)).tabs[3].view).toBe("live");
  });

  test("default scope: with nothing selected in the sidebar, a new note goes to a Shared library when the default is Shared, and to a Local one when it is Local", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await id(page, "scope-local").click();
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    await id(page, "settings-close").click();
    await page.keyboard.press("Control+n");
    await expect(id(page, "editor")).toBeVisible();
    await page.keyboard.type("made while the default is Local");
    await expect.poll(async () => (await fake4(page).ops()).filter((o) => o.op === "create").map((o) => o.library), { timeout: 8000 }).toEqual(["lib-local"]);
  });

  test("default scope Shared (the default): the new note goes to the Shared library", async ({ page }) => {
    await boot(page);
    await page.keyboard.press("Control+n");
    await expect(id(page, "editor")).toBeVisible();
    expect((await state(page)).settings.defaultScope).toBe("shared");
    await page.keyboard.type("made while the default is Shared");
    await expect.poll(async () => (await fake4(page).ops()).filter((o) => o.op === "create").map((o) => o.library), { timeout: 8000 }).toEqual([SHARED.id]);
  });
});

test.describe("[T14] theme", () => {
  test("Light, Dark and Aura with a ground apply on Save (not before) and state().theme and state().aura follow", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await id(page, "theme-dark").click();
    expect((await root(page)).app, "not before Save").not.toBe("dark");
    await id(page, "settings-save").click();
    await expect(id(page, "settings-saved")).toBeVisible();
    expect(await root(page)).toEqual({ app: "dark", aura: null });
    expect((await state(page)).theme).toBe("dark");
    await id(page, "theme-light").click();
    await id(page, "settings-save").click();
    await expect.poll(async () => (await root(page)).app).toBe("light");
    await id(page, "theme-aura").click();
    await id(page, "setting-aura").selectOption("cobalt");
    await id(page, "settings-save").click();
    await expect.poll(async () => root(page)).toEqual({ app: "aura", aura: "cobalt" });
    const s = await state(page);
    expect([s.theme, s.aura]).toEqual(["aura", "cobalt"]);
    expect(s.settings.theme).toEqual({ mode: "aura", aura: "cobalt" });
    expect((await t14(page).stored() as { theme: unknown }).theme).toEqual({ mode: "aura", aura: "cobalt" });
  });

  test.describe("System follows the computer", () => {
    test.describe("a dark computer", () => {
      test.use({ colorScheme: "dark" });
      test("System gives Dark", async ({ page }) => {
        await boot(page);
        await expect.poll(async () => root(page)).toEqual({ app: "dark", aura: null });
        expect((await state(page)).settings.theme).toEqual({ mode: "system", aura: "sage" });
      });
    });
    test.describe("a light computer", () => {
      test.use({ colorScheme: "light" });
      test("System gives the Aura look with the Paper ground", async ({ page }) => {
        await boot(page);
        await expect.poll(async () => root(page)).toEqual({ app: "aura", aura: "paper" });
        expect((await state(page)).settings.theme).toEqual({ mode: "system", aura: "sage" });
      });
    });
  });

  test("the Appearance dialog still works and now saves the theme in the settings too; Settings then shows it", async ({ page }) => {
    await boot(page);
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("dialog", { name: "Appearance" }).getByRole("button", { name: "Dark", exact: true }).click();
    expect((await root(page)).app).toBe("dark");
    await expect.poll(async () => ((await t14(page).stored()) as { theme?: { mode: string } } | null)?.theme?.mode).toBe("dark");
    expect((await state(page)).settings.theme.mode).toBe("dark");
    await page.getByRole("dialog", { name: "Appearance" }).getByRole("button", { name: "Close" }).click();
    await openSettings(page);
    await expect(id(page, "theme-dark")).toBeChecked();
  });

  test("a theme saved on this device is the one the next start shows (the stored settings are applied on load)", async ({ page }) => {
    await boot(page, { t14: { stored: CHANGED as never } });
    expect(await root(page)).toEqual({ app: "aura", aura: "umber" });
    const s = await state(page);
    expect([s.theme, s.aura]).toEqual(["aura", "umber"]);
    expect(s.settings.editor).toEqual(CHANGED.editor);
  });
});

test.describe("[T14] Libraries (the T3 API)", () => {
  const rows = (page: Page) => id(page, "lib-row");
  const rowOf = (page: Page, name: string) => rows(page).filter({ has: page.getByTestId("lib-name").filter({ hasText: new RegExp(`^${name}$`) }) });

  test("the rows are the libraries this device has, with their scope", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    expect(await rows(page).evaluateAll((els) => els.map((e) => [e.querySelector('[data-testid="lib-name"]')?.textContent?.trim(), e.querySelector('[data-testid="lib-scope"]')?.textContent?.trim()]))).toEqual([["Plant Notes", "Local"], ["Plant", "Shared"]]);
  });

  test("add a Local library by folder and name: it is a row, it is in the sidebar and in state().libraries at once; no Save is needed", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await id(page, "lib-add-path").fill("/tmp/distill-shop-notes");
    await id(page, "lib-add-name").fill("Shop notes");
    await id(page, "lib-add-local").click();
    await expect(rowOf(page, "Shop notes")).toBeVisible();
    await expect(rowOf(page, "Shop notes").getByTestId("lib-scope")).toHaveText("Local");
    expect(await t14(page).libraryOps()).toEqual([{ op: "add", name: "Shop notes", root: "/tmp/distill-shop-notes", scope: "local" }]);
    await expect.poll(async () => (await state(page)).libraries.map((l) => [l.name, l.scope]), { timeout: 5000 }).toContainEqual(["Shop notes", "local"]);
    await expect(id(page, "settings-save")).toBeDisabled();
    expect(await t14(page).saves()).toEqual([]);
    await expect(id(page, "lib-add-path")).toHaveValue("");
    await expect(id(page, "lib-add-name")).toHaveValue("");
    await id(page, "settings-close").click();
    await expect(page.getByText("Shop notes", { exact: true }).first()).toBeVisible();
  });

  test("add a Shared library", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await id(page, "lib-add-path").fill("Shared/Office");
    await id(page, "lib-add-name").fill("Office");
    await id(page, "lib-add-shared").click();
    await expect(rowOf(page, "Office").getByTestId("lib-scope")).toHaveText("Shared");
    await expect.poll(async () => (await state(page)).libraries.map((l) => [l.name, l.scope]), { timeout: 5000 }).toContainEqual(["Office", "shared"]);
  });

  test("a folder that does not exist, the same folder twice and an empty path are refused in place with the reason; the list does not change", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await id(page, "lib-add-path").fill("/tmp/missing-folder");
    await id(page, "lib-add-name").fill("Gone");
    await id(page, "lib-add-local").click();
    await expect(id(page, "lib-add-error")).toContainText(/does not exist|not found/i);
    await expect(id(page, "lib-add-error")).toHaveAttribute("role", "alert");
    await id(page, "lib-add-path").fill("/tmp/twice");
    await id(page, "lib-add-name").fill("Twice");
    await id(page, "lib-add-local").click();
    await expect(rowOf(page, "Twice")).toBeVisible();
    await id(page, "lib-add-path").fill("/tmp/twice");
    await id(page, "lib-add-name").fill("Twice again");
    await id(page, "lib-add-local").click();
    await expect(id(page, "lib-add-error")).toContainText(/already/i);
    await id(page, "lib-add-path").fill("");
    await id(page, "lib-add-local").click();
    await expect(id(page, "lib-add-error")).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
  });

  test("rename: the row, the sidebar and state().libraries change; Escape cancels; an empty name is refused", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await rowOf(page, "Plant Notes").getByTestId("lib-rename").click();
    const input = id(page, "lib-rename-input");
    await expect(input).toHaveValue("Plant Notes");
    await input.fill("Escaped");
    await input.press("Escape");
    await expect(rowOf(page, "Plant Notes")).toBeVisible();
    await rowOf(page, "Plant Notes").getByTestId("lib-rename").click();
    await id(page, "lib-rename-input").fill("   ");
    await id(page, "lib-rename-input").press("Enter");
    await expect(id(page, "settings-error").or(id(page, "lib-rename-error"))).toBeVisible();
    await expect(id(page, "lib-rename-input")).toBeVisible();
    expect((await t14(page).libraryOps()).filter((o) => o.op === "rename" && o.name?.trim() === "")).toEqual([]);
    await id(page, "lib-rename-input").fill("Shop floor");
    await id(page, "lib-rename-input").press("Enter");
    await expect(rowOf(page, "Shop floor")).toBeVisible();
    expect((await t14(page).libraryOps()).filter((o) => o.op === "rename").pop()).toEqual({ op: "rename", id: "lib-local", name: "Shop floor" });
    await expect.poll(async () => (await state(page)).libraries.map((l) => l.name), { timeout: 5000 }).toEqual(["Shop floor", "Plant"]);
    await id(page, "settings-close").click();
    await expect(page.getByText("Shop floor", { exact: true }).first()).toBeVisible();
  });

  test("remove asks first (the files stay); Cancel keeps the library, Remove takes it out of the list, the sidebar and state().libraries", async ({ page }) => {
    await boot(page);
    await openSettings(page);
    await rowOf(page, "Plant").getByTestId("lib-remove").click();
    await expect(id(page, "lib-remove-confirm")).toBeVisible();
    await expect(id(page, "lib-remove-text")).toContainText(/files stay/i);
    await id(page, "lib-remove-cancel").click();
    await expect(rowOf(page, "Plant")).toBeVisible();
    expect((await t14(page).libraryOps()).filter((o) => o.op === "remove")).toEqual([]);
    await rowOf(page, "Plant").getByTestId("lib-remove").click();
    await id(page, "lib-remove-confirm").click();
    await expect(rows(page)).toHaveCount(1);
    expect((await t14(page).libraryOps()).filter((o) => o.op === "remove")).toEqual([{ op: "remove", id: SHARED.id }]);
    await expect.poll(async () => (await state(page)).libraries.map((l) => l.name), { timeout: 5000 }).toEqual(["Plant Notes"]);
  });
});

test.describe("[T14] a bad settings file", () => {
  const NOTICE = "Settings could not be read, so the defaults are used. The damaged file was kept as settings.bad.json.";

  test("the notice is shown on start with the file name, can be dismissed, and state().settingsNotice carries it until then; the defaults are in use", async ({ page }) => {
    await boot(page, { t14: { notice: NOTICE } });
    await expect(id(page, "settings-notice")).toBeVisible();
    await expect(id(page, "settings-notice")).toHaveAttribute("role", "status");
    await expect(id(page, "settings-notice")).toContainText("settings.bad.json");
    expect((await state(page)).settingsNotice).toContain("settings.bad.json");
    expect((await state(page)).settings.editor).toEqual(DEFAULTS.editor);
    await id(page, "settings-notice-dismiss").click();
    await expect(id(page, "settings-notice")).toHaveCount(0);
    expect((await state(page)).settingsNotice).toBeNull();
  });

  test("no notice on a good start", async ({ page }) => {
    await boot(page);
    await expect(id(page, "settings-notice")).toHaveCount(0);
    expect((await state(page)).settingsNotice).toBeNull();
  });
});

test.describe("[T14] the sync pill", () => {
  const SNAPSHOTS: [string, T8Snapshot, string][] = [
    ["no-host", { state: "no-host", queued: 0, conflicts: [] }, "No Netting host"],
    ["online", { state: "online", queued: 0, conflicts: [] }, "Synced"],
    ["syncing", { state: "syncing", queued: 0, conflicts: [] }, "Syncing"],
    ["offline", { state: "offline", queued: 3, conflicts: [] }, "Offline, 3 queued"],
    ["conflict", { state: "conflict", queued: 0, conflicts: [{ library: SHARED.id, path: WIN_PATH, mineRev: "r41", theirsRev: "r42", theirsPC: PC2, detectedAt: "2026-12-14T10:00:00.000Z" }] }, "Conflict · 1"],
  ];

  test("it shows each of the five states with its text, and says which one in data-state; state().sync is the same snapshot", async ({ page }) => {
    await boot(page);
    for (const [name, snap, text] of SNAPSHOTS) {
      await t8.set(page, snap);
      await expect(pill(page), name).toHaveText(text);
      await expect(pill(page), name).toHaveAttribute("data-state", name);
      expect((await state(page)).sync).toEqual(snap);
      if (name === "conflict") await page.keyboard.press("Escape"); // the conflict window opens by itself (T8)
    }
  });

  test("it never shows two states at once: Offline with nothing queued says 'Offline', with one 'Offline, 1 queued'", async ({ page }) => {
    await boot(page);
    await t8.set(page, { state: "offline", queued: 0, conflicts: [] });
    await expect(pill(page)).toHaveText("Offline");
    await expect(pill(page)).toHaveAttribute("data-state", "offline");
    await t8.set(page, { state: "offline", queued: 1, conflicts: [] });
    await expect(pill(page)).toHaveText("Offline, 1 queued");
  });

  test("a click on Conflict opens the first conflict (the window of T8); in every other state a click opens nothing", async ({ page }) => {
    await boot(page);
    const second = { library: SHARED.id, path: "Projects/Other note.md", mineRev: "r7", theirsRev: "r8", theirsPC: PC2, detectedAt: "2026-12-14T10:05:00.000Z" };
    const first = (SNAPSHOTS[4][1] as T8Snapshot).conflicts[0];
    await t8.set(page, { state: "conflict", queued: 0, conflicts: [first, second] });
    await expect(pill(page)).toHaveText("Conflict · 2");
    await expect(id(page, "conflict-window")).toBeVisible(); // T8: a new conflict opens it by itself
    await id(page, "conflict-close").click();
    await expect(id(page, "conflict-window")).toHaveCount(0);
    expect(await pill(page).evaluate((el) => el.tagName)).toBe("BUTTON");
    await pill(page).click();
    await expect(id(page, "conflict-window")).toBeVisible();
    await expect(id(page, "conflict-path")).toContainText(`${SHARED.name}/${WIN_PATH}`);
    await page.keyboard.press("Escape");
    await expect(id(page, "conflict-window")).toHaveCount(0);
    for (const snap of [SNAPSHOTS[1][1], SNAPSHOTS[2][1], SNAPSHOTS[3][1], SNAPSHOTS[0][1]]) {
      await t8.set(page, snap);
      await pill(page).click({ force: true });
      await page.waitForTimeout(250);
      await expect(id(page, "conflict-window")).toHaveCount(0);
    }
  });

  test("the keyboard opens it too: Tab to the Conflict pill and Enter", async ({ page }) => {
    await boot(page);
    await t8.set(page, SNAPSHOTS[4][1]);
    await expect(id(page, "conflict-window")).toBeVisible();
    await id(page, "conflict-close").click();
    await pill(page).focus();
    await page.keyboard.press("Enter");
    await expect(id(page, "conflict-window")).toBeVisible();
  });
});

test.describe("[T14] the status bar", () => {
  const bar = (page: Page) => id(page, "status-bar");
  const hhmm = (iso: string) => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  test("no note open: 'No note open'; the state() text says the same", async ({ page }) => {
    await boot(page);
    await expect(bar(page)).toContainText("No note open");
    expect((await state(page)).statusBar).toBe("No note open");
    await expect(id(page, "statusbar-scope")).toHaveCount(0);
  });

  test("a saved Local note: scope badge, library/path, Saved HH:MM, word count: each in its own element, and state().statusBar is the line joined by ' · '", async ({ page }) => {
    await boot(page);
    await openAlpha(page);
    await id(page, "editor").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Plus four words.");
    await expect.poll(async () => (await state(page)).lastSavedAt, { timeout: 8000 }).not.toBeNull();
    await expect.poll(async () => (await state(page)).tabs[0].dirty, { timeout: 8000 }).toBe(false);
    const s = await state(page);
    const saved = hhmm(s.lastSavedAt!);
    await expect(id(page, "statusbar-scope")).toHaveText("LOCAL");
    await expect(id(page, "statusbar-path")).toHaveText("Plant Notes/Alpha.md");
    await expect(id(page, "statusbar-saved")).toHaveText(`Saved ${saved}`);
    await expect(id(page, "statusbar-words")).toHaveText(/^\d+ words$/);
    const words = (await id(page, "statusbar-words").innerText()).trim();
    expect(s.statusBar).toBe(`LOCAL · Plant Notes/Alpha.md · Saved ${saved} · ${words}`);
    await expect(id(page, "statusbar-sync")).toHaveCount(0);
  });

  test("a Shared note: SHARED and the library's name in front of the path", async ({ page }) => {
    await boot(page);
    await noteRow(page, SHARED.id, WIN_PATH).click();
    await expect(id(page, "editor")).toBeVisible();
    await expect(id(page, "statusbar-scope")).toHaveText("SHARED");
    await expect(id(page, "statusbar-path")).toHaveText(`${SHARED.name}/${WIN_PATH}`);
    expect((await state(page)).statusBar).toMatch(new RegExp(`^SHARED · ${SHARED.name}/${WIN_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · \\d+ words$`));
  });

  test("a new note that is not saved yet says so, with no 'Saved'", async ({ page }) => {
    await boot(page);
    await page.keyboard.press("Control+n");
    await expect(id(page, "editor")).toBeVisible();
    await expect(bar(page)).toContainText("Not saved yet");
    expect((await state(page)).statusBar).toMatch(/^Not saved yet · \d+ words?$/);
    await expect(id(page, "statusbar-saved")).toHaveCount(0);
  });

  test("during a sync it says 'Syncing…', offline 'Offline, n queued', and nothing when synced: in the bar and at the end of state().statusBar", async ({ page }) => {
    await boot(page);
    await openAlpha(page);
    const base = (await state(page)).statusBar;
    await t8.set(page, { state: "syncing", queued: 0, conflicts: [] });
    await expect(id(page, "statusbar-sync")).toHaveText("Syncing…");
    expect((await state(page)).statusBar).toBe(`${base} · Syncing…`);
    await t8.set(page, { state: "offline", queued: 2, conflicts: [] });
    await expect(id(page, "statusbar-sync")).toHaveText("Offline, 2 queued");
    expect((await state(page)).statusBar).toBe(`${base} · Offline, 2 queued`);
    await t8.set(page, { state: "online", queued: 0, conflicts: [] });
    await expect(id(page, "statusbar-sync")).toHaveCount(0);
    expect((await state(page)).statusBar).toBe(base);
  });

  test("the sync part shows with no note open too", async ({ page }) => {
    await boot(page);
    await t8.set(page, { state: "offline", queued: 4, conflicts: [] });
    await expect(id(page, "statusbar-sync")).toHaveText("Offline, 4 queued");
    expect((await state(page)).statusBar).toBe("No note open · Offline, 4 queued");
  });
});
