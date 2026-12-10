import { expect, test } from "@playwright/test";

test("the page renders the Designer from @iron/designer in Demo mode", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("3D designer — Design Engineering");
  const root = page.locator('[data-designer="root"]');
  await expect(root).toBeVisible();
  await expect(root.getByRole("heading", { level: 1, name: "Palletizer frame" })).toBeVisible();
  await expect(root.locator('[data-designer="demo"]').filter({ visible: true })).toHaveText("Demo mode");
  await expect(root.locator('[data-designer="user"]')).toHaveText("Local user");
});

test("the package's styles, design tokens and fonts apply", async ({ page }) => {
  await page.goto("/");
  const root = page.locator('[data-designer="root"]');
  await expect(root).toBeVisible();
  // --bc-canvas from tokens.css (#1e1e20) is the Designer's background.
  await expect(root).toHaveCSS("background-color", "rgb(30, 30, 32)");
  // --bc-panel-width: the designer panel is 380 px wide at 1280 px.
  const panel = await page.getByRole("complementary", { name: "Designer" }).boundingBox();
  expect(Math.round(panel!.width)).toBe(380);
  // Overpass and Overpass Mono come with the package (no remote fonts).
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() => [document.fonts.check('16px "Overpass"'), document.fonts.check('11px "Overpass Mono"')]);
  expect(loaded).toEqual([true, true]);
});

test("the phone layout under 760 px: back bar, view on top, composer in the dock", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 400, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("complementary", { name: "Sidebar" })).toBeHidden();
  await expect(page.getByText("3D designer", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Ask about this model" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Describe a change" })).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { __designer: { state(): { phone: boolean } } }).__designer.state().phone)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
  await context.close();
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

test("Demo mode mesh jobs: generate, poll, download a sample GLB (fake provider, no network)", async ({ request }) => {
  const started = await request.post("/api/mesh/generate", { data: { prompt: "A roller conveyor" } });
  expect(started.status()).toBe(202);
  const { taskId } = await started.json();
  expect(taskId).toMatch(/^fake-/);
  await expect
    .poll(async () => (await (await request.get(`/api/mesh/tasks/${taskId}`)).json()).state, { timeout: 10_000, intervals: [250] })
    .toBe("succeeded");
  const glb = await request.get(`/api/mesh/tasks/${taskId}/glb`);
  expect(glb.status()).toBe(200);
  expect(glb.headers()["content-type"]).toBe("model/gltf-binary");
  expect(glb.headers()["x-content-type-options"]).toBe("nosniff");
  const bytes = await glb.body();
  expect(bytes.subarray(0, 4).toString("latin1")).toBe("glTF");
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString("utf8"));
  expect(json.asset).toMatchObject({ version: "2.0", generator: "Designer sample", extras: { sample: true } });

  expect((await request.post("/api/mesh/refine", { data: { taskId } })).status()).toBe(202);
  expect((await request.post("/api/mesh/generate", { headers: { "content-type": "text/plain" }, data: "{}" })).status()).toBe(415);
  expect((await request.get("/api/mesh/tasks/..%2Fx")).status()).toBe(400);
  expect((await request.get("/api/mesh/tasks/fake-unknown")).status()).toBe(404);
});

test("the read-only test hook window.__designer.state() reports the HOOK.md shape", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as { __designer?: unknown }).__designer === "object");
  const state = await page.evaluate(() => (window as unknown as { __designer: { state(): Record<string, unknown> } }).__designer.state());
  expect(Object.keys(state)).toEqual([
    "version", "versions", "parts", "selected", "hidden", "view", "display",
    "camera", "tab", "details", "messages", "busy", "phone", "canvas",
  ]);
  // D03: the sample design (Demo mode), Chat tab, desktop layout.
  expect(state).toMatchObject({
    version: "Original",
    versions: ["Original", "Alternative A", "Alternative B"],
    selected: null,
    display: "shaded",
    tab: "chat",
    busy: false,
    phone: false,
  });
  expect((state.parts as unknown[]).length).toBe(6);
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
