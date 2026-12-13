import { expect, test, type Page } from "@playwright/test";

// T4 acceptance (Lydia, written before the app): a clip that came from Collide on another PC appears in the active
// session's list in the right sidebar with the origin "Collide" and the source PC, in the browser build (`pnpm e2e`).
// Desktop 1440 × 900 and phone 390 × 844. The browser build has no host, so the clip-added push is injected through a
// test-only door.
//
// What the app must provide:
//   - Test-only injection (dev builds only: import.meta.env.DEV, and only with ?fake in the URL; never in a production
//     build, never without ?fake): window.__shatterFake = { clipAdded(clip: Clip): void } delivers `clip` exactly as a
//     host's "clip-added" SSE event would (Clip as in src/native/clip.ts: id, sessionId, type, origin, name, sourcePC,
//     createdAt, scope, pullOnly, flagged, files). ?fake combines with the browser build's own sessions.
//   - Right sidebar <aside aria-label="Clipboard"> holds a list (role list) named "Clipboard": the communal clips of the
//     active session (the session tab in front), newest first, one listitem per clip, each showing the clip's name,
//     the origin label ("Collide" for origin "collide") and the source PC (sourcePC) as visible text. Clips of other
//     sessions are not in it; switching session tabs switches the list. (T5 adds Copy / Unpin / Open and Copies.)
//   - window.__shatter.state() adds (reference/HOOK.md, T4)
//       transfers: { id: string, kind: "snip" | "markdown", name: string, from: string, at: string }[]
//     the last 20 clips that came from Collide (origin "collide", any session), newest first: id = clip.id,
//     kind = clip.type, name = clip.name, from = clip.sourcePC, at = clip.createdAt. [] at start.

type Transfer = { id: string; kind: string; name: string; from: string; at: string };
type St = { activeSession: string | null; sessions: { id: string; name: string }[]; transfers: Transfer[] };
type Hooked = { __shatter?: { state?: () => St }; __shatterFake?: { clipAdded?: (c: unknown) => void } };

async function open(page: Page, url = "/?fake") {
  await page.goto(url);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__shatter!.state!());
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const clipboard = (page: Page) => page.getByRole("complementary", { name: "Clipboard" }).getByRole("list", { name: "Clipboard" });
const clipItem = (page: Page, name: string) => clipboard(page).getByRole("listitem").filter({ hasText: name });

async function newSession(page: Page) {
  const before = (await state(page)).sessions.map((s) => s.id);
  await sessionsAside(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before.length + 1);
  return (await state(page)).sessions.find((s) => !before.includes(s.id))!;
}

let seq = 0;
function clip(sessionId: string, over: Record<string, unknown> = {}) {
  seq += 1;
  const at = new Date(Date.UTC(2026, 11, 11, 9, 30, seq)).toISOString();
  return {
    id: `clip-${seq}`,
    sessionId,
    type: "snip",
    origin: "collide",
    name: `markup-${seq}`,
    sourcePC: "pc-2",
    createdAt: at,
    scope: "communal",
    pullOnly: false,
    flagged: false,
    files: [
      { name: "source.png", size: 1200 },
      { name: "annotations.json", size: 300 },
      { name: "export.png", size: 1500 },
    ],
    ...over,
  };
}
async function inject(page: Page, c: ReturnType<typeof clip>) {
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatterFake?.clipAdded === "function");
  await page.evaluate((x) => (window as unknown as Hooked).__shatterFake!.clipAdded!(x), c);
  return c;
}
const asTransfer = (c: ReturnType<typeof clip>): Transfer => ({ id: c.id, kind: c.type, name: c.name, from: c.sourcePC, at: c.createdAt });

test.describe("T4 Collide transfer (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("transfers is [] at start and __shatterFake exists only with ?fake", async ({ page }) => {
    await open(page, "/");
    expect((await state(page)).transfers).toEqual([]);
    expect(await page.evaluate(() => typeof (window as unknown as Hooked).__shatterFake)).toBe("undefined");
    await open(page, "/?fake");
    expect((await state(page)).transfers).toEqual([]);
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatterFake?.clipAdded === "function");
  });

  test("a Collide clip shows in its session's list with origin Collide and the source PC", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    const b = await newSession(page);
    expect((await state(page)).activeSession).toBe(b.id);

    const snip = await inject(page, clip(a.id, { name: "markup-2026-12-11-0930", sourcePC: "pc-2" }));
    const md = await inject(page, clip(b.id, { type: "markdown", name: "review-notes.md", sourcePC: "pc-3", files: [{ name: "review-notes.md", size: 180 }] }));

    // The hook: newest first, exactly these fields.
    await expect.poll(async () => (await state(page)).transfers).toEqual([asTransfer(md), asTransfer(snip)]);

    // Session B is in front: its markdown clip, not A's snip.
    const mdRow = clipItem(page, "review-notes.md");
    await expect(mdRow).toHaveCount(1);
    await expect(mdRow).toContainText("Collide");
    await expect(mdRow).toContainText("pc-3");
    await expect(clipItem(page, "markup-2026-12-11-0930")).toHaveCount(0);

    // Switch to A: the list follows the session tab.
    await sessionsAside(page).getByRole("button", { name: a.name, exact: true }).click();
    await expect.poll(async () => (await state(page)).activeSession).toBe(a.id);
    const snipRow = clipItem(page, "markup-2026-12-11-0930");
    await expect(snipRow).toHaveCount(1);
    await expect(snipRow).toContainText("Collide");
    await expect(snipRow).toContainText("pc-2");
    await expect(clipItem(page, "review-notes.md")).toHaveCount(0);
  });

  test("the list is newest first; the hook keeps the last 20 Collide transfers only", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    const injected: ReturnType<typeof clip>[] = [];
    for (let i = 0; i < 25; i++) injected.push(await inject(page, clip(s.id, { name: `snip ${String(i + 1).padStart(2, "0")}` })));
    // A non-Collide clip in the same session, older than every snip: the hook leaves it out, the list shows it last.
    const other = await inject(page, clip(s.id, { origin: "claude-app", type: "markdown", name: "from claude app", files: [{ name: "reply.md", size: 10 }], createdAt: new Date(Date.UTC(2026, 11, 11, 9, 0, 0)).toISOString() }));

    await expect.poll(async () => (await state(page)).transfers.length).toBe(20);
    const t = (await state(page)).transfers;
    expect(t).toEqual(injected.slice(5).reverse().map(asTransfer));
    expect(t.map((x) => x.id)).not.toContain(other.id);

    // A fresh object every call.
    const one = await page.evaluate(() => {
      const h = (window as unknown as Hooked).__shatter!.state!;
      const x = h();
      x.transfers.length = 0;
      return h().transfers.length;
    });
    expect(one).toBe(20);

    // The visible list: newest first.
    const rows = clipboard(page).getByRole("listitem");
    await expect(rows.first()).toContainText("snip 25");
    const texts = await rows.allInnerTexts();
    const i25 = texts.findIndex((x) => x.includes("snip 25"));
    const i24 = texts.findIndex((x) => x.includes("snip 24"));
    expect(i25).toBeGreaterThanOrEqual(0);
    expect(i24).toBeGreaterThan(i25);
    expect(texts.findIndex((x) => x.includes("from claude app"))).toBe(texts.length - 1);
  });
});

test.describe("T4 Collide transfer (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the transferred clip shows in the Clipboard panel on a phone", async ({ page }) => {
    await open(page);
    if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
    const s = await newSession(page);
    expect((await state(page)).activeSession).toBe(s.id);
    await inject(page, clip(s.id, { name: "phone-markup", sourcePC: "pc-2" }));
    if (!(await page.getByRole("complementary", { name: "Clipboard" }).isVisible())) await page.getByRole("button", { name: "Show or hide clipboard" }).click();
    const row = clipItem(page, "phone-markup");
    await expect(row).toBeVisible();
    await expect(row).toContainText("Collide");
    await expect(row).toContainText("pc-2");
    expect((await state(page)).transfers.map((t) => t.name)).toEqual(["phone-markup"]);
  });
});
