import { expect, test, type Page } from "@playwright/test";

// T10 acceptance (Lydia, written before the code), browser build. AI is off in the browser (T4: no desktop bridge), so no question
// can be asked here; the thread, tags and prompt are tested in jsdom (src/shell/t10-character-picker.test.tsx). This file covers the
// picker UI and its memory; the picker must work with AI off. Contract: see the header of that file; in short, in the chat header
// a button "Character: <name>" (aria-haspopup=listbox) opens a listbox "Character" with options Frag, Thud, Batter (off,
// aria-disabled), Quiver (off, aria-disabled), each with its pack's inline <svg>; the choice is kept in localStorage "frag.character".

async function open(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as { __frag?: unknown }).__frag === "object");
}
const chat = (page: Page) => page.getByRole("complementary", { name: "Chat" });
const button = (page: Page) => chat(page).getByRole("button", { name: /^Character:/ });

test.describe("T10 character picker, browser (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("first run shows Frag; the list is Frag, Thud, Batter (off), Quiver (off) with inline icons", async ({ page }) => {
    await open(page);
    await expect(button(page)).toHaveAttribute("aria-label", "Character: Frag");
    await expect(button(page).locator("svg")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0); // AI off, the picker is still there
    await button(page).click();
    const list = chat(page).getByRole("listbox", { name: "Character" });
    await expect(list).toBeVisible();
    const o = list.getByRole("option");
    await expect(o).toHaveCount(4);
    await expect(o.nth(0)).toContainText("Frag");
    await expect(o.nth(1)).toContainText("Thud");
    await expect(o.nth(2)).toContainText("Batter");
    await expect(o.nth(3)).toContainText("Quiver");
    await expect(o.nth(0)).toHaveAttribute("aria-selected", "true");
    for (const i of [2, 3]) {
      await expect(o.nth(i)).toHaveAttribute("aria-disabled", "true");
      await expect(o.nth(i)).toContainText(/off/i);
    }
    for (const i of [0, 1, 2, 3]) await expect(o.nth(i).locator("svg")).toHaveCount(1);
    expect(await o.nth(1).innerHTML()).toContain("#6C7464"); // Thud's olive icon
    expect(await o.nth(0).innerHTML()).not.toContain("#6C7464");
  });

  test("a disabled entry cannot be chosen; Thud can, and it is remembered after a reload; a stale id falls back to Frag", async ({ page }) => {
    await open(page);
    await button(page).click();
    const list = chat(page).getByRole("listbox", { name: "Character" });
    await list.getByRole("option").nth(2).click({ force: true });
    await expect(list).toBeVisible();
    await expect(button(page)).toHaveAttribute("aria-label", "Character: Frag");
    await list.getByRole("option").nth(1).click();
    await expect(list).toHaveCount(0);
    await expect(button(page)).toHaveAttribute("aria-label", "Character: Thud");
    expect(await page.evaluate(() => localStorage.getItem("frag.character"))).toBe("thud");
    await page.reload();
    await expect(button(page)).toHaveAttribute("aria-label", "Character: Thud");
    await page.evaluate(() => localStorage.setItem("frag.character", "batter"));
    await page.reload();
    await expect(button(page)).toHaveAttribute("aria-label", "Character: Frag");
  });

  test("keyboard: Enter opens, arrows move, Enter chooses, Escape closes and focus returns to the button", async ({ page }) => {
    await open(page);
    await button(page).focus();
    await page.keyboard.press("Enter");
    const list = chat(page).getByRole("listbox", { name: "Character" });
    await expect(list).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(list).toHaveCount(0);
    await expect(button(page)).toHaveAttribute("aria-label", "Character: Thud");
    await expect(button(page)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(list).toBeVisible();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(button(page)).toBeFocused();
    await expect(button(page)).toHaveAttribute("aria-label", "Character: Thud");
  });

  test("the picker stays inside the chat header, above the history", async ({ page }) => {
    await open(page);
    const ok = await page.evaluate(() => {
      const b = [...document.querySelectorAll("button")].find((x) => (x.getAttribute("aria-label") ?? "").startsWith("Character:"))!.getBoundingClientRect();
      const l = document.querySelector('[data-testid="chat-list"]')!.getBoundingClientRect();
      const c = document.querySelector('[data-testid="chat"]')!.getBoundingClientRect();
      return b.bottom <= l.top + 1 && b.left >= c.left && b.right <= c.right + 1;
    });
    expect(ok).toBe(true);
  });
});
