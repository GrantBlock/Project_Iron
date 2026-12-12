import { expect, test, type Page } from "@playwright/test";

// T11 acceptance (Lydia, written before the code), browser build. Settings cards (contract: src/shell/t11-settings.test.tsx) and the
// mark colour check of RUN.md: in a Light and a Dark theme the in-app Frag mark's colour equals the text colour next to it, and the
// svg is drawn with fill=currentColor (never a coloured picture). Themes are switched in Settings > Appearance (Light, Dark buttons).

async function open(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as { __frag?: unknown }).__frag === "object");
  await page.getByRole("button", { name: "Settings" }).click();
}
const rgb = (c: string) => c.replace(/\s/g, "");

test.describe("T11 settings, browser (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the cards are Engine, Shortcut, Shots, Save location, Host, Appearance, About", async ({ page }) => {
    await open(page);
    await expect(page.locator("[data-testid=settings] section.card h3")).toHaveText(["Engine", "Shortcut", "Shots", "Save location", "Host", "Appearance", "About"]);
    await expect(page.getByTestId("settings-engine-status")).toHaveText("AI off");
    await expect(page.locator('[data-section="shortcut"]')).toContainText("Ctrl+Shift+F");
    await expect(page.locator('[data-section="shortcut"] input')).toHaveCount(0);
    await expect(page.getByTestId("settings-captures-path")).toHaveText("Shown in the desktop app");
    await expect(page.getByTestId("settings-save-location")).toHaveText("Shown in the desktop app");
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(page.getByTestId("settings-engine-status")).toHaveText("AI off");
  });

  test("each card's field saves: Netting host, Keep shots, Host port are remembered after Save", async ({ page }) => {
    await open(page);
    await page.getByLabel("Netting host").fill("http://netting.test:8080");
    await page.getByLabel("Keep shots (days)").fill("21");
    await page.getByLabel("Host port").fill("3801");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const s = await page.evaluate(() => JSON.parse(localStorage.getItem("frag.settings") ?? "null"));
    expect(s).toMatchObject({ nettingHost: "http://netting.test:8080", retentionDays: 21, port: 3801 });
  });

  for (const theme of ["Light", "Dark"] as const) {
    test(`${theme} theme: the mark's colour equals the text colour beside it, and it is filled with currentColor`, async ({ page }) => {
      await open(page);
      await page.locator('[data-section="appearance"]').getByRole("button", { name: theme, exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-app-theme", theme.toLowerCase());
      const r = await page.evaluate(() => {
        const about = document.querySelector('[data-section="about"] .about')!;
        const mark = about.querySelector("svg")!;
        const word = about.querySelector(".word")!;
        return {
          fillAttr: mark.getAttribute("fill"),
          markColor: getComputedStyle(mark).color,
          markFill: getComputedStyle(mark).fill,
          wordColor: getComputedStyle(word).color,
          bg: getComputedStyle(document.body).backgroundColor,
        };
      });
      expect(r.fillAttr).toBe("currentColor");
      expect(rgb(r.markColor)).toBe(rgb(r.wordColor));
      expect(rgb(r.markFill)).toBe(rgb(r.markColor));
      expect(rgb(r.markColor)).not.toBe(rgb(r.bg)); // visible against the page
      test.info().annotations.push({ type: "color", description: r.markColor });
    });
  }

  test("the mark's colour differs between Light and Dark (it follows the theme)", async ({ page }) => {
    await open(page);
    const color = async (theme: string) => {
      await page.locator('[data-section="appearance"]').getByRole("button", { name: theme, exact: true }).click();
      return page.evaluate(() => getComputedStyle(document.querySelector('[data-section="about"] .about svg')!).color);
    };
    expect(rgb(await color("Light"))).not.toBe(rgb(await color("Dark")));
  });
});
