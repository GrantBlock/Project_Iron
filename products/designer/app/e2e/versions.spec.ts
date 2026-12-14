// D08: Save to the local store and back after a reload; Download GLB and STL. Each test uses its
// own model id (`?model=`), so its saves never show up in the other tests' version strips.
import { readFile } from "node:fs/promises";
import { expect, test, type Download, type Page } from "@playwright/test";
import { decodePng } from "../scripts/screenshot-diff";

type Hook = { versions: string[]; version: string; details: { rows: Record<string, string> }; parts: { name: string }[] };
const hook = (page: Page) => page.evaluate(() => (window as unknown as { __designer: { state(): Hook } }).__designer.state());

const PARTS = ["Frame", "Roller bed", "Guard rails", "Gearbox", "Drive motor", "Control box"];
let seq = 0;
const modelId = () => `e2e-d08-${process.pid}-${Date.now()}-${++seq}`;

const chip = (page: Page, name: string) => page.getByRole("group", { name: "Versions" }).getByRole("button", { name: new RegExp(`^${name}\\b`) });
const status = (page: Page) => page.getByRole("toolbar", { name: "Page" }).getByRole("status");

/** Opens the Designer on `model` and waits until the saved versions are loaded. */
async function open(page: Page, model: string) {
  await page.goto(`/?model=${model}`);
  await page.waitForFunction(() => {
    const d = (window as { __designer?: { state(): { parts: unknown[] } } }).__designer;
    return !!d && d.state().parts.length > 0;
  });
  await expect(status(page)).not.toHaveText("Loading saved versions…");
}

/** A GLB's header, then its JSON chunk (the bytes are checked to be a whole GLB 2.0 file). */
function readGlb(bytes: Buffer) {
  expect(bytes.subarray(0, 4).toString("latin1")).toBe("glTF");
  expect(bytes.readUInt32LE(4)).toBe(2);
  expect(bytes.readUInt32LE(8)).toBe(bytes.byteLength);
  const jsonLength = bytes.readUInt32LE(12);
  expect(bytes.subarray(16, 20).toString("latin1")).toBe("JSON");
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
  const binAt = 20 + jsonLength;
  expect(bytes.subarray(binAt + 4, binAt + 8).toString("latin1")).toBe("BIN\0");
  expect(binAt + 8 + bytes.readUInt32LE(binAt)).toBeLessThanOrEqual(bytes.byteLength);
  return json as { scene?: number; scenes: { nodes: number[] }[]; nodes: { name?: string; mesh?: number }[] };
}

async function downloadAs(page: Page, format: "GLB" | "STL"): Promise<{ download: Download; bytes: Buffer }> {
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: new RegExp(`^${format}`) }).click()]);
  expect(await download.failure()).toBeNull();
  return { download, bytes: await readFile((await download.path())!) };
}

/** Share of model (non-background) pixels in the 3D view. */
async function drawnShare(page: Page): Promise<number> {
  const overlays = await page.addStyleTag({ content: ".p8-tools, .p8-hint, .p8-axes { visibility: hidden !important; }" });
  const img = decodePng(await page.getByRole("img", { name: /^3D model/ }).screenshot());
  await overlays.evaluate((el) => (el as Element).remove());
  const bg = [img.data[0], img.data[1], img.data[2]];
  let model = 0;
  for (let i = 0; i < img.width * img.height * 4; i += 4) if (Math.abs(img.data[i] - bg[0]) + Math.abs(img.data[i + 1] - bg[1]) + Math.abs(img.data[i + 2] - bg[2]) > 24) model++;
  return model / (img.width * img.height);
}

test("D08 Save, then reload: the saved version's chip is back, with its size, and it draws", async ({ page, request }) => {
  const model = modelId();
  await open(page, model);
  await expect(status(page)).toHaveText("");
  // A version made in chat (recorded reply), saved through the host.
  const box = page.getByRole("complementary", { name: "Designer" }).getByRole("textbox", { name: "Describe a change" });
  await box.fill("make it 200 mm wider");
  await box.press("Enter");
  await expect(chip(page, "Alternative C")).toBeVisible({ timeout: 10_000 });
  await chip(page, "Alternative C").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(status(page)).toHaveText("Saved", { timeout: 10_000 });
  const listed = await (await request.get(`/api/models/${model}/versions`)).json();
  expect(listed.map((v: { id: string; label: string }) => [v.id, v.label])).toEqual([["v1", "Alternative C"]]);

  await page.reload();
  await open(page, model);
  await expect(chip(page, "Alternative C")).toBeVisible();
  await expect(chip(page, "Alternative C")).toContainText("1,185 mm wide");
  expect((await hook(page)).versions).toEqual(["Original", "Alternative A", "Alternative B", "Alternative C"]);
  await chip(page, "Alternative C").click();
  await expect(chip(page, "Alternative C")).toHaveAttribute("aria-pressed", "true");
  await expect(status(page)).toHaveText("Saved");
  const s = await hook(page);
  expect(s.details.rows["Size L × W × H"]).toBe("2,925 × 1,185 × 885 mm");
  expect(s.parts.map((p) => p.name)).toEqual(PARTS);
  // The saved GLB is what the view draws now.
  await expect(page.locator(".p8-gl")).toHaveAttribute("data-state", "ready");
  await expect.poll(() => drawnShare(page), { timeout: 5_000 }).toBeGreaterThan(0.05);
  // The next chat version is D, after the saved C.
  await box.fill("make it 200 mm wider");
  await box.press("Enter");
  await expect(chip(page, "Alternative D")).toBeVisible({ timeout: 10_000 });
});

test("D08 the sample design stays when nothing is saved", async ({ page }) => {
  await open(page, modelId());
  expect((await hook(page)).versions).toEqual(["Original", "Alternative A", "Alternative B"]);
  await expect(status(page)).toHaveText("");
});

test("D08 Download GLB: a valid GLB of the current version, the hidden parts left out", async ({ page }) => {
  await open(page, modelId());
  await chip(page, "Alternative A").click();
  const first = await downloadAs(page, "GLB");
  expect(first.download.suggestedFilename()).toBe("palletizer-frame-alternative-a.glb");
  let json = readGlb(first.bytes);
  const partNames = (j: typeof json) => j.scenes[j.scene ?? 0].nodes.map((i) => j.nodes[i].name);
  expect(partNames(json)).toEqual(PARTS);
  expect(json.nodes.filter((n) => n.mesh !== undefined)).toHaveLength(35);

  // Hide the gearbox with its eye: the download leaves it out.
  await page.getByRole("group", { name: "Panel" }).getByRole("button", { name: "Parts", exact: true }).click();
  await page.getByRole("complementary", { name: "Designer" }).getByRole("button", { name: "Hide Gearbox", exact: true }).click();
  json = readGlb((await downloadAs(page, "GLB")).bytes);
  expect(partNames(json)).toEqual(PARTS.filter((p) => p !== "Gearbox"));
});

test("D08 Download STL: a valid binary STL (84 + 50 n bytes) in mm", async ({ page }) => {
  await open(page, modelId());
  await chip(page, "Alternative B").click();
  const { download, bytes } = await downloadAs(page, "STL");
  expect(download.suggestedFilename()).toBe("palletizer-frame-alternative-b.stl");
  expect(bytes.byteLength).toBeGreaterThan(84);
  const n = bytes.readUInt32LE(80);
  expect(n).toBeGreaterThan(0);
  expect(bytes.byteLength).toBe(84 + 50 * n);
  // The overall length (x) in mm: Alternative B is 3,525 mm long.
  let min = Infinity;
  let max = -Infinity;
  for (let t = 0; t < n; t++) for (let v = 0; v < 3; v++) {
    const x = bytes.readFloatLE(84 + t * 50 + 12 + v * 12);
    min = Math.min(min, x);
    max = Math.max(max, x);
  }
  expect(Math.round(max - min)).toBe(3525);
  // The menu closed and focus is back on Download.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download", exact: true })).toBeFocused();
});
