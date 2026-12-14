import { expect, test } from "@playwright/test";
import { gotoTab, hoardState } from "./helpers";
import { fakePost, openPaired } from "./helpers/pair";
import { FAKE_PORT } from "./helpers/ports";

// H7 review r1 (Coder regression, must-fix 1): a hostile POST /ports/{id}/open answer is never framed or linked.
const HOSTILE = [
  `http://localhost:${FAKE_PORT}/hoard/`, // Hoard's own origin: a same-origin frame could read IndexedDB
  "https://evil.example/",
  `http://port-2.ports.localhost:${FAKE_PORT}/`, // another port's id
  `http://port-1.ports.localhost.evil.example:${FAKE_PORT}/`,
  "javascript:alert(1)",
];

for (const proxyUrl of HOSTILE) {
  test(`a hostile proxyUrl is refused with a message: ${proxyUrl}`, async ({ page }) => {
    await openPaired(page);
    await gotoTab(page, "ports");
    await fakePost(page.request, "/__fake/respond", { match: "POST /api/v1/ports/*/open", body: { proxyUrl, expiresAt: "2026-12-14T10:00:00.000Z" } });
    await page.locator('[data-testid="port-row"][data-port-id="port-1"]').click();
    await expect(page.getByTestId("port-open-error")).toBeVisible();
    await expect(page.getByTestId("screen-port")).toHaveCount(0);
    await expect(page.locator("iframe")).toHaveCount(0);
    expect((await hoardState(page)).portView).toBeNull();
    await expect(page.getByTestId("screen-ports")).toBeVisible();
  });
}
