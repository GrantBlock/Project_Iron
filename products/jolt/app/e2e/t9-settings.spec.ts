// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { AGENT_URL, APP_PATH, CORE_PORT, agentClips, control } from "./fakes-control";
import { mkClip, seed } from "./t6-helpers";
import { CARDS, CODE_RE, MIB, SECTIONS, agentApi, card, field, fill, hooked, openSettings, save, saveOk, secretShapes, settingsView } from "./t9-helpers";

// T9 acceptance (Lydia, written before the code), browser build (`pnpm e2e`, fake Agent :17811 on core :17810).
// Contract: test/T9-CONTRACT.md. The Settings view opens from the title-bar button "Settings", has the cards Netting, Device,
// Clipboard, Appearance, About and one Save for the view. Values persist in localStorage `jolt.settings`; limits and the denylist
// reach the fake Agent (PUT /v1/settings/clips, PUT /v1/settings/filter); the enrolment code comes from GET /v1/enrol/code and is
// never stored.

const agent = agentApi(AGENT_URL);
const SETTINGS_KEY = "jolt.settings";
const stored = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null") as Record<string, unknown> | null, SETTINGS_KEY);
const jolt = (page: Page) => page.evaluate(() => (window as unknown as { __jolt: { state(): unknown } }).__jolt.state());

async function openApp(page: Page, path = APP_PATH): Promise<void> {
  await page.goto(path);
  await hooked(page);
  await openSettings(page);
}

let originalFilter: { denylist: string[]; extraPatterns: string[] };
test.beforeAll(async () => {
  originalFilter = await agent.filter();
});
test.afterEach(async () => {
  await control("core/start");
  await agent.resetClipLimits();
  await agent.putFilter(originalFilter);
  await agent.setEnrolled(false);
  await agentClips.clear();
});

test.describe("T9 settings, browser (desktop 1440 x 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("opens from the title bar; the cards are Netting, Device, Clipboard, Appearance, About, in that order; Close and Escape go back", async ({ page }) => {
    await page.goto(APP_PATH);
    await hooked(page);
    await expect(settingsView(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(settingsView(page)).toBeVisible();
    await expect(settingsView(page)).toHaveAttribute("aria-label", "Settings");
    await expect(settingsView(page).locator('[data-testid="settings-card"]')).toHaveCount(5);
    await expect(settingsView(page).locator('[data-testid="settings-card"] h3')).toHaveText([...CARDS]);
    // UPDATED T9 (test defect, Planner-approved): a strict-mode assertion on five cards; the five values are compared in order below.
    const sections = await settingsView(page).locator('[data-testid="settings-card"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-section")));
    expect(sections).toEqual([...SECTIONS]);
    await expect(page.getByTestId("col-files")).toBeHidden();
    await expect(page.getByTestId("netting-pill")).toBeVisible(); // title bar and status bar stay
    await page.getByTestId("settings-close").click();
    await expect(settingsView(page)).toHaveCount(0);
    await expect(page.getByTestId("col-files")).toBeVisible();
    await page.getByTestId("open-settings").click();
    await expect(settingsView(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settingsView(page)).toHaveCount(0);
  });

  test("the fields have their labels, the Appearance popover of T1 is still there", async ({ page }) => {
    await openApp(page);
    await expect(page.getByLabel("Agent address")).toBeVisible();
    await expect(page.getByLabel("History size")).toBeVisible();
    await expect(page.getByLabel("Size limit (MB)")).toBeVisible();
    await expect(page.getByLabel("App to ignore")).toBeVisible();
    for (const id of ["settings-agent-address", "settings-history-size", "settings-size-limit", "denylist-input"]) {
      expect(await field(page, id).getAttribute("type")).toBe("text");
    }
    await expect(page.getByRole("button", { name: "Appearance", exact: true })).toHaveCount(1);
  });

  test.describe("Netting", () => {
    test("with no saved address and no ?agent= the field shows the default 127.0.0.1:3800", async ({ page }) => {
      await openApp(page, "/");
      await expect(field(page, "settings-agent-address")).toHaveValue("127.0.0.1:3800");
    });

    test("on the fake Agent the field shows the address in use, the core address is read only, the status line follows the pill", async ({ page }) => {
      await openApp(page);
      await expect(field(page, "settings-agent-address")).toHaveValue("127.0.0.1:17811");
      await expect(field(page, "settings-netting-status")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
      await expect(field(page, "settings-netting-status")).toHaveText(/^\s*connected\s*$/);
      await expect(field(page, "settings-core-address")).toHaveText(`127.0.0.1:${CORE_PORT}`);
      await expect(field(page, "settings-core-address")).not.toBeEditable();
      // saving something else does not write the address in use
      await fill(page, "settings-history-size", "8");
      await saveOk(page);
      expect((await stored(page))?.agentAddress).toBe("127.0.0.1:3800");
    });

    test("stopping the core turns the status line unreachable with the pill, and back", async ({ page }) => {
      await openApp(page);
      await expect(field(page, "settings-netting-status")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
      await control("core/stop");
      await expect(field(page, "settings-netting-status")).toHaveAttribute("data-state", "unreachable", { timeout: 6000 });
      await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable");
      await control("core/start");
      await expect(field(page, "settings-netting-status")).toHaveAttribute("data-state", "connected", { timeout: 6000 });
    });

    test("an Agent that does not answer: status unreachable, core address a dash, no enrolment code", async ({ page }) => {
      await openApp(page, `/?agent=${encodeURIComponent("http://127.0.0.1:17899")}`);
      await expect(field(page, "settings-netting-status")).toHaveAttribute("data-state", "unreachable", { timeout: 6000 });
      await expect(field(page, "settings-core-address")).toHaveText(/^\s*—\s*$/);
      await expect(field(page, "settings-enrol-code")).toHaveCount(0);
    });

    test("a good address is saved in localStorage and shown after a reload (without ?agent=)", async ({ page }) => {
      await openApp(page);
      await fill(page, "settings-agent-address", " LocalHost:3801 ");
      await saveOk(page);
      await expect(field(page, "settings-agent-address")).toHaveValue("localhost:3801");
      expect(await stored(page)).toMatchObject({ agentAddress: "localhost:3801" });
      await page.goto("/");
      await hooked(page);
      await openSettings(page);
      await expect(field(page, "settings-agent-address")).toHaveValue("localhost:3801");
    });

    for (const bad of ["192.168.1.5:3800", "example.com:3800", "0.0.0.0:3800", "127.0.0.1:99999", "127.0.0.1:0", "127.0.0.1:abc", "127.0.0.1", "http://127.0.0.1:3800", "127.0.0.1.evil.test:3800", ""]) {
      test(`the address ${JSON.stringify(bad)} is refused with a message and nothing is saved`, async ({ page }) => {
        await openApp(page);
        await fill(page, "settings-history-size", "6"); // a valid change in the same view must not be saved either
        await fill(page, "settings-agent-address", bad);
        await save(page);
        const err = field(page, "settings-error-agent");
        await expect(err).toBeVisible();
        await expect(err).toHaveAttribute("role", "alert");
        await expect(err).toHaveText(/\S{3,}/);
        await expect(field(page, "settings-agent-address")).toHaveAttribute("aria-invalid", "true");
        await expect(field(page, "settings-agent-address")).toHaveValue(bad);
        await expect(page.getByTestId("settings-status")).not.toHaveText(/Saved/);
        expect(await stored(page)).toBeNull();
        expect((await agent.clipLimits()).historyMax).toBe(10);
      });
    }

    test("a refused address names the reason: loopback, or the port range", async ({ page }) => {
      await openApp(page);
      await fill(page, "settings-agent-address", "192.168.1.5:3800");
      await save(page);
      await expect(field(page, "settings-error-agent")).toContainText(/loopback/i);
      await fill(page, "settings-agent-address", "127.0.0.1:70000");
      await save(page);
      await expect(field(page, "settings-error-agent")).toContainText("1 to 65535");
    });
  });

  test.describe("Device", () => {
    test("shows the one-time code from the Agent, Not enrolled; the code is never stored anywhere", async ({ page }) => {
      await openApp(page);
      const code = field(page, "settings-enrol-code");
      await expect(code).toBeVisible();
      const text = ((await code.textContent()) ?? "").trim();
      expect(text).toMatch(CODE_RE);
      expect(text).toBe((await agent.enrolCode()).code);
      await expect(field(page, "settings-enrolled")).toHaveAttribute("data-enrolled", "false");
      await expect(field(page, "settings-enrolled")).toHaveText(/Not enrolled/);
      // a Save, a reload, the hook: the code is in none of them
      await fill(page, "settings-history-size", "9");
      await saveOk(page);
      const where = await page.evaluate(() => {
        const dump = (s: Storage) => Object.entries({ ...s }).map(([k, v]) => `${k}=${v}`).join("\n");
        return { local: dump(localStorage), session: dump(sessionStorage), cookie: document.cookie, hook: JSON.stringify((window as unknown as { __jolt: { state(): unknown } }).__jolt.state()), url: location.href };
      });
      for (const [name, value] of Object.entries(where)) {
        expect(value, name).not.toContain(text);
        expect(value, name).not.toContain(text.replace("-", ""));
      }
      expect(secretShapes(where.local)).toEqual([]);
      expect(JSON.stringify(await jolt(page))).not.toContain(text);
      await page.reload();
      await hooked(page);
      await openSettings(page);
      await expect(field(page, "settings-enrol-code")).toHaveText(text); // the Agent still holds the same code
      const again = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
      expect(again).not.toContain(text);
    });

    test("New code asks the Agent for another one and shows it", async ({ page }) => {
      await openApp(page);
      const first = ((await field(page, "settings-enrol-code").textContent()) ?? "").trim();
      await page.getByTestId("enrol-new-code").click();
      await expect.poll(async () => ((await field(page, "settings-enrol-code").textContent()) ?? "").trim()).not.toBe(first);
      const shown = ((await field(page, "settings-enrol-code").textContent()) ?? "").trim();
      expect(shown).toMatch(CODE_RE);
      expect((await agent.enrolCode()).code).toBe(shown);
      expect(JSON.stringify(await page.evaluate(() => ({ ...localStorage })))).not.toContain(shown);
    });

    test("when the Agent says enrolled the card says Enrolled within 5 s and shows no code", async ({ page }) => {
      await openApp(page);
      await expect(field(page, "settings-enrol-code")).toBeVisible();
      await agent.setEnrolled(true);
      await expect(field(page, "settings-enrolled")).toHaveAttribute("data-enrolled", "true", { timeout: 5000 });
      await expect(field(page, "settings-enrolled")).toHaveText(/^\s*Enrolled\s*$/);
      await expect(field(page, "settings-enrol-code")).toHaveCount(0);
    });

    test("opening Settings while already enrolled shows no code at all", async ({ page }) => {
      await agent.setEnrolled(true);
      await openApp(page);
      await expect(field(page, "settings-enrolled")).toHaveAttribute("data-enrolled", "true", { timeout: 5000 });
      await expect(field(page, "settings-enrol-code")).toHaveCount(0);
    });
  });

  test.describe("Clipboard limits", () => {
    const cases: [string, number][] = [
      ["4", 5],
      ["5", 5],
      ["10", 10],
      ["15", 15],
      ["16", 15],
      ["0", 5],
      ["999", 15],
      ["7.6", 8],
      [" 12 ", 12],
    ];
    for (const [typed, want] of cases) {
      test(`history size ${JSON.stringify(typed)} becomes ${want}: shown, saved, sent to the Agent`, async ({ page }) => {
        await openApp(page);
        await fill(page, "settings-history-size", typed);
        await saveOk(page);
        await expect(field(page, "settings-history-size")).toHaveValue(String(want));
        expect(await stored(page)).toMatchObject({ historyMax: want });
        await expect.poll(async () => (await agent.clipLimits()).historyMax).toBe(want);
      });
    }

    for (const bad of ["abc", "", "   ", "1e2", "NaN", "5 clips"]) {
      test(`history size ${JSON.stringify(bad)} is refused: message, nothing saved, nothing sent`, async ({ page }) => {
        await openApp(page);
        await fill(page, "settings-history-size", bad);
        await fill(page, "settings-size-limit", "100"); // valid, but the view is saved as a whole or not at all
        await save(page);
        await expect(field(page, "settings-error-history")).toBeVisible();
        await expect(field(page, "settings-error-history")).toHaveAttribute("role", "alert");
        await expect(field(page, "settings-history-size")).toHaveAttribute("aria-invalid", "true");
        await expect(field(page, "settings-history-size")).toHaveValue(bad);
        await expect(page.getByTestId("settings-status")).not.toHaveText(/Saved/);
        expect(await stored(page)).toBeNull();
        expect(await agent.clipLimits()).toEqual({ historyMax: 10, maxBytes: 250 * MIB });
      });
    }

    const sizes: [string, number][] = [
      ["49", 50],
      ["50", 50],
      ["100", 100],
      ["250", 250],
      ["251", 250],
      ["1", 50],
      ["9999", 250],
    ];
    for (const [typed, want] of sizes) {
      test(`size limit ${JSON.stringify(typed)} MB becomes ${want}: shown, saved, sent to the Agent in bytes`, async ({ page }) => {
        await openApp(page);
        await fill(page, "settings-size-limit", typed);
        await saveOk(page);
        await expect(field(page, "settings-size-limit")).toHaveValue(String(want));
        expect(await stored(page)).toMatchObject({ maxMb: want });
        await expect.poll(async () => (await agent.clipLimits()).maxBytes).toBe(want * MIB);
      });
    }

    for (const bad of ["big", "", "1e2", "100MB"]) {
      test(`size limit ${JSON.stringify(bad)} is refused`, async ({ page }) => {
        await openApp(page);
        await fill(page, "settings-size-limit", bad);
        await save(page);
        await expect(field(page, "settings-error-size")).toBeVisible();
        await expect(field(page, "settings-error-size")).toHaveAttribute("role", "alert");
        expect(await stored(page)).toBeNull();
        expect(await agent.clipLimits()).toEqual({ historyMax: 10, maxBytes: 250 * MIB });
      });
    }

    test("defaults on a fresh profile: 10 clips, 250 MB; nothing is written or sent until the first Save", async ({ page }) => {
      await agent.putClipLimits({ historyMax: 12, maxBytes: 100 * MIB }); // someone else configured the Agent
      await openApp(page);
      await expect(field(page, "settings-history-size")).toHaveValue("10");
      await expect(field(page, "settings-size-limit")).toHaveValue("250");
      await page.waitForTimeout(2500);
      expect(await stored(page)).toBeNull();
      expect(await agent.clipLimits()).toEqual({ historyMax: 12, maxBytes: 100 * MIB });
    });

    test("values persist across a reload, and the saved limits are pushed to the Agent again when the page starts", async ({ page }) => {
      await openApp(page);
      await fill(page, "settings-history-size", "7");
      await fill(page, "settings-size-limit", "120");
      await saveOk(page);
      await expect.poll(async () => await agent.clipLimits()).toEqual({ historyMax: 7, maxBytes: 120 * MIB });
      expect(await stored(page)).toEqual({ agentAddress: "127.0.0.1:3800", historyMax: 7, maxMb: 120 });
      await agent.putClipLimits({ historyMax: 12, maxBytes: 200 * MIB }); // the Agent drifted (a restart, another tool)
      await page.reload();
      await hooked(page);
      await openSettings(page);
      await expect(field(page, "settings-history-size")).toHaveValue("7");
      await expect(field(page, "settings-size-limit")).toHaveValue("120");
      await expect.poll(async () => await agent.clipLimits(), { timeout: 5000 }).toEqual({ historyMax: 7, maxBytes: 120 * MIB });
    });

    test("the Agent keeps only N clips: a smaller history size trims the panel and the Agent, new captures stay trimmed", async ({ page }) => {
      await seed(...Array.from({ length: 8 }, (_, i) => mkClip({ id: `t9-clip-${i}`, ageMin: 20 - i, content: `t9 entry ${i}` })));
      await page.goto(APP_PATH);
      await hooked(page);
      await expect.poll(async () => (await jolt(page) as { clips: { count: number } }).clips.count).toBe(8);
      await openSettings(page);
      await fill(page, "settings-history-size", "5");
      await saveOk(page);
      await expect.poll(async () => (await agent.clips()).length).toBe(5);
      expect((await agent.clips()).map((c) => c.id)).toEqual(["t9-clip-7", "t9-clip-6", "t9-clip-5", "t9-clip-4", "t9-clip-3"]);
      await expect.poll(async () => (await jolt(page) as { clips: { count: number } }).clips.count).toBe(5);
      await seed(mkClip({ id: "t9-clip-new", ageMin: 0, content: "t9 newest" }));
      await expect.poll(async () => (await agent.clips()).length).toBe(5);
      expect((await agent.clips())[0]?.id).toBe("t9-clip-new");
      await expect.poll(async () => (await jolt(page) as { clips: { count: number } }).clips.count).toBe(5);
    });

    test("one Save for the view: the draft is not sent before Save", async ({ page }) => {
      await openApp(page);
      await fill(page, "settings-history-size", "6");
      await fill(page, "settings-size-limit", "80");
      await fill(page, "denylist-input", "t9-draft.exe");
      await page.getByTestId("denylist-add").click();
      await page.waitForTimeout(1500);
      expect(await agent.clipLimits()).toEqual({ historyMax: 10, maxBytes: 250 * MIB });
      expect((await agent.filter()).denylist).not.toContain("t9-draft.exe");
      expect(await stored(page)).toBeNull();
      await saveOk(page);
      await expect.poll(async () => await agent.clipLimits()).toEqual({ historyMax: 6, maxBytes: 80 * MIB });
      expect((await agent.filter()).denylist).toContain("t9-draft.exe");
    });
  });

  test.describe("Clipboard denylist", () => {
    const names = (page: Page) => page.getByTestId("denylist-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));

    test("lists the Agent's denylist; the defaults are marked and cannot be removed", async ({ page }) => {
      await openApp(page);
      const want = (await agent.filter()).denylist;
      await expect(page.getByTestId("denylist-item")).toHaveCount(want.length);
      expect(await names(page)).toEqual(want);
      for (const n of ["keepassxc.exe", "1password.exe", "bitwarden.exe", "credentialuibroker.exe"]) {
        const item = page.locator(`[data-testid="denylist-item"][data-name="${n}" i]`);
        await expect(item, n).toHaveCount(1);
        await expect(item).toHaveAttribute("data-default", "true");
        await expect(item.getByTestId("denylist-remove")).toHaveCount(0);
      }
    });

    test("add reaches the Agent on Save, defaults and extra patterns are kept; remove reaches it too", async ({ page }) => {
      await agent.putFilter({ ...originalFilter, extraPatterns: ["t9-extra-pattern"] });
      await openApp(page);
      await fill(page, "denylist-input", "  T9-Synthetic-Tool.exe ");
      await page.getByTestId("denylist-add").click();
      await expect(page.getByTestId("denylist-input")).toHaveValue("");
      const added = page.locator('[data-testid="denylist-item"][data-name="T9-Synthetic-Tool.exe"]');
      await expect(added).toHaveCount(1);
      await expect(added).toHaveAttribute("data-default", "false");
      expect((await agent.filter()).denylist).not.toContain("T9-Synthetic-Tool.exe");
      await saveOk(page);
      await expect.poll(async () => (await agent.filter()).denylist).toContain("T9-Synthetic-Tool.exe");
      const f = await agent.filter();
      expect(f.extraPatterns).toEqual(["t9-extra-pattern"]);
      for (const n of originalFilter.denylist) expect(f.denylist).toContain(n);
      // Enter adds as well; remove through the button
      await fill(page, "denylist-input", "t9-second.exe");
      await page.keyboard.press("Enter");
      await expect(page.locator('[data-testid="denylist-item"][data-name="t9-second.exe"]')).toHaveCount(1);
      await page.locator('[data-testid="denylist-item"][data-name="T9-Synthetic-Tool.exe"]').getByTestId("denylist-remove").click();
      await expect(page.locator('[data-testid="denylist-item"][data-name="T9-Synthetic-Tool.exe"]')).toHaveCount(0);
      expect((await agent.filter()).denylist).toContain("T9-Synthetic-Tool.exe"); // still a draft
      await saveOk(page);
      await expect.poll(async () => (await agent.filter()).denylist).not.toContain("T9-Synthetic-Tool.exe");
      const after = await agent.filter();
      expect(after.denylist).toContain("t9-second.exe");
      expect(after.extraPatterns).toEqual(["t9-extra-pattern"]);
    });

    test("the remove button has the accessible name Remove <name>", async ({ page }) => {
      await agent.putFilter({ ...originalFilter, denylist: [...originalFilter.denylist, "t9-removable.exe"] });
      await openApp(page);
      await expect(page.getByRole("button", { name: "Remove t9-removable.exe" })).toBeVisible();
      await page.getByRole("button", { name: "Remove t9-removable.exe" }).click();
      await saveOk(page);
      await expect.poll(async () => (await agent.filter()).denylist).not.toContain("t9-removable.exe");
    });

    test("an unchanged list sends no PUT; a changed one sends exactly one", async ({ page }) => {
      const puts: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "PUT" && r.url().includes("/v1/settings/filter")) puts.push(r.url());
      });
      await openApp(page);
      await fill(page, "settings-history-size", "9");
      await saveOk(page);
      await page.waitForTimeout(500);
      expect(puts).toHaveLength(0);
      await fill(page, "denylist-input", "t9-once.exe");
      await page.getByTestId("denylist-add").click();
      await saveOk(page);
      await expect.poll(() => puts.length).toBe(1);
    });

    for (const bad of ["", "   ", "a/b.exe", "c:\\tools\\x.exe", "x".repeat(129)]) {
      test(`the name ${JSON.stringify(bad.length > 20 ? `${bad.slice(0, 8)}... (${bad.length})` : bad)} is refused and adds nothing`, async ({ page }) => {
        await openApp(page);
        const before = await names(page);
        await fill(page, "denylist-input", bad);
        await page.getByTestId("denylist-add").click();
        await expect(field(page, "settings-error-denylist")).toBeVisible();
        await expect(field(page, "settings-error-denylist")).toHaveAttribute("role", "alert");
        expect(await names(page)).toEqual(before);
      });
    }

    test("a name that is already listed is refused, whatever its case", async ({ page }) => {
      await openApp(page);
      const before = await names(page);
      await fill(page, "denylist-input", "KEEPASSXC.EXE");
      await page.getByTestId("denylist-add").click();
      await expect(field(page, "settings-error-denylist")).toContainText(/already/i);
      expect(await names(page)).toEqual(before);
      await fill(page, "denylist-input", "t9-dup.exe");
      await page.getByTestId("denylist-add").click();
      await fill(page, "denylist-input", "T9-DUP.exe");
      await page.getByTestId("denylist-add").click();
      await expect(field(page, "settings-error-denylist")).toContainText(/already/i);
      expect((await names(page)).filter((n) => n?.toLowerCase() === "t9-dup.exe")).toHaveLength(1);
    });
  });

  test.describe("Appearance and About", () => {
    test("the Appearance card switches the theme like the title-bar popover, and keeps it across a reload", async ({ page }) => {
      await openApp(page);
      const ap = card(page, "appearance");
      for (const name of ["System", "Light", "Dark", "Aura"]) await expect(ap.getByRole("button", { name, exact: true })).toBeVisible();
      await ap.getByRole("button", { name: "Dark", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-app-theme", "dark");
      await expect(ap.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
      expect(await page.evaluate(() => localStorage.getItem("jolt.theme"))).toBe("dark");
      expect(((await jolt(page)) as { theme: string }).theme).toBe("dark");
      await ap.getByRole("button", { name: "Light", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-app-theme", "light");
      await ap.getByRole("button", { name: "Aura", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-app-theme", "aura");
      expect(await page.evaluate(() => localStorage.getItem("jolt.theme"))).toBe("aura");
      await page.reload();
      await hooked(page);
      expect(((await jolt(page)) as { theme: string }).theme).toBe("aura");
    });

    test("About shows the version 0.1.0, AGPL-3.0-only for the app and Apache-2.0 for the client kit", async ({ page }) => {
      await openApp(page);
      await expect(field(page, "settings-version")).toContainText("0.1.0");
      await expect(field(page, "settings-licence-app")).toContainText("AGPL-3.0-only");
      await expect(field(page, "settings-licence-kit")).toContainText("Apache-2.0");
      await expect(card(page, "about")).toContainText("Jolt");
      await expect(card(page, "about").getByTestId("jolt-mark")).toHaveCount(1);
    });
  });

  test("nothing a Save writes into localStorage is a secret or key shape, and only the three known keys are there", async ({ page }) => {
    await openApp(page);
    const code = ((await field(page, "settings-enrol-code").textContent()) ?? "").trim();
    await fill(page, "settings-agent-address", "127.0.0.1:3803");
    await fill(page, "settings-history-size", "9");
    await fill(page, "settings-size-limit", "90");
    await saveOk(page);
    const s = await stored(page);
    expect(Object.keys(s ?? {}).sort()).toEqual(["agentAddress", "historyMax", "maxMb"]);
    const raw = await page.evaluate((k) => localStorage.getItem(k) ?? "", SETTINGS_KEY);
    expect(secretShapes(raw)).toEqual([]);
    expect(raw).not.toContain(code);
  });
});

test.describe("T9 settings, browser (phone 390 x 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the button, the cards in order and Save work on a phone, with no sideways scroll", async ({ page }) => {
    await page.goto(APP_PATH);
    await hooked(page);
    await expect(page.getByTestId("open-settings")).toBeVisible();
    await page.getByTestId("open-settings").click();
    await expect(settingsView(page)).toBeVisible();
    await expect(settingsView(page).locator('[data-testid="settings-card"] h3')).toHaveText([...CARDS]);
    const scroll = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(scroll.sw).toBeLessThanOrEqual(scroll.cw);
    const boxes = await settingsView(page).locator('[data-testid="settings-card"]').evaluateAll((els) => els.map((e) => ({ l: e.getBoundingClientRect().left, r: e.getBoundingClientRect().right })));
    for (const b of boxes) {
      expect(b.l).toBeGreaterThanOrEqual(0);
      expect(b.r).toBeLessThanOrEqual(390);
    }
    await field(page, "settings-history-size").scrollIntoViewIfNeeded();
    await fill(page, "settings-history-size", "6");
    await page.getByTestId("settings-save").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("settings-save")).toBeVisible();
    await saveOk(page);
    await expect.poll(async () => (await agent.clipLimits()).historyMax).toBe(6);
  });
});
