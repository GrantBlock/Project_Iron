import { expect, test, type Page } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T8b review round 1 (Hrongar, Coder's own test; frag.spec.ts is Lydia's): the PNG that Frag saves for a question holds the
// web view's own pixels, not only Shatter's page around it. The test page is one solid colour; the saved capture is decoded
// with Electron's nativeImage in the app's main process (no new dependency) and its centre pixel must be that colour.

const FAKE_CLAUDE = fileURLToPath(new URL("../../../frag/app/e2e-electron/fixtures/fake-claude.mjs", import.meta.url));
const ANSWER = "Fake Claude: the shot shows the Frag window.";
const COLOUR = { r: 20, g: 200, b: 60 };
const freePort = () => 40000 + Math.floor(Math.random() * 20000);

let server: Server;
let origin = "";
test.beforeEach(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><title>solid</title><style>html,body{margin:0;height:100%;background:rgb(${COLOUR.r},${COLOUR.g},${COLOUR.b})}</style><body></body>`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/solid.html`;
});
test.afterEach(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((r) => server.close(() => r()));
});

async function openWebView(page: Page) {
  await page.waitForFunction(() => typeof (window as unknown as { __shatter?: { state?: unknown } }).__shatter?.state === "function");
  await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
  const region = page.getByRole("region", { name: "Shortcuts", exact: true });
  await region.getByRole("button", { name: "Add shortcut", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
  await dlg.getByRole("textbox", { name: "Label", exact: true }).fill("Solid");
  await dlg.getByRole("combobox", { name: "Type", exact: true }).selectOption("web");
  await dlg.getByRole("textbox", { name: "Target", exact: true }).fill(origin);
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await region.getByRole("button", { name: "Solid", exact: true }).click();
  const view = page.getByTestId("web-view");
  await expect(view).toBeVisible();
  await expect.poll(() => view.evaluate((el) => (el as unknown as { isLoading(): boolean }).isLoading()), { timeout: 15_000 }).toBe(false);
}

test("the saved capture shows the web view's own pixels (centre pixel = the page's colour)", async () => {
  const { app, userData, close } = await launch({ isolateHome: true, env: { FRAG_CLAUDE_BIN: FAKE_CLAUDE }, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await openWebView(page);
    // Let the guest paint once after loading.
    await page.waitForTimeout(500);
    const composer = page.getByTestId("frag-composer");
    await composer.getByRole("textbox", { name: "Message" }).fill("What colour is it?");
    await composer.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("frag-thread").getByText(ANSWER)).toBeVisible({ timeout: 20_000 });

    const dir = join(userData, "Frag", "Local", "captures");
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".png")) : [];
    expect(files).toHaveLength(1);
    const pixel = await app.evaluate(({ nativeImage }, file) => {
      const img = nativeImage.createFromPath(file);
      const { width, height } = img.getSize();
      // toBitmap(): raw BGRA at the image's own pixels.
      const bmp = img.toBitmap();
      const w = bmp.length / 4 / height;
      const i = (Math.floor(height / 2) * w + Math.floor(w / 2)) * 4;
      return { width, height, b: bmp[i], g: bmp[i + 1], r: bmp[i + 2] };
    }, join(dir, files[0]));
    expect(pixel.width).toBeGreaterThan(50);
    for (const c of ["r", "g", "b"] as const) expect(Math.abs(pixel[c] - COLOUR[c]), `${c} of ${JSON.stringify(pixel)}`).toBeLessThanOrEqual(8);
  } finally {
    await close();
  }
});
