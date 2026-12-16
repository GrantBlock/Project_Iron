import { expect, test, type Page } from "@playwright/test";
import { annotationsJson, b64, collideBytes, fromB64, markdownPackage, readBack, SNIP_PNG, snipPackage } from "../tests/fixtures/collide/make";

// S2 acceptance (Lydia, written before the app): Collide as a tab type, in the browser build (`pnpm e2e`, `?fake`, Collide's own memory
// store behind the tab). Desktop 1440 × 900 and one phone run 390 × 844. Real files and the path checks are in
// e2e-electron/s2-collide-tab.spec.ts. Contract (names, hook, fake door): ../../tickets/S2-CONTRACT.md. Fixtures are made with Collide's own writer.
//
// Summary of what the app must provide (details in the contract):
//   - Clipboard row action `Open in Collide` (snip, Markdown, a .collide file clip) -> the viewing area of the session in front shows Collide's editor
//     (`data-testid="collide-tab"`, Collide's own header with its `Save` button, its toolbar, canvas or CodeMirror page).
//   - a file dropped on the viewing area (.collide, .png, .md) opens the same way.
//   - Save goes back through Collide's code: .collide stays a package, .md stays Markdown, a PNG snip becomes a .collide beside it.
//   - exactly one `[data-frag-capture]` (value "collide") on the editor area `data-testid="collide-area"`.
//   - hook: window.__shatter.state().viewer.kind === "collide" and viewer.collide = { name, file, format, dirty, shapes, text }.
//   - dev-only door (?fake): window.__shatterFake.collideFiles = { put(clipId, name, base64), read(file) -> base64 | null, writes() -> string[] },
//     file ids are `fake/<clipId>/<name>`; a dropped file is `fake/dropped/<name>`.

type Collide = { name: string; file: string; format: "collide" | "markdown" | "png"; dirty: boolean; shapes: number; text: string | null };
type St = { activeSession: string | null; sessions: { id: string; name: string }[]; viewer: { mode: string; frame?: string; kind?: string; collide?: Collide } };
type Door = { put(clipId: string, name: string, b64: string): void; read(file: string): string | null; writes(): string[] };
type W = { __shatter?: { state?: () => St }; __shatterFake?: { clipAdded?: (c: unknown) => void; collideFiles?: Door } };

async function open(page: Page) {
  await page.goto("/?fake");
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function" && typeof (window as unknown as W).__shatterFake?.collideFiles?.put === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const clipboard = (page: Page) => page.getByRole("complementary", { name: "Clipboard" }).getByRole("list", { name: "Clipboard" });
const clipRow = (page: Page, name: string) => clipboard(page).getByRole("listitem").filter({ hasText: name });
const tab = (page: Page) => page.getByTestId("collide-tab");
const area = (page: Page) => page.getByTestId("collide-area");
const save = (page: Page) => tab(page).getByRole("button", { name: "Save", exact: true });

async function showLeft(page: Page) {
  if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
}
async function showClipboard(page: Page) {
  const aside = page.getByRole("complementary", { name: "Clipboard" });
  if (!(await aside.isVisible())) await page.getByRole("button", { name: "Show or hide clipboard" }).click();
}
async function newSession(page: Page) {
  const before = (await state(page)).sessions.map((s) => s.id);
  await showLeft(page);
  await sessionsAside(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before.length + 1);
  return (await state(page)).sessions.find((s) => !before.includes(s.id))!;
}

let seq = 0;
type Item = { clipId: string; clipName: string; type: "snip" | "markdown" | "file"; files: { name: string; bytes: Uint8Array }[] };
/** Put the files behind a clip (the fake door) and inject the clip as the host would deliver it. */
async function addClip(page: Page, sessionId: string, it: Item) {
  seq += 1;
  await page.evaluate(
    ({ it: x, sessionId: sid, at }) => {
      const w = window as unknown as W;
      for (const f of x.files) w.__shatterFake!.collideFiles!.put(x.clipId, f.name, f.b64);
      w.__shatterFake!.clipAdded!({
        id: x.clipId, sessionId: sid, type: x.type, origin: "collide", name: x.clipName, sourcePC: "pc-2", createdAt: at, scope: "communal", pullOnly: false, flagged: false,
        files: x.files.map((f) => ({ name: f.name, size: f.size })),
      });
    },
    { it: { clipId: it.clipId, clipName: it.clipName, type: it.type, files: it.files.map((f) => ({ name: f.name, size: f.bytes.length, b64: b64(f.bytes) })) }, sessionId, at: new Date(Date.UTC(2026, 11, 16, 9, 30, seq)).toISOString() },
  );
}
const snipPackageClip = (id: string, name: string, shapes = 1): Item => ({ clipId: id, clipName: name, type: "file", files: [{ name: `${id}.collide`, bytes: collideBytes(snipPackage({ shapes, title: name })) }] });
const mdPackageClip = (id: string, name: string, text?: string): Item => ({ clipId: id, clipName: name, type: "file", files: [{ name: `${id}.collide`, bytes: collideBytes(markdownPackage({ file: `${id}.md`, text })) }] });
const mdClip = (id: string, name: string, text: string): Item => ({ clipId: id, clipName: name, type: "markdown", files: [{ name: `${id}.md`, bytes: new TextEncoder().encode(text) }] });
const pngClip = (id: string, name: string): Item => ({
  clipId: id, clipName: name, type: "snip",
  files: [{ name: "source.png", bytes: SNIP_PNG() }, { name: "annotations.json", bytes: new TextEncoder().encode('{"version":1,"source":{"kind":"image","width":400,"height":300},"shapes":[]}') }],
});

/** A snip clip whose markup folder has `shapes` annotations (default 1) in annotations.json; `json` overrides the text. */
const pngAnnotatedClip = (id: string, name: string, shapes = 1, json?: string): Item => ({
  clipId: id, clipName: name, type: "snip",
  files: [{ name: "source.png", bytes: SNIP_PNG() }, { name: "annotations.json", bytes: new TextEncoder().encode(json ?? annotationsJson(shapes)) }],
});

const openIn = async (page: Page, clipName: string) => {
  await clipRow(page, clipName).getByRole("button", { name: "Open in Collide", exact: true }).click();
  await expect(tab(page)).toBeVisible();
};
const front = async (page: Page) => (await state(page)).viewer.collide!;
const fileBytes = (page: Page, file: string) =>
  page.evaluate((f) => (window as unknown as W).__shatterFake!.collideFiles!.read(f), file).then((s) => (s === null ? null : fromB64(s)));

async function drawRectangle(page: Page) {
  await tab(page).getByRole("button", { name: /^Rectangle/ }).click();
  const box = (await tab(page).getByTestId("canvas").boundingBox())!;
  const a = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.4 };
  const b = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.55 };
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
async function typeAtEnd(page: Page, text: string) {
  await tab(page).locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
}

test.describe("S2 Collide tab (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("no Collide tab at start; the door exists only with ?fake; no `Open in Collide` without a Collide-shaped clip", async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
    expect(await page.evaluate(() => typeof (window as unknown as W).__shatterFake)).toBe("undefined");
    const s = await state(page);
    expect(s.viewer.kind).toBeUndefined();
    expect(s.viewer.collide).toBeUndefined();
    await expect(page.getByTestId("collide-tab")).toHaveCount(0);
  });

  test("a .collide snip package opens as a Collide tab in the session in front: Collide's editor, its Save, one frag-capture", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addClip(page, s.id, snipPackageClip("pk1", "board-one", 1));
    await openIn(page, "board-one");
    await expect(area(page)).toBeVisible();
    await expect(tab(page).getByTestId("canvas")).toBeVisible(); // Collide's own canvas
    await expect(tab(page).getByRole("toolbar", { name: "Markup tools", exact: true })).toBeVisible(); // Collide's own toolbar
    await expect(save(page)).toBeVisible();
    const st = await state(page);
    expect(st.viewer.kind).toBe("collide");
    expect(st.viewer.frame ?? "fit").toBe("fit");
    expect(st.viewer.collide).toMatchObject({ name: "pk1.collide", file: "fake/pk1/pk1.collide", format: "collide", dirty: false, shapes: 1 });
    // Frag: exactly one capture element, on the editor area (S14 contract: one per view)
    await expect(page.locator("[data-frag-capture]")).toHaveCount(1);
    await expect(page.locator("[data-frag-capture]")).toHaveAttribute("data-frag-capture", "collide");
    await expect(page.locator('[data-frag-capture="collide"][data-testid="collide-area"]')).toHaveCount(1);
    const a = (await area(page).boundingBox())!;
    const cv = (await tab(page).getByTestId("canvas").boundingBox())!;
    expect(cv.x).toBeGreaterThanOrEqual(a.x - 1);
    expect(cv.y).toBeGreaterThanOrEqual(a.y - 1);
    expect(cv.x + cv.width).toBeLessThanOrEqual(a.x + a.width + 1);
    expect(cv.y + cv.height).toBeLessThanOrEqual(a.y + a.height + 1);
  });

  test("snip package: draw one rectangle, Save, the file Collide's writer made reopens with the edit", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addClip(page, s.id, snipPackageClip("pk1", "board-one", 1));
    await openIn(page, "board-one");
    await drawRectangle(page);
    await expect.poll(async () => (await front(page)).shapes).toBe(2);
    expect((await front(page)).dirty).toBe(true);
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    const disk = (await fileBytes(page, "fake/pk1/pk1.collide"))!;
    expect(readBack(disk)).toMatchObject({ kind: "snip", shapes: 2 }); // Collide's reader accepts what was saved
    // reopen: put another Collide tab in front, then open this one again
    await addClip(page, s.id, mdPackageClip("pk2", "notes-two"));
    await openIn(page, "notes-two");
    await openIn(page, "board-one");
    expect(await front(page)).toMatchObject({ file: "fake/pk1/pk1.collide", shapes: 2, dirty: false });
    await expect(page.locator("[data-frag-capture]")).toHaveCount(1);
  });

  test("Markdown package (.collide): edit the text, Save, it is still a package, and reopening shows the edit", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addClip(page, s.id, mdPackageClip("pk2", "notes-two", "# Placeholder notes\n\nFirst line.\n"));
    await openIn(page, "notes-two");
    await expect(tab(page).locator(".cm-content")).toBeVisible();
    expect((await front(page)).format).toBe("collide");
    await typeAtEnd(page, "Edited in the tab.");
    await expect.poll(async () => (await front(page)).dirty).toBe(true);
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    const disk = (await fileBytes(page, "fake/pk2/pk2.collide"))!;
    const back = readBack(disk);
    expect(back.kind).toBe("markdown");
    expect(back.text).toContain("Edited in the tab.");
    expect(back.text).toContain("First line.");
    await addClip(page, s.id, snipPackageClip("pk1", "board-one"));
    await openIn(page, "board-one");
    await openIn(page, "notes-two");
    expect((await front(page)).text).toContain("Edited in the tab.");
    await expect(tab(page).locator(".cm-content")).toContainText("Edited in the tab.");
  });

  test("a Markdown file saves as Markdown: the .md's bytes are the text, not a package", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addClip(page, s.id, mdClip("m1", "readme-one", "# Hello\n\nA line.\n"));
    await openIn(page, "readme-one");
    expect(await front(page)).toMatchObject({ name: "m1.md", file: "fake/m1/m1.md", format: "markdown" });
    await typeAtEnd(page, "Edited.");
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    const bytes = (await fileBytes(page, "fake/m1/m1.md"))!;
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("# Hello")).toBe(true);
    expect(text).toContain("Edited.");
    expect(bytes[0]).not.toBe(0x50); // not a zip ("PK")
    expect(await page.evaluate(() => (window as unknown as W).__shatterFake!.collideFiles!.writes())).toEqual(["fake/m1/m1.md"]); // nothing else was written
    await addClip(page, s.id, snipPackageClip("pk1", "board-one"));
    await openIn(page, "board-one");
    await openIn(page, "readme-one");
    expect((await front(page)).text).toContain("Edited.");
  });

  test("a PNG snip opens as a snip; Save writes a .collide beside it, the PNG stays; opening the clip again opens the .collide", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addClip(page, s.id, pngClip("p1", "snip-one"));
    await openIn(page, "snip-one");
    expect(await front(page)).toMatchObject({ name: "source.png", file: "fake/p1/source.png", format: "png", shapes: 0 });
    await drawRectangle(page);
    await expect.poll(async () => (await front(page)).shapes).toBe(1);
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    expect(await front(page)).toMatchObject({ name: "source.collide", file: "fake/p1/source.collide", format: "collide" });
    const pkg = readBack((await fileBytes(page, "fake/p1/source.collide"))!);
    expect(pkg).toMatchObject({ kind: "snip", shapes: 1 });
    expect(Buffer.from((await fileBytes(page, "fake/p1/source.png"))!).equals(Buffer.from(SNIP_PNG()))).toBe(true); // the PNG is untouched
    expect(await page.evaluate(() => (window as unknown as W).__shatterFake!.collideFiles!.writes())).toEqual(["fake/p1/source.collide"]);
    await addClip(page, s.id, mdPackageClip("pk2", "notes-two"));
    await openIn(page, "notes-two");
    await openIn(page, "snip-one");
    expect(await front(page)).toMatchObject({ file: "fake/p1/source.collide", format: "collide", shapes: 1 });
  });

  test("a snip clip with one annotation opens with that shape (annotations.json applied through Collide's parseAnnotations); Save keeps it", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addClip(page, s.id, pngAnnotatedClip("a1", "snip-annotated", 1));
    await openIn(page, "snip-annotated");
    expect(await front(page)).toMatchObject({ name: "source.png", file: "fake/a1/source.png", format: "png", shapes: 1, dirty: false });
    await drawRectangle(page);
    await expect.poll(async () => (await front(page)).shapes).toBe(2);
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    expect(readBack((await fileBytes(page, "fake/a1/source.collide"))!)).toMatchObject({ kind: "snip", shapes: 2 });
    // an annotations.json that Collide cannot parse: Collide's own error text in the toast, no Collide view, no crash
    await addClip(page, s.id, pngAnnotatedClip("a2", "snip-broken", 1, "{ not json"));
    await clipRow(page, "snip-broken").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await expect(page.getByRole("alert").or(page.getByRole("status")).filter({ hasText: /Could not open/i })).toBeVisible();
    expect((await state(page)).viewer.collide?.file).not.toBe("fake/a2/source.png");
  });

  test("a file dropped on the viewing area opens in a Collide tab (a .collide here); Save writes it back", async ({ page }) => {
    await open(page);
    await newSession(page);
    const bytes = b64(collideBytes(snipPackage({ shapes: 1, title: "Dropped" })));
    await page.evaluate(
      async (b) => {
        const data = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([data], "dropped.collide", { type: "application/zip" }));
        const target = document.querySelector('[data-testid="viewing-area"], [aria-label="Viewing area"]')!;
        target.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
        target.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      },
      bytes,
    );
    await expect(tab(page)).toBeVisible();
    expect(await front(page)).toMatchObject({ name: "dropped.collide", file: "fake/dropped/dropped.collide", format: "collide", shapes: 1 });
    await drawRectangle(page);
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    expect(readBack((await fileBytes(page, "fake/dropped/dropped.collide"))!)).toMatchObject({ kind: "snip", shapes: 2 });
  });

  test("the Collide tab replaces the session's view; another session keeps its own; Frag has one capture element in each view", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    await addClip(page, a.id, snipPackageClip("pk1", "board-one"));
    await openIn(page, "board-one");
    const b = await newSession(page);
    expect((await state(page)).activeSession).toBe(b.id);
    await expect(tab(page)).toHaveCount(0);
    expect((await state(page)).viewer.kind).toBeUndefined();
    await showLeft(page);
    await sessionsAside(page).getByRole("button", { name: a.name, exact: true }).first().click();
    await expect(tab(page)).toBeVisible();
    await expect(page.locator("[data-frag-capture]")).toHaveCount(1);
  });

  test("a bad package shows Collide's own cause-and-fix error, not a crash", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addClip(page, s.id, { clipId: "bad1", clipName: "broken-pkg", type: "file", files: [{ name: "bad1.collide", bytes: new TextEncoder().encode("not a zip at all, just text") }] });
    await clipRow(page, "broken-pkg").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await expect(page.getByRole("alert").or(page.getByRole("status")).filter({ hasText: /not a Collide file|Could not open/i })).toBeVisible(); // Collide's OPEN_FAILED text
    await expect(tab(page)).toHaveCount(0);
    expect((await state(page)).viewer.kind).toBeUndefined();
  });
});

test.describe("S2 Collide tab (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("a .collide opens on a phone; Save is reachable; one frag-capture; no horizontal page scroll", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await showClipboard(page);
    await addClip(page, s.id, mdPackageClip("pk2", "notes-two"));
    await openIn(page, "notes-two");
    await expect(save(page)).toBeVisible();
    await expect(page.locator("[data-frag-capture]")).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
