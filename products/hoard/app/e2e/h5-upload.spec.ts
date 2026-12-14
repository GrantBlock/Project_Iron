import { expect, test, type Page } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { EXIF_DATE, EXIF_MAKE, EXIF_ORIENTATION, GPS_MARK, fakeFileBytes, fakeFiles, joltState, makeGpsJpeg, makePng, monthsNow, openFolders, openJolt, readExif, row, seedJolt, sha256Hex } from "./helpers/jolt";
import { fakeLog, openPaired, resetFake } from "./helpers/pair";

// H5 acceptance: S2c photo upload (camera or library -> folder -> queue -> POST /jolt/files), GPS removed client-side.
// Selectors and fake controls: TEST-CONTRACT.md "H5 test contract".

test.beforeEach(async ({ page }) => {
  await openPaired(page);
  await seedJolt(page.request);
  await openJolt(page);
  await tid(page, "jolt-upload-button").click();
  await expect(tid(page, "screen-upload")).toBeVisible();
});
test.afterEach(async ({ request }) => resetFake(request));

const upRows = (page: Page) => page.getByTestId("upload-row");
const pick = (page: Page, name: string, buffer: Buffer, mimeType = "image/jpeg") =>
  tid(page, "upload-library-input").setInputFiles({ name, mimeType, buffer });
async function stored(page: Page, name: string) {
  const f = (await fakeFiles(page.request)).find((x) => x.name === name || x.path.endsWith(`/${name}`));
  return f;
}

test("camera and library inputs: image only, camera input has capture", async ({ page }) => {
  const cam = tid(page, "upload-camera-input");
  const lib = tid(page, "upload-library-input");
  await expect(cam).toHaveAttribute("accept", /image\/\*/);
  expect(await cam.getAttribute("capture")).not.toBeNull();
  await expect(lib).toHaveAttribute("accept", /image\/\*/);
  expect(await lib.getAttribute("capture")).toBeNull();
  await expect(tid(page, "upload-camera-button")).toBeVisible();
  await expect(tid(page, "upload-library-button")).toBeVisible();
  await expect(tid(page, "upload-location-note")).toContainText(/location removed/i);
});

test("the destination defaults to Shared/Hoard/Photos/YYYY-MM/", async ({ page }) => {
  const months = await monthsNow(page);
  const text = (await tid(page, "upload-dest").innerText()).trim();
  expect(months.some((m) => text.includes(`Shared/Hoard/Photos/${m}/`)), `${text} vs ${months}`).toBe(true);
});

test("a GPS photo uploads to the default folder: checksum matches, GPS gone, date/make/orientation kept", async ({ page }) => {
  const original = await makeGpsJpeg(page);
  const before = readExif(original);
  expect(before.hasGpsPointer).toBe(true);
  expect(original.toString("latin1")).toContain(GPS_MARK);
  await pick(page, "IMG_0001.jpg", original);
  await expect(upRows(page)).toHaveCount(1);
  await expect(upRows(page).first()).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await expect(upRows(page).first().getByTestId("upload-name")).toContainText("IMG_0001.jpg");

  const months = await monthsNow(page);
  const f = await stored(page, "IMG_0001.jpg");
  expect(f, "the photo is in the fake's file list").toBeTruthy();
  expect(months.some((m) => f!.path === `/Shared/Hoard/Photos/${m}/IMG_0001.jpg`), f!.path).toBe(true);
  const bytes = await fakeFileBytes(page.request, f!.id);

  // checksum: the stored bytes are what the client hashed and the server verified (server sha256 over the assembled upload)
  expect(sha256Hex(bytes)).toBe(f!.sha256);
  const log = await fakeLog(page.request);
  const complete = log.find((r) => r.method === "POST" && /\/uploads\/[^/]+\/complete/.test(r.url));
  expect(complete?.status).toBe(200);
  expect(sha256Hex(bytes)).not.toBe(sha256Hex(original)); // the location was removed, so the bytes differ

  const after = readExif(bytes);
  expect(after.isJpeg).toBe(true);
  expect(after.hasGpsPointer).toBe(false);
  expect(after.ifd0Tags).not.toContain(0x8825);
  expect(bytes.toString("latin1")).not.toContain(GPS_MARK);
  expect(after.hasExif).toBe(true);
  expect(after.date).toBe(EXIF_DATE);
  expect(after.make).toBe(EXIF_MAKE);
  expect(after.orientation).toBe(EXIF_ORIENTATION);
  expect(after.tail.equals(before.tail)).toBe(true); // picture data untouched
  expect(bytes.length).toBeLessThanOrEqual(original.length);
});

test("state().jolt.uploads follows the queue: state and progress", async ({ page }) => {
  await pick(page, "IMG_0002.jpg", await makeGpsJpeg(page));
  await expect.poll(async () => (await joltState(page)).uploads.length).toBe(1);
  await expect.poll(async () => (await joltState(page)).uploads[0].state, { timeout: 20_000 }).toBe("done");
  const u = (await joltState(page)).uploads[0];
  expect(u.progress).toBe(100);
  expect(typeof u.id).toBe("string");
  expect((await hoardState(page)).jolt).toMatchObject({ segment: "files" });
});

test("pick another destination folder: the photo lands there", async ({ page }) => {
  await tid(page, "upload-dest-change").click();
  const picker = tid(page, "folder-picker");
  await expect(picker).toBeVisible();
  await picker.locator('[data-testid="folder-picker-row"][data-name="Hoard"]').click();
  await picker.locator('[data-testid="folder-picker-row"][data-name="Projects"]').click();
  await expect(tid(page, "folder-picker-path")).toContainText("Shared/Hoard/Projects");
  await tid(page, "folder-picker-select").click();
  await expect(picker).toBeHidden();
  await expect(tid(page, "upload-dest")).toContainText("Shared/Hoard/Projects/");
  await pick(page, "IMG_0003.jpg", await makeGpsJpeg(page));
  await expect(upRows(page).first()).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  expect((await stored(page, "IMG_0003.jpg"))!.path).toBe("/Shared/Hoard/Projects/IMG_0003.jpg");
  // and it shows in that folder in Files
  await tid(page, "upload-back").click();
  await page.locator('[data-testid="breadcrumb-segment"][data-path="/Shared"]').click();
  await openFolders(page, ["Hoard", "Projects"]);
  await expect(row(page, "IMG_0003.jpg")).toBeVisible();
});

test("a same-named second photo never overwrites the first", async ({ page }) => {
  await pick(page, "IMG_0004.jpg", await makeGpsJpeg(page));
  await expect(upRows(page).first()).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await pick(page, "IMG_0004.jpg", await makeGpsJpeg(page));
  await expect(upRows(page)).toHaveCount(2);
  await expect.poll(async () => (await joltState(page)).uploads.filter((u) => u.state === "done").length, { timeout: 20_000 }).toBe(2);
  const mine = (await fakeFiles(page.request)).filter((f) => f.name.startsWith("IMG_0004"));
  expect(mine.length).toBe(2);
});

test("a PNG from the library is placed as uploaded", async ({ page }) => {
  const png = makePng();
  await pick(page, "shot.png", png, "image/png");
  await expect(upRows(page).first()).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  const f = (await stored(page, "shot.png"))!;
  expect(sha256Hex(await fakeFileBytes(page.request, f.id))).toBe(sha256Hex(png));
});

test("a connection dropped mid-way: the upload retries, keeps confirmed parts, and completes with a matching checksum", async ({ page, request }) => {
  const big = await makeGpsJpeg(page, 5_400_000); // two 5 MB parts
  // part 2 is dropped once on arrival; the client's own retry must recover without re-sending part 1
  expect((await request.post("/__fake/drop", { data: { match: "PUT /api/v1/uploads/*/parts/2", when: "before", times: 1 } })).status()).toBe(200);
  await pick(page, "IMG_0005.jpg", big);
  await expect(upRows(page).first()).toHaveAttribute("data-state", "done", { timeout: 40_000 });
  const log = await fakeLog(request);
  const put = (n: number) => log.filter((r) => r.method === "PUT" && new RegExp(`/uploads/[^/]+/parts/${n}$`).test(r.url));
  expect(put(1).length).toBe(1);
  expect(put(2).length).toBeGreaterThanOrEqual(2);
  expect(put(2).some((r) => r.status === null)).toBe(true);
  const f = (await stored(page, "IMG_0005.jpg"))!;
  const bytes = await fakeFileBytes(page.request, f.id);
  expect(sha256Hex(bytes)).toBe(f.sha256);
  expect(readExif(bytes).hasGpsPointer).toBe(false);
});

test("a long outage ends in Failed with Retry; Retry resumes without re-sending confirmed parts", async ({ page, request }) => {
  const big = await makeGpsJpeg(page, 5_400_000);
  // 4 drops = the first try and the client's 3 retries (netting-client default): the row fails
  expect((await request.post("/__fake/drop", { data: { match: "PUT /api/v1/uploads/*/parts/2", when: "before", times: 4 } })).status()).toBe(200);
  await pick(page, "IMG_0006.jpg", big);
  const r0 = upRows(page).first();
  await expect(r0).toHaveAttribute("data-state", "failed", { timeout: 45_000 });
  await expect(r0.getByTestId("upload-retry")).toBeVisible();
  expect((await joltState(page)).uploads[0].state).toBe("failed");
  expect(await stored(page, "IMG_0006.jpg")).toBeUndefined();
  await r0.getByTestId("upload-retry").click();
  await expect(r0).toHaveAttribute("data-state", "done", { timeout: 40_000 });
  const log = await fakeLog(request);
  expect(log.filter((r) => r.method === "PUT" && /\/parts\/1$/.test(r.url)).length).toBe(1); // resumed, not restarted
  const created = log.filter((r) => r.method === "POST" && /\/api\/v1\/uploads$/.test(r.url.split("?")[0]));
  expect(created.length).toBe(1);
  const f = (await stored(page, "IMG_0006.jpg"))!;
  expect(sha256Hex(await fakeFileBytes(page.request, f.id))).toBe(f.sha256);
});

test("every upload request carries an Idempotency-Key and the bearer token", async ({ page, request }) => {
  await pick(page, "IMG_0007.jpg", await makeGpsJpeg(page));
  await expect(upRows(page).first()).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  const posts = (await fakeLog(request)).filter((r) => r.method !== "GET" && /\/api\/v1\/(uploads|jolt\/files)/.test(r.url));
  expect(posts.length).toBeGreaterThanOrEqual(3);
  for (const r of posts) {
    expect(r.headers.authorization).toMatch(/^Bearer /);
    if (r.method === "POST") expect(r.headers["idempotency-key"]).toBeTruthy();
  }
  const place = posts.find((r) => r.method === "POST" && /\/jolt\/files$/.test(r.url.split("?")[0]));
  expect(place, "POST /jolt/files places the upload").toBeTruthy();
});

test("upload screen: touch-size controls, queue row fits, no horizontal scroll", async ({ page }) => {
  await pick(page, "IMG_0008.jpg", await makeGpsJpeg(page));
  await expect(upRows(page)).toHaveCount(1);
  for (const id of ["upload-camera-button", "upload-library-button", "upload-dest-change", "upload-back"]) {
    const box = await tid(page, id).boundingBox();
    expect(box, id).toBeTruthy();
    expect(box!.height, id).toBeGreaterThanOrEqual(43);
  }
  const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.body.scrollWidth - innerWidth]);
  expect(over.every((n) => n <= 0)).toBe(true);
  await expect(upRows(page).first().getByTestId("upload-name")).toBeVisible();
});
