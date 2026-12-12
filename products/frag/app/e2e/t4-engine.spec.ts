import { expect, test, type Page } from "@playwright/test";

// T4 acceptance (Lydia, written before the code), browser build: no desktop bridge, so no engine at all -> AI off.
//
// What the app must provide (src/shell/Shell.tsx, src/chat/ChatPanel.tsx):
//   - status bar <span data-testid="status-engine"> with the text "AI off" (title: "AI off in the browser");
//   - the chat has no button named "Send", and <p data-testid="ai-off"> reads exactly the message below.
const OFF = "AI is off: no Netting host is reachable and this PC is not connected to Claude.";

async function open(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as { __frag?: unknown }).__frag === "object");
}

test.describe("T4 engine, browser (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("AI off: the status bar says so, the chat has no Send and gives the reason", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("status-engine")).toHaveText("AI off");
    await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0);
    await expect(page.getByTestId("ai-off")).toHaveText(OFF);
    await expect(page.getByTestId("chat")).toBeVisible();
  });

  test("Settings has Netting host ([netting-host]) and Claude Code path", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByLabel("Netting host")).toHaveAttribute("placeholder", "[netting-host]");
    await expect(page.getByLabel("Netting host")).toHaveValue("");
    await expect(page.getByLabel("Claude Code path")).toBeVisible();
  });
});

test.describe("T4 engine, browser (phone 400 × 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("AI off on a phone: open the chat; no Send, the reason is shown; the status bar says AI off", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("status-engine")).toHaveText("AI off");
    await page.getByRole("button", { name: "Show or hide chat" }).click();
    await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0);
    await expect(page.getByTestId("ai-off")).toHaveText(OFF);
  });
});
