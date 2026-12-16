// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { blockedStub, clipRow, clipRows, mkClip, panel, sectionHeader, selectClip } from "../e2e/t6-helpers";
import { peersHeader } from "../e2e/t7-helpers";
import { launch } from "./launch";

// R2-5 acceptance (Lydia, written before the app): the Clipboard sections in Electron with the in-process fakes
// (`xvfb-run -a pnpm e2e:electron`). Contract: test/R2-5-CONTRACT.md. The browser specs hold the detail; this checks the same
// headers, the Clear placement and the footer through the main process.

type Main = { fakes: { core: { url: string }; agent: { url: string; capture(clip: unknown, blob?: Uint8Array): unknown } } };
const hooked = (page: Page) => page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");

async function start() {
  const l = await launch({ env: { JOLT_FAKES: "1" } });
  const page = await l.app.firstWindow();
  await hooked(page);
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
  const urls = await l.app.evaluate(() => {
    const f = (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes;
    return { core: f.core.url, agent: f.agent.url };
  });
  await fetch(`${urls.core}/v1/pins/pin-seed-1`, { method: "DELETE" });
  return { ...l, page, urls };
}
async function capture(app: ElectronApplication, clip: unknown): Promise<void> {
  await app.evaluate(async (_e, c) => void (await (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes.agent.capture(c)), clip);
}

test("the three v2 headers, empty texts, Clear in This PC's header, the footer note and a blocked stub with Delete only", async () => {
  const { app, page, urls, close } = await start();
  try {
    await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 0");
    await expect(sectionHeader(page, "recent")).toHaveText("This PC · 0");
    await expect(peersHeader(page)).toHaveText(/^Other PCs · \d+$/);
    await expect(panel(page).getByText("No pinned clips.", { exact: true })).toBeVisible();
    await expect(panel(page).getByText("Nothing copied on this PC.", { exact: true })).toBeVisible();
    await expect(panel(page).getByText(/^Each PC keeps its last 10 clips \(5–15, up to 250 MB\)\. Pinned clips never expire\. Blocked clips keep only a stub\.$/)).toHaveCount(1);

    const blocked = blockedStub("os-private", { ageMin: 1 });
    await capture(app, blocked);
    await capture(app, mkClip({ ageMin: 2, content: "clean one" }));
    await expect(clipRows(page)).toHaveCount(2);
    await expect(sectionHeader(page, "recent")).toHaveText("This PC · 2");
    const row = await selectClip(page, blocked.id);
    await expect(row.getByTestId("clip-stub-stripe")).toHaveCount(1);
    expect((await row.getByRole("button").allTextContents()).map((t) => t.trim())).toEqual(["Delete"]);

    const clear = panel(page).getByRole("button", { name: "Clear", exact: true });
    await expect(clear).toHaveCount(1);
    const c = (await clear.boundingBox())!;
    const t = (await sectionHeader(page, "recent").boundingBox())!;
    expect(Math.abs(c.y + c.height / 2 - (t.y + t.height / 2))).toBeLessThan(14);
    expect(c.x).toBeGreaterThan(t.x + t.width - 1);
    await clear.click();
    await page.getByRole("dialog", { name: "Clear clipboard history" }).getByRole("button", { name: "Clear all", exact: true }).click();
    await expect(clipRows(page)).toHaveCount(0, { timeout: 2000 });
    expect(((await (await fetch(`${urls.agent}/v1/clips`)).json()) as { clips: unknown[] }).clips).toEqual([]);
    await expect(clipRow(page, blocked.id)).toHaveCount(0);
  } finally {
    await close();
  }
});
