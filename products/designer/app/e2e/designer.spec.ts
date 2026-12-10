import { expect, test } from "@playwright/test";

test("the page renders the Designer from @iron/designer in Demo mode", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("3D designer — Design Engineering");
  const root = page.locator('[data-designer="root"]');
  await expect(root).toBeVisible();
  await expect(root.getByRole("heading", { level: 1, name: "3D designer" })).toBeVisible();
  await expect(root.locator('[data-designer="demo"]')).toHaveText("Demo mode");
  await expect(root.locator('[data-designer="user"]')).toHaveText("Signed in as Local user");
});

test("the package's styles and design tokens apply", async ({ page }) => {
  await page.goto("/");
  const root = page.locator('[data-designer="root"]');
  await expect(root).toBeVisible();
  // --bc-backdrop from tokens.css (#141416) is the Designer's background.
  await expect(root).toHaveCSS("background-color", "rgb(20, 20, 22)");
});

test("no key reaches the browser", async ({ page }) => {
  await page.goto("/");
  const html = await page.content();
  expect(html).not.toContain("MESHY_API_KEY");
  expect(html).not.toContain("ANTHROPIC_API_KEY");
  expect(html).not.toContain("[Meshy API key]");
  expect(html).not.toContain("[Anthropic API key]");
});

test("the local file store saves and lists versions", async ({ request }) => {
  const modelId = `e2e-${Date.now()}`;
  const saved = await request.post(`/api/models/${modelId}/versions?label=Original`, {
    headers: { "content-type": "model/gltf-binary" },
    data: Buffer.from([0x67, 0x6c, 0x54, 0x46]),
  });
  expect(saved.status()).toBe(201);
  expect(await saved.json()).toMatchObject({ id: "v1", modelId, label: "Original" });
  const list = await request.get(`/api/models/${modelId}/versions`);
  expect((await list.json()).map((v: { label: string }) => v.label)).toEqual(["Original"]);
  const bytes = await request.get(`/api/models/${modelId}/versions/v1`);
  expect([...(await bytes.body())]).toEqual([0x67, 0x6c, 0x54, 0x46]);
  expect((await request.get(`/api/models/..%2Fx/versions`)).status()).toBe(400);
  expect(bytes.headers()["x-content-type-options"]).toBe("nosniff");
  const wrongType = await request.post(`/api/models/${modelId}/versions?label=Form`, {
    headers: { "content-type": "text/plain" },
    data: "glTF",
  });
  expect(wrongType.status()).toBe(415);
});

test("the read-only test hook window.__designer.state() reports the HOOK.md shape", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as { __designer?: unknown }).__designer === "object");
  const state = await page.evaluate(() => (window as unknown as { __designer: { state(): Record<string, unknown> } }).__designer.state());
  expect(Object.keys(state)).toEqual([
    "version", "versions", "parts", "selected", "hidden", "view", "display",
    "camera", "tab", "details", "messages", "busy", "phone", "canvas",
  ]);
  // D02: nothing loaded yet (D03 to D08 fill these in).
  expect(state).toMatchObject({ versions: [], parts: [], selected: null, display: "shaded", tab: "chat", busy: false });
  // Read-only: the hook cannot be replaced from the page.
  const replaced = await page.evaluate(() => {
    try {
      (window as unknown as { __designer: unknown }).__designer = null;
    } catch {
      // Strict-mode assignment to a read-only property throws.
    }
    return (window as unknown as { __designer: unknown }).__designer === null;
  });
  expect(replaced).toBe(false);
});
