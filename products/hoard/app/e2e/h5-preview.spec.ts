import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { tid } from "./helpers";
import { PDF_BYTES, PLAIN_TXT, makePng, openFolders, openJolt, row, seedJolt, sha256Hex } from "./helpers/jolt";
import { openPaired, resetFake } from "./helpers/pair";

// H5 acceptance: S2a File preview. Selectors: TEST-CONTRACT.md "H5 test contract".

const stubShare = () => {
  const w = window as unknown as { __shared: unknown[] };
  w.__shared = [];
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: async (d: { title?: string; text?: string; url?: string; files?: File[] }) => {
      w.__shared.push({ title: d.title, text: d.text, url: d.url, files: (d.files ?? []).map((f) => ({ name: f.name, size: f.size, type: f.type })) });
    },
  });
};
const noShare = () => {
  Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  Object.defineProperty(navigator, "canShare", { configurable: true, value: undefined });
};

async function toProjects(page: import("@playwright/test").Page) {
  await seedJolt(page.request);
  await openJolt(page);
  await openFolders(page, ["Hoard", "Projects"]);
}
test.afterEach(async ({ request }) => resetFake(request));

test("image preview shows the picture and the Collide note; no Edit", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await row(page, "site-photo.png").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
  await expect(tid(page, "preview-title")).toContainText("site-photo.png");
  const img = tid(page, "preview-image");
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(8);
  await expect(tid(page, "preview-collide-note")).toContainText("Collide");
  await expect(tid(page, "preview-collide-note")).toContainText(/PC|desktop/i);
  await expect(tid(page, "preview-edit")).toHaveCount(0);
});

test("the image is fetched with the bearer token, never with a token in its URL", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await row(page, "site-photo.png").click();
  await expect(tid(page, "preview-image")).toBeVisible();
  const src = await tid(page, "preview-image").getAttribute("src");
  expect(src ?? "").toMatch(/^(blob:|data:)/);
  const log = (await (await page.request.get("/__fake/log")).json()).requests as { url: string; headers: Record<string, string> }[];
  const get = log.filter((r) => /\/jolt\/files\/[^/]+$/.test(r.url.split("?")[0]));
  expect(get.length).toBeGreaterThan(0);
  for (const r of get) {
    expect(r.headers.authorization).toMatch(/^Bearer /);
    expect(r.url.toLowerCase()).not.toMatch(/token|bearer/);
  }
});

test("PDF preview: a blob frame, or else Open and Download", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await row(page, "spec.pdf").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
  const frame = tid(page, "preview-pdf");
  const fallback = tid(page, "preview-pdf-fallback");
  await expect(frame.or(fallback).first()).toBeVisible();
  if (await frame.count()) {
    const url = (await frame.getAttribute("src")) ?? (await frame.getAttribute("data")) ?? "";
    expect(url).toMatch(/^blob:/);
  } else {
    await expect(fallback.getByRole("link", { name: /open/i }).or(fallback.getByRole("button", { name: /open/i }))).toBeVisible();
    await expect(tid(page, "preview-download")).toBeVisible();
  }
  await expect(tid(page, "preview-edit")).toHaveCount(0);
  await expect(tid(page, "preview-collide-note")).toHaveCount(0);
});

test("Markdown is rendered", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await row(page, "notes.md").click();
  const md = tid(page, "preview-markdown");
  await expect(md).toBeVisible();
  await expect(md.locator("h1")).toHaveText("Site notes");
  await expect(md.locator("strong")).toHaveText("bold");
  await expect(md.locator("li")).toHaveCount(2);
});

test("Markdown HTML is escaped: no element, no script, no handler", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  const dialogs: string[] = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await row(page, "evil.md").click();
  const md = tid(page, "preview-markdown");
  await expect(md.locator("h1")).toHaveText("Evil title");
  await page.waitForTimeout(500);
  await expect(md.locator("img, script, iframe, object, embed, style")).toHaveCount(0);
  await expect(md.locator("[onerror], [onload], [onclick]")).toHaveCount(0);
  await expect(md.locator('a[href^="javascript:" i]')).toHaveCount(0);
  const text = await md.innerText();
  expect(text).toContain('<img src="x" onerror="window.__pwned=1">');
  expect(text).toContain("<script>window.__pwned=2</script>");
  expect(text).toContain("Plain");
  await expect(md.locator("strong")).toHaveText("bold");
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(dialogs).toEqual([]);
});

test("text file preview shows the text, HTML-looking text stays text", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await row(page, "plain.txt").click();
  const t = tid(page, "preview-text");
  await expect(t).toBeVisible();
  expect((await t.innerText()).replace(/\r/g, "").trimEnd()).toBe(PLAIN_TXT.trimEnd());
  await expect(t.locator("b")).toHaveCount(0);
  await expect(tid(page, "preview-edit")).toHaveCount(0);
});

test("Edit shows on .md only, and is enabled (H8 supersedes: it was disabled until H8)", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await row(page, "notes.md").click();
  await expect(tid(page, "preview-edit")).toBeVisible();
  await expect(tid(page, "preview-edit")).toBeEnabled();
  await expect(tid(page, "preview-collide-note")).toHaveCount(0);
});

test("any file opens in 2 taps or fewer from the folder it is in", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  const views: Record<string, string> = { "site-photo.png": "preview-image", "spec.pdf": "preview-pdf", "notes.md": "preview-markdown", "plain.txt": "preview-text" };
  for (const [name, view] of Object.entries(views)) {
    await row(page, name).click(); // tap 1
    await expect(tid(page, "screen-preview")).toBeVisible();
    await expect(tid(page, view).or(tid(page, "preview-pdf-fallback")).first()).toBeVisible();
    await tid(page, "preview-back").click();
    await expect(tid(page, "screen-jolt")).toBeVisible();
    await expect(row(page, name)).toBeVisible(); // back in the same folder
  }
  // a file inside an archive: archive (1), file (2)
  await row(page, "bundle.jolt").click();
  await row(page, "inside.md").click();
  await expect(tid(page, "preview-markdown")).toBeVisible();
});

test("Download saves the exact bytes under the file's name", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await row(page, "site-photo.png").click();
  const [dl] = await Promise.all([page.waitForEvent("download"), tid(page, "preview-download").click()]);
  expect(dl.suggestedFilename()).toBe("site-photo.png");
  const path = await dl.path();
  expect(sha256Hex(readFileSync(path))).toBe(sha256Hex(makePng()));
  await page.waitForTimeout(100);
  await tid(page, "preview-back").click();
  await row(page, "spec.pdf").click();
  const [dl2] = await Promise.all([page.waitForEvent("download"), tid(page, "preview-download").click()]);
  expect(dl2.suggestedFilename()).toBe("spec.pdf");
  expect(sha256Hex(readFileSync((await dl2.path())!))).toBe(sha256Hex(PDF_BYTES));
});

test("Share out uses navigator.share with the file when present", async ({ page }) => {
  await page.addInitScript(stubShare);
  await openPaired(page);
  await toProjects(page);
  await row(page, "notes.md").click();
  await tid(page, "preview-share").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
  const shared = (await page.evaluate(() => (window as unknown as { __shared: { files: { name: string }[] }[] }).__shared))[0];
  expect(shared.files.map((f) => f.name)).toEqual(["notes.md"]);
});

test("Share out falls back to Download when navigator.share is missing", async ({ page }) => {
  await page.addInitScript(noShare);
  await openPaired(page);
  await toProjects(page);
  await row(page, "plain.txt").click();
  const [dl] = await Promise.all([page.waitForEvent("download"), tid(page, "preview-share").click()]);
  expect(dl.suggestedFilename()).toBe("plain.txt");
});

test("preview: touch-size buttons, no horizontal scroll, evil markdown fits", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await row(page, "evil.md").click();
  await expect(tid(page, "preview-markdown")).toBeVisible();
  for (const id of ["preview-back", "preview-download", "preview-share"]) {
    const box = await tid(page, id).boundingBox();
    expect(box, id).toBeTruthy();
    expect(box!.height, id).toBeGreaterThanOrEqual(43);
  }
  const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.body.scrollWidth - innerWidth]);
  expect(over.every((n) => n <= 0)).toBe(true);
});

test("a file found by search opens in the preview too", async ({ page }) => {
  await openPaired(page);
  await toProjects(page);
  await tid(page, "jolt-search").fill("spec");
  await expect.poll(async () => page.getByTestId("file-row").count()).toBe(1);
  await row(page, "spec.pdf").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
});
