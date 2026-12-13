import { expect, test, type Page } from "@playwright/test";

// T6 acceptance (Lydia, written before the code), browser build. The browser has no desktop bridge, so AI is off (T4) and no
// question can be answered here (window.__frag has only state(): there is no hook to inject a fake engine, so the answer, Seen /
// Assumed lists and thread files are tested in jsdom (src/chat/t6-ask.test.tsx, src/shell/t6-ask-panel.test.tsx) and in Electron
// with the fake claude (e2e-electron/t6-ask-panel.spec.ts)). This file covers the Subject picker and the Share flow with the badge.
//
// What the app must provide (contract in src/chat/t6-ask.test.tsx and src/shell/t6-ask-panel.test.tsx):
//   - above the message box: a select labelled "Subject", options General, CAD, PLC/automation, Windows/software, Documents; default General;
//   - the chat header (next to Collapse) has a button "Share"; it opens role=dialog "Include shots?" with the buttons "Text only"
//     (focused) and "Include shots"; afterwards the session tab's <span data-testid="tab-badge"> reads "Shared" (its title says
//     "waiting for host") and the header button is "Make local", which sets the badge back to "Local".

async function open(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as { __frag?: unknown }).__frag === "object");
}

const SUBJECTS = ["General", "CAD", "PLC/automation", "Windows/software", "Documents"];

test.describe("T6 ask panel, browser (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the Subject picker sits above the message box: five subjects, General by default, any can be chosen", async ({ page }) => {
    await open(page);
    const picker = page.getByLabel("Subject");
    await expect(picker).toBeVisible();
    await expect(picker.locator("option")).toHaveText(SUBJECTS);
    await expect(picker).toHaveValue("general");
    const above = await page.evaluate(() => {
      const p = document.querySelector('[aria-label="Subject"]')!.getBoundingClientRect();
      const m = document.querySelector('[aria-label="Message"]')!.getBoundingClientRect();
      return p.bottom <= m.top + 1;
    });
    expect(above).toBe(true);
    await picker.selectOption({ label: "PLC/automation" });
    await expect(picker).toHaveValue("plc");
    await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0); // AI off in the browser (T4)
  });

  test("a new session starts Local; Share asks Include shots? with Text only focused; Text only -> Shared; Make local -> Local", async ({ page }) => {
    await open(page);
    const badge = page.getByTestId("tab-badge");
    await expect(badge).toHaveText("Local");
    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog", { name: "Include shots?" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Text only" })).toBeFocused();
    await expect(dialog.getByRole("button", { name: "Include shots" })).toBeVisible();
    await dialog.getByRole("button", { name: "Text only" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(badge).toHaveText("Shared");
    await expect(badge).toHaveAttribute("title", /waiting for host/);
    await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);
    await page.getByRole("button", { name: "Make local" }).click();
    await expect(badge).toHaveText("Local");
    await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
  });

  test("Include shots shares too; Escape closes the question and the thread stays Local; each session has its own badge", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Share" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("tab-badge")).toHaveText("Local");
    await page.getByRole("button", { name: "Share" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Include shots" }).click();
    await expect(page.getByTestId("tab-badge")).toHaveText("Shared");
    await page.getByRole("button", { name: "New session" }).click();
    await expect(page.getByTestId("tab-badge")).toHaveText(["Shared", "Local"]);
    await expect(page.getByRole("tab", { name: /Session 2/ }).getByTestId("tab-badge")).toHaveText("Local");
    await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
  });
});

test.describe("T6 ask panel, browser (phone 400 × 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("on a phone: open the chat; the picker and the Share question fit and work", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Show or hide chat" }).click();
    await expect(page.getByLabel("Subject")).toBeVisible();
    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog", { name: "Include shots?" });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(400);
    await dialog.getByRole("button", { name: "Text only" }).click();
    await expect(page.getByTestId("tab-badge")).toHaveText("Shared");
  });
});
