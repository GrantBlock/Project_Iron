import { expect, test, type Page } from "@playwright/test";
import { gotoTab, hoardState, openApp, tid } from "./helpers";
import { checkConnection, fakeLog, openPaired, resetFake, setConnection } from "./helpers/pair";
import { addRecent, chip, dotColour, patchHealth, setNode, stateNodes, waitChip } from "./helpers/home";

// H4 acceptance: Home S1 (Computers strip, Netting health, Recent in Shared, offline banner, ActionCards, composer)
// and computer detail S1a. Spec wins over the board (ISSUES 9). Selectors and fake controls: TEST-CONTRACT.md, "H4 test contract".
// SPEC success criterion 2: Home shows each computer's online or offline state and catches up within 5 s of a change.

test.beforeEach(async ({ request }) => resetFake(request));
test.afterEach(async ({ request }) => resetFake(request));

/** Paired, on Home, with the seeded computers drawn (so the cache holds them). */
async function homeReady(page: Page) {
  await openPaired(page, { reset: false });
  await expect(tid(page, "computers-strip")).toBeVisible();
  await expect(chip(page, "pc-1")).toBeVisible();
  await expect(chip(page, "pc-2")).toBeVisible();
}

test.describe("Computers strip", () => {
  test("seeded computers: online gold, offline grey; a name and a status line on each chip", async ({ page }) => {
    await homeReady(page);
    await expect(chip(page, "pc-1")).toHaveAttribute("data-state", "online");
    await expect(chip(page, "pc-2")).toHaveAttribute("data-state", "offline");
    await expect(chip(page, "pc-1")).toContainText("[pc-1]");
    await expect(chip(page, "pc-1")).toContainText(/online/i);
    await expect(chip(page, "pc-2")).toContainText(/offline/i);
    expect(await dotColour(page, "pc-1"), "online and offline dots differ").not.toBe(await dotColour(page, "pc-2"));
    for (const id of ["pc-1", "pc-2"]) {
      const box = (await chip(page, id).boundingBox())!;
      expect(box.height, `${id} chip tap target`).toBeGreaterThanOrEqual(44);
    }
  });

  test("__hoard.state().nodes mirrors the computers", async ({ page }) => {
    await homeReady(page);
    await expect.poll(() => stateNodes(page)).toEqual([
      { id: "pc-1", online: true, path: "direct" },
      { id: "pc-2", online: false, path: "relayed" },
    ]);
  });

  test("a node goes offline on the fake: Home shows it within 5 s (measured)", async ({ page, request }) => {
    await homeReady(page);
    const t0 = Date.now();
    await setNode(request, { id: "pc-1", online: false, lastSeen: new Date().toISOString() });
    await expect(chip(page, "pc-1")).toHaveAttribute("data-state", "offline", { timeout: 5000 });
    const ms = Date.now() - t0;
    test.info().annotations.push({ type: "offline-latency-ms", description: String(ms) });
    expect(ms, "SPEC success criterion 2: under 5 s").toBeLessThan(5000);
    await expect.poll(async () => (await stateNodes(page)).find((n) => n.id === "pc-1")?.online).toBe(false);
  });

  test("an offline node coming back online catches up within 5 s too", async ({ page, request }) => {
    await homeReady(page);
    await setNode(request, { id: "pc-2", online: true, path: "direct" });
    expect(await waitChip(page, "pc-2", "online")).toBeLessThan(5000);
    await setNode(request, { id: "pc-2", online: false });
    expect(await waitChip(page, "pc-2", "offline")).toBeLessThan(5000);
  });

  test("a relayed node shows amber data-state=relayed; direct again goes back to gold", async ({ page, request }) => {
    await homeReady(page);
    const online = await dotColour(page, "pc-1");
    await setNode(request, { id: "pc-1", online: true, path: "relayed" });
    expect(await waitChip(page, "pc-1", "relayed")).toBeLessThan(5000);
    await expect(chip(page, "pc-1")).toContainText(/relayed/i);
    const relayed = await dotColour(page, "pc-1");
    const offline = await dotColour(page, "pc-2");
    expect(relayed, "amber differs from gold").not.toBe(online);
    expect(relayed, "amber differs from grey").not.toBe(offline);
    expect((await stateNodes(page)).find((n) => n.id === "pc-1")).toEqual({ id: "pc-1", online: true, path: "relayed" });
    await setNode(request, { id: "pc-1", online: true, path: "direct" });
    await waitChip(page, "pc-1", "online");
    expect(await dotColour(page, "pc-1")).toBe(online);
  });

  test("an offline node is offline even when its last path was relayed (grey, not amber)", async ({ page, request }) => {
    await homeReady(page);
    await setNode(request, { id: "pc-1", online: false, path: "relayed" });
    await waitChip(page, "pc-1", "offline");
    expect(await dotColour(page, "pc-1")).toBe(await dotColour(page, "pc-2"));
  });

  test("a computer that appears on the fake gets a chip; the strip never scrolls the page sideways", async ({ page, request }) => {
    await homeReady(page);
    for (let i = 3; i <= 6; i++) {
      await setNode(request, { id: `pc-${i}`, name: `[pc-${i}] with a rather long computer name`, os: "windows", online: i % 2 === 0, path: "direct", lastSeen: new Date().toISOString(), apps: [] });
    }
    await expect(chip(page, "pc-6")).toHaveAttribute("data-state", "online", { timeout: 5000 });
    await expect(chip(page, "pc-5")).toHaveAttribute("data-state", "offline");
    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      body: document.body.scrollWidth - document.body.clientWidth,
    }));
    expect(overflow.doc).toBeLessThanOrEqual(0);
    expect(overflow.body).toBeLessThanOrEqual(0);
  });
});

test.describe("Netting health line", () => {
  test("shows version, disk free and relay from GET /health", async ({ page, request }) => {
    await patchHealth(request, { version: "7.8.9", diskFreeBytes: 53_687_091_200 });
    await openPaired(page, { reset: false });
    const line = tid(page, "netting-health");
    await expect(line).toBeVisible();
    await expect(tid(page, "health-version")).toContainText("7.8.9");
    await expect(tid(page, "health-disk")).toContainText(/50(\.0)?\s?(GB|GiB)/i);
    await expect(tid(page, "health-relay")).toContainText(/direct/i);
  });

  test("relay reads relayed when the device path is relayed", async ({ page, request }) => {
    await openPaired(page, { reset: false });
    await setConnection(request, "relayed");
    await checkConnection(page);
    await expect(tid(page, "health-relay")).toContainText(/relayed/i);
    await setConnection(request, "online");
    await checkConnection(page);
    await expect(tid(page, "health-relay")).toContainText(/direct/i);
  });
});

test.describe("Recent in Shared", () => {
  test("lists at most 5 files, newest first, from GET /jolt/shared?recent=5", async ({ page, request }) => {
    await addRecent(request, [1, 2, 3, 4, 5, 6, 7].map((n) => ({ name: `h4-recent-${n}.md`, modifiedAt: `2030-01-0${n}T10:00:00.000Z`, mime: "text/markdown" })));
    await openPaired(page, { reset: false });
    const items = tid(page, "recent-item");
    await expect(items).toHaveCount(5);
    const texts = await items.allInnerTexts();
    [7, 6, 5, 4, 3].forEach((n, i) => expect(texts[i], `item ${i} is newest-first`).toContain(`h4-recent-${n}.md`));
    for (const n of [1, 2]) expect(texts.join("\n")).not.toContain(`h4-recent-${n}.md`);
    const log = await fakeLog(request);
    expect(log.some((r) => r.method === "GET" && /\/api\/v1\/jolt\/shared\?.*recent=5/.test(r.url)), "uses ?recent=5").toBe(true);
  });

  test("folders are not listed; with few files it lists what there is", async ({ page }) => {
    await openPaired(page, { reset: false });
    await expect.poll(() => tid(page, "recent-item").count()).toBeGreaterThan(0);
    expect(await tid(page, "recent-item").count()).toBeLessThanOrEqual(5);
    const texts = (await tid(page, "recent-item").allInnerTexts()).join("\n");
    expect(texts).not.toMatch(/^(notes|Photos)$/m);
  });

  test("a new file shows at the top the next time Home is opened", async ({ page, request }) => {
    await openPaired(page, { reset: false });
    await addRecent(request, [{ name: "h4-fresh.png", modifiedAt: "2031-05-05T10:00:00.000Z", mime: "image/png" }]);
    await gotoTab(page, "jolt");
    await gotoTab(page, "home");
    await expect(tid(page, "recent-item").first()).toContainText("h4-fresh.png", { timeout: 5000 });
  });

  test("Recent comes after the Computers strip and before the composer", async ({ page }) => {
    await homeReady(page);
    await tid(page, "recent-list").scrollIntoViewIfNeeded();
    const order = await page.evaluate(() => {
      const pos = (id: string) => document.querySelector(`[data-testid="${id}"]`)!;
      const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return [before(pos("computers-strip"), pos("recent-list")), before(pos("recent-list"), pos("composer")), before(pos("computers-strip"), pos("netting-health"))];
    });
    expect(order).toEqual([true, true, true]);
  });
});

test.describe("Offline open (cached)", () => {
  for (const state of ["server-down", "no-tailnet"] as const) {
    test(`fake ${state}, reload: cached computers show with "as of"`, async ({ page, request }) => {
      await homeReady(page);
      await expect(tid(page, "recent-item").first()).toBeVisible();
      await expect(tid(page, "home-offline-banner")).toHaveCount(0);
      await setConnection(request, state);
      await page.reload();
      await page.waitForFunction(() => typeof (window as unknown as { __hoard?: unknown }).__hoard !== "undefined");
      const banner = tid(page, "home-offline-banner");
      await expect(banner).toBeVisible({ timeout: 10_000 });
      await expect(banner).toHaveText(/Offline\s·\sas of\s\d{1,2}:\d{2}/);
      await expect(tid(page, "screen-home")).toBeVisible();
      await expect(chip(page, "pc-1")).toBeVisible();
      await expect(chip(page, "pc-2")).toBeVisible();
      // (decided) cached chips are grey: Netting cannot confirm anything, and the board draws them so.
      await expect(chip(page, "pc-1")).toHaveAttribute("data-state", "offline");
      await expect(chip(page, "pc-1")).toHaveAttribute("data-cached", "true");
      await expect(chip(page, "pc-1")).toContainText(/as of/i);
      await expect(tid(page, "recent-item").first()).toBeVisible();
      expect(await stateNodes(page)).toHaveLength(2);
      await expect(tid(page, "screen-pair")).toHaveCount(0);
    });
  }

  test("browser offline (service worker, no network at all): Home still draws the cached computers", async ({ page, context }) => {
    await homeReady(page);
    await context.setOffline(true);
    await page.reload();
    await expect(tid(page, "home-offline-banner")).toBeVisible({ timeout: 10_000 });
    await expect(tid(page, "home-offline-banner")).toContainText(/as of/i);
    await expect(chip(page, "pc-1")).toBeVisible();
    await context.setOffline(false);
  });

  test("when Netting answers again the banner goes and the chips are live", async ({ page, request }) => {
    await homeReady(page);
    await setConnection(request, "server-down");
    await page.reload();
    await expect(tid(page, "home-offline-banner")).toBeVisible({ timeout: 10_000 });
    await setConnection(request, "online");
    await checkConnection(page);
    await expect(tid(page, "home-offline-banner")).toHaveCount(0, { timeout: 5000 });
    await expect(chip(page, "pc-1")).toHaveAttribute("data-state", "online", { timeout: 5000 });
    await expect(chip(page, "pc-1")).not.toHaveAttribute("data-cached", "true");
  });
});

test.describe("ActionCards and composer", () => {
  const routes: [number, string, "frag" | "jolt" | "ports"][] = [
    [0, "Ask Frag about a session", "frag"],
    [1, "Photo to Jolt (until H5: the Jolt tab)", "jolt"],
    [2, "Open a port", "ports"],
  ];
  for (const [i, label, tab] of routes) {
    test(`card ${i + 1} (${label}) opens the ${tab} tab`, async ({ page }) => {
      await homeReady(page);
      await tid(page, "action-card").nth(i).click();
      await expect.poll(async () => (await hoardState(page)).tab).toBe(tab);
      await expect(tid(page, `screen-${tab}`)).toBeVisible();
      await expect(tid(page, `tab-${tab}`)).toHaveAttribute("aria-current", "page");
    });
  }

  // H6 supersedes: until H6 this test expected "sending opens the Frag tab and posts nothing". Since H6 the Home
  // composer sends to the last-used session (default: the session with the latest activity) and then opens Frag.
  // The full H6 flows (Note, Ask, photos, offline) are in h6-frag.spec.ts.
  test("composer (H6 supersedes): send is off while empty; sending posts to the last-used session and opens the Frag tab", async ({ page, request }) => {
    await homeReady(page);
    await expect(tid(page, "composer-send")).toBeDisabled();
    await tid(page, "composer-input").fill("Checkout looks wrong on the phone");
    await expect(tid(page, "composer-send")).toBeEnabled();
    await tid(page, "composer-send").click();
    await expect.poll(async () => (await hoardState(page)).tab).toBe("frag");
    await expect(tid(page, "screen-frag")).toBeVisible();
    // default mode is Ask: one message to sess-1 (seeded session with the latest activity), nothing to Jolt, no note
    await expect
      .poll(async () => (await fakeLog(request)).filter((r) => r.method === "POST" && /\/api\/v1\/frag\/sessions\/sess-1\/messages$/.test(r.url)).length)
      .toBe(1);
    const log = await fakeLog(request);
    expect(log.filter((r) => r.method === "POST" && /\/api\/v1\/jolt\//.test(r.url)), "no Jolt write from the Home composer").toEqual([]);
    expect(log.filter((r) => r.method === "POST" && /\/api\/v1\/frag\/sessions\/[^/]+\/notes$/.test(r.url)), "Ask posts no note").toEqual([]);
  });

  test("composer stays above the tab bar with every section filled, and the tab bar stays in view", async ({ page, request }) => {
    await addRecent(request, [1, 2, 3, 4, 5].map((n) => ({ name: `h4-fill-${n}.md`, modifiedAt: `2030-02-0${n}T10:00:00.000Z` })));
    await homeReady(page);
    await expect(tid(page, "recent-item")).toHaveCount(5);
    const vp = page.viewportSize()!;
    const comp = (await tid(page, "composer").boundingBox())!;
    const bar = (await tid(page, "tab-bar").boundingBox())!;
    expect(comp.y).toBeGreaterThanOrEqual(0);
    expect(comp.y + comp.height).toBeLessThanOrEqual(bar.y + 1);
    expect(bar.y + bar.height).toBeLessThanOrEqual(vp.height + 1);
  });
});

test.describe("Computer detail S1a", () => {
  test.beforeEach(async ({ request }) => {
    await setNode(request, {
      id: "pc-1",
      lastSeen: new Date().toISOString(),
      apps: [
        { app: "shatter", running: true, version: "2.3.4" },
        { app: "jolt", running: false, version: "1.0.9" },
        { app: "frag", running: true, version: "0.7.1" },
      ],
    });
  });

  test("tapping a chip opens it: status, last seen, path, apps with versions, mobile ports", async ({ page }) => {
    await openPaired(page, { reset: false });
    await chip(page, "pc-1").click();
    const screen = tid(page, "screen-computer");
    await expect(screen).toBeVisible();
    await expect(page).toHaveURL(/\/hoard\/computers\/pc-1$/);
    await expect(tid(page, "computer-name")).toContainText("[pc-1]");
    await expect(tid(page, "computer-status")).toHaveAttribute("data-state", "online");
    await expect(tid(page, "computer-status")).toContainText(/online/i);
    await expect(tid(page, "computer-last-seen")).toHaveText(/\S/);
    await expect(tid(page, "computer-path")).toContainText(/direct/i);
    for (const [app, version, running] of [["shatter", "2.3.4", "true"], ["jolt", "1.0.9", "false"], ["frag", "0.7.1", "true"]]) {
      const row = tid(page, `computer-app-${app}`);
      await expect(row, app).toBeVisible();
      await expect(row).toContainText(app, { ignoreCase: true });
      await expect(row).toContainText(version);
      await expect(row).toHaveAttribute("data-running", running);
    }
    await expect(tid(page, "computer-apps").getByTestId(/^computer-app-/)).toHaveCount(3);
    // Mobile ports on this computer: a placeholder until H7 builds S4a.
    await expect(tid(page, "computer-ports")).toBeVisible();
  });

  test("relayed and offline computers say so; a never-seen computer says never", async ({ page, request }) => {
    await setNode(request, { id: "pc-1", online: true, path: "relayed" });
    await setNode(request, { id: "pc-9", name: "[pc-9]", os: "linux", online: false, path: "direct", lastSeen: null, apps: [] });
    await openPaired(page, { reset: false });
    await chip(page, "pc-1").click();
    await expect(tid(page, "computer-status")).toHaveAttribute("data-state", "relayed");
    await expect(tid(page, "computer-path")).toContainText(/relayed/i);
    await tid(page, "computer-back").click();
    await chip(page, "pc-2").click();
    await expect(tid(page, "computer-status")).toHaveAttribute("data-state", "offline");
    await tid(page, "computer-back").click();
    await chip(page, "pc-9").click();
    await expect(tid(page, "computer-last-seen")).toContainText(/never/i);
    await expect(tid(page, "computer-apps").getByTestId(/^computer-app-/)).toHaveCount(0);
  });

  test("back returns to Home on the Home tab", async ({ page }) => {
    await openPaired(page, { reset: false });
    await chip(page, "pc-1").click();
    await expect(tid(page, "screen-computer")).toBeVisible();
    await tid(page, "computer-back").click();
    await expect(tid(page, "screen-home")).toBeVisible();
    expect((await hoardState(page)).tab).toBe("home");
  });

  test("the open detail follows the fake within 5 s (status and app version)", async ({ page, request }) => {
    await openPaired(page, { reset: false });
    await chip(page, "pc-1").click();
    await expect(tid(page, "computer-status")).toHaveAttribute("data-state", "online");
    await setNode(request, { id: "pc-1", online: false, apps: [{ app: "shatter", running: false, version: "2.4.0" }] });
    await expect(tid(page, "computer-status")).toHaveAttribute("data-state", "offline", { timeout: 5000 });
    await expect(tid(page, "computer-app-shatter")).toContainText("2.4.0", { timeout: 5000 });
    await expect(tid(page, "computer-app-jolt")).toHaveCount(0);
  });

  test("a reload on /hoard/computers/pc-1 stays on the detail", async ({ page }) => {
    await openPaired(page, { reset: false });
    await openApp(page, "/hoard/computers/pc-1");
    await expect(tid(page, "screen-computer")).toBeVisible();
    await expect(tid(page, "computer-name")).toContainText("[pc-1]");
    await expect(tid(page, "computer-app-shatter")).toContainText("2.3.4");
  });

  test("offline open: the detail draws from the cache with 'as of'", async ({ page, request }) => {
    await openPaired(page, { reset: false });
    await chip(page, "pc-1").click();
    await expect(tid(page, "computer-app-shatter")).toContainText("2.3.4");
    await setConnection(request, "server-down");
    await page.reload();
    await expect(tid(page, "screen-computer")).toBeVisible({ timeout: 10_000 });
    await expect(tid(page, "computer-app-shatter")).toContainText("2.3.4");
    await expect(tid(page, "screen-computer")).toContainText(/as of/i);
  });

  test("no horizontal scroll with long names at 200% text size", async ({ page, request }) => {
    await setNode(request, { id: "pc-1", name: "[pc-1] workstation with a very long descriptive name for the shop floor", apps: [{ app: "a-long-application-name-for-wrapping", running: true, version: "10.20.30-beta.40+build.50" }] });
    await openPaired(page, { reset: false });
    await page.addStyleTag({ content: "html { font-size: 200% }" });
    await chip(page, "pc-1").click();
    await expect(tid(page, "screen-computer")).toBeVisible();
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(o).toBeLessThanOrEqual(0);
  });
});

test.describe("Home layout", () => {
  test("every section fits the viewport width and the tab bar is in view (390x844 and 360x800)", async ({ page, request }) => {
    await addRecent(request, [1, 2, 3, 4, 5].map((n) => ({ name: `h4-a-quite-long-file-name-for-wrapping-${n}.md`, modifiedAt: `2030-03-0${n}T10:00:00.000Z` })));
    await homeReady(page);
    const vp = page.viewportSize()!;
    for (const id of ["computers-strip", "netting-health", "recent-list", "composer", "tab-bar"]) {
      const box = (await tid(page, id).boundingBox())!;
      expect(box.x, `${id} left`).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width, `${id} right edge`).toBeLessThanOrEqual(vp.width + 1);
    }
    const bar = (await tid(page, "tab-bar").boundingBox())!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(vp.height + 1);
    await page.addStyleTag({ content: "html { font-size: 200% }" });
    const o = await page.evaluate(() => ({ d: document.documentElement.scrollWidth - document.documentElement.clientWidth, b: document.body.scrollWidth - document.body.clientWidth }));
    expect(o.d).toBeLessThanOrEqual(0);
    expect(o.b).toBeLessThanOrEqual(0);
  });
});
