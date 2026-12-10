import { expect, test, type Page } from "@playwright/test";
import { decodePng } from "../scripts/screenshot-diff";

// D04: the Three.js viewer in the app (the reference specs check the controls on both targets).

const view = (page: Page) => page.getByRole("img", { name: /^3D model/ });
type Hook = { __designer: { state(): { selected: string | null; view: string | null; camera: { yaw: number; pitch: number } | null } } };
const hook = (page: Page) => page.evaluate(() => (window as unknown as Hook).__designer.state());

async function open(page: Page) {
  await page.goto("/");
  await expect(view(page)).toBeVisible();
  await expect(page.locator(".p8-gl")).toHaveAttribute("data-state", "ready");
}

/** A screenshot of the view with its tools, hint and readout hidden: the model only. */
async function picture(page: Page) {
  const overlays = await page.addStyleTag({ content: ".p8-tools, .p8-hint, .p8-axes { visibility: hidden !important; }" });
  const png = await view(page).screenshot();
  await overlays.evaluate((el) => (el as Element).remove());
  return png;
}

/** The view's pixels (tools and hint hidden): share that is not the background (the most common colour), and of steel-blue ones. */
async function look(page: Page) {
  const img = decodePng(await picture(page));
  const n = img.width * img.height;
  const counts = new Map<number, number>();
  for (let i = 0; i < n * 4; i += 4) {
    const key = (img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const bg = [(top >> 16) & 255, (top >> 8) & 255, top & 255];
  let model = 0;
  let blue = 0;
  for (let i = 0; i < n * 4; i += 4) {
    const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
    if (Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]) > 24) model++;
    if (b > 120 && b > r + 50) blue++;
  }
  return { model: model / n, blue: blue / n, colours: counts.size };
}

test("the canvas draws the sample frame (not blank), with no errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text());
  });
  // The app has no favicon (404); every other request succeeds.
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().endsWith("/favicon.ico")) errors.push(`${r.status()} ${r.url()}`);
  });
  await open(page);
  const { model, blue, colours } = await look(page);
  expect(model).toBeGreaterThan(0.05);
  expect(colours).toBeGreaterThan(20);
  expect(blue).toBeLessThan(0.001);
  // The WebGL drawing buffer itself has the model in it, not only the page behind the canvas.
  const drawn = await view(page).evaluate((c) => {
    const canvas = c as HTMLCanvasElement;
    const gl = canvas.getContext("webgl2");
    if (!gl) return -1;
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let opaque = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] > 200) opaque++;
    return opaque / (w * h);
  });
  expect(drawn).toBeGreaterThan(0.05);
  expect(errors).toEqual([]);
});

test("selecting a part paints it steel blue; hiding a part removes it from the picture", async ({ page }) => {
  await open(page);
  const plain = await look(page);
  await page.getByRole("group", { name: "Panel" }).getByRole("button", { name: "Parts" }).click();
  await page.getByRole("complementary", { name: "Designer" }).getByRole("button", { name: /^Frame\b/ }).click();
  await expect.poll(async () => (await look(page)).blue).toBeGreaterThan(0.01);
  await page.getByRole("button", { name: "Hide Frame", exact: true }).click();
  await expect.poll(async () => (await look(page)).blue).toBeLessThan(0.001);
  await expect.poll(async () => (await look(page)).model).toBeLessThan(plain.model);
});

test("a click on the model selects the part under it; the view's top centre is empty", async ({ page }) => {
  await open(page);
  const b = (await view(page).boundingBox())!;
  await view(page).click({ position: { x: b.width / 2, y: b.height / 2 } });
  await expect.poll(async () => (await hook(page)).selected).not.toBeNull();
  await expect.poll(async () => (await look(page)).blue).toBeGreaterThan(0.005);
  await view(page).click({ position: { x: b.width / 2, y: b.height * 0.15 } });
  await expect.poll(async () => (await hook(page)).selected).toBeNull();
});

test("dragging orbits the camera, Shift-drag pans, Fit brings the framing back", async ({ page }) => {
  await open(page);
  const start = await picture(page);
  const b = (await view(page).boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height * 0.85;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 100, y - 40, { steps: 5 });
  await page.mouse.up();
  const s = await hook(page);
  expect(s.view).toBeNull();
  expect(s.camera!.yaw).toBeLessThan(-35);
  expect(s.camera!.pitch).toBeLessThan(24);
  await page.getByRole("group", { name: "Standard views" }).getByRole("button", { name: "Iso" }).click();
  // The hook follows the camera as it turns (not the target at once), so this waits for the end.
  await expect.poll(async () => (await hook(page)).camera).toEqual({ yaw: -35, pitch: 24 });
  await page.keyboard.down("Shift");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  expect(await hook(page)).toMatchObject({ view: "iso", camera: { yaw: -35, pitch: 24 } });
  const panned = await picture(page);
  expect(panned.equals(start)).toBe(false);
  await page.getByRole("button", { name: "Fit to view" }).click();
  await view(page).evaluate((el) => (el as HTMLElement).blur()); // no focus ring: the same picture as at the start
  await expect.poll(async () => (await picture(page)).equals(start), { timeout: 3000 }).toBe(true);
});

test("without WebGL the view stays (labelled, focusable), nothing is drawn and the Designer works", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null;
      return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await page.goto("/");
  await expect(page.locator(".p8-gl")).toHaveAttribute("data-state", "unavailable");
  await expect(view(page)).toHaveAttribute("tabindex", "0");
  expect((await look(page)).model).toBeLessThan(0.01); // the view's rounded border only
  await page.getByRole("group", { name: "Panel" }).getByRole("button", { name: "Parts" }).click();
  const row = page.getByRole("complementary", { name: "Designer" }).getByRole("button", { name: /^Gearbox\b/ });
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("group", { name: "Standard views" }).getByRole("button", { name: "Top" }).click();
  expect(await hook(page)).toMatchObject({ selected: "Gearbox", view: "top", camera: { yaw: 0, pitch: 90 } });
  expect(errors).toEqual([]);
});

test("the phone layout draws the model too", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 400, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await open(page);
  expect((await look(page)).model).toBeGreaterThan(0.05);
  await context.close();
});
