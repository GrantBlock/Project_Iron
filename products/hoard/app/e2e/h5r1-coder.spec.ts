import { expect, test } from "@playwright/test";
import { tid } from "./helpers";
import { SECRET, openFolders, openJolt, putArchive, putFile, row } from "./helpers/jolt";
import { FAKE_TOKEN, fakePost, openPaired, resetFake } from "./helpers/pair";

// H5 review r1 regressions (Hrongar's own tests; Lydia's H5 specs are untouched).
test.afterEach(async ({ request }) => resetFake(request));

test("an SVG named .png (served as image/svg+xml) is never shown and never runs", async ({ page }) => {
  await openPaired(page);
  await putFile(page.request, "/Shared/r1/evil.png", "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" onload="window.__pwned=1"><script>window.__pwned=2</script></svg>');
  await openJolt(page);
  await openFolders(page, ["r1"]);
  await row(page, "evil.png").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
  await expect(tid(page, "screen-preview")).toContainText(/don't match its name/i);
  await expect(tid(page, "preview-image")).toHaveCount(0);
  await expect(page.locator("img, object, embed, iframe")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
});

test("a .svg file is download only", async ({ page }) => {
  await openPaired(page);
  await putFile(page.request, "/Shared/r1/logo.svg", "image/svg+xml", "<svg xmlns='http://www.w3.org/2000/svg'/>");
  await openJolt(page);
  await openFolders(page, ["r1"]);
  await row(page, "logo.svg").click();
  await expect(tid(page, "screen-preview")).toContainText(/No preview/i);
  const [dl] = await Promise.all([page.waitForEvent("download"), tid(page, "preview-download").click()]);
  expect(dl.suggestedFilename()).toBe("logo.svg");
});

test("Copy writes the full clip text even when the list's preview is cut short", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL!).origin });
  await openPaired(page);
  const full = "long clip " + "x".repeat(300) + " end";
  await fakePost(page.request, "/__fake/clips", { replace: true, clips: [{ text: full, preview: full.slice(0, 200), sourcePC: "[pc-1]", sourceApp: "Terminal" }] });
  await openJolt(page);
  await tid(page, "jolt-segment-clipboard").click();
  await tid(page, "clip-copy").first().click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(full);
});

test("a masked clip is never fetched and never stored (IndexedDB, localStorage)", async ({ page }) => {
  await openPaired(page);
  await fakePost(page.request, "/__fake/clips", { replace: true, clips: [{ text: SECRET, masked: true, sourcePC: "[pc-1]", sourceApp: "Browser" }] });
  await openJolt(page);
  await tid(page, "jolt-segment-clipboard").click();
  await expect(page.locator('[data-testid="clip-row"][data-masked="true"]')).toBeVisible();
  await page.locator('[data-testid="clip-row"][data-masked="true"]').click({ force: true });
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForFunction(() => typeof (window as unknown as { __hoard?: unknown }).__hoard === "object");
  const dump = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const req = indexedDB.open("hoard");
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("kv")) return resolve("");
          const all = db.transaction("kv").objectStore("kv").getAll();
          all.onsuccess = () => resolve(JSON.stringify(all.result, (_k, v) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : v)) + JSON.stringify({ ...localStorage }));
          all.onerror = () => resolve("");
        };
        req.onerror = () => resolve("");
      }),
  );
  expect(dump.length).toBeGreaterThan(0);
  expect(dump).not.toContain("H5SECRET");
  const log = (await (await page.request.get("/__fake/log")).json()).requests as { url: string }[];
  expect(log.filter((r) => /\/jolt\/clips\/[^/?]+/.test(r.url))).toEqual([]);
});

test("a HEIC photo is sent as is with a visible 'Location not removed (HEIC)' notice", async ({ page }) => {
  await openPaired(page);
  await openJolt(page);
  await tid(page, "jolt-upload-button").click();
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic\0\0\0\0mif1heic"), Buffer.alloc(64, 7)]);
  await tid(page, "upload-library-input").setInputFiles({ name: "IMG_0100.HEIC", mimeType: "image/heic", buffer: heic });
  const r = tid(page, "upload-row").first();
  await expect(r).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await expect(r.getByTestId("upload-note")).toHaveText("Location not removed (HEIC)");
  await expect(r).not.toContainText("Location removed");
});

test("a format Hoard cannot clean (TIFF) is refused, not sent, with no Retry", async ({ page }) => {
  await openPaired(page);
  await openJolt(page);
  await tid(page, "jolt-upload-button").click();
  await tid(page, "upload-library-input").setInputFiles({ name: "scan.tif", mimeType: "image/tiff", buffer: Buffer.from([0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0]) });
  const r = tid(page, "upload-row").first();
  await expect(r).toHaveAttribute("data-state", "failed");
  await expect(r.getByTestId("upload-retry")).toHaveCount(0);
  const log = (await (await page.request.get("/__fake/log")).json()).requests as { url: string }[];
  expect(log.filter((x) => x.url.startsWith("/api/v1/uploads"))).toEqual([]);
});

test("file downloads carry nosniff, attachment and a sandbox CSP; odd archive entry names are refused", async ({ request }) => {
  await resetFake(request);
  const { id } = await putFile(request, "/Shared/r1/a.txt", "text/plain", "hi");
  const res = await request.get(`/api/v1/jolt/files/${id}`, { headers: { authorization: `Bearer ${FAKE_TOKEN}` } });
  expect(res.status()).toBe(200);
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename\*=UTF-8''a\.txt$/);
  expect(res.headers()["content-security-policy"]).toBe("sandbox");
  for (const name of ["../evil.txt", "..", ".", "a\\b"]) {
    const r = await request.post("/__fake/archive", { data: { path: "/Shared/r1/b.zip", mime: "application/zip", entries: [{ name, mime: "text/plain", text: "x" }] } });
    expect(r.status(), name).toBe(400);
  }
  await putArchive(request, "/Shared/r1/c.zip", "application/zip", [{ name: "ok.txt", mime: "text/plain", text: "x" }]);
});
