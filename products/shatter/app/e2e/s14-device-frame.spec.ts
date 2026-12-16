import { expect, test, type BrowserContext, type Frame, type Page } from "@playwright/test";

// S14 acceptance (Lydia, written before the app): the device frame of a web view in the browser build (`pnpm e2e`),
// desktop 1440 × 900 and one phone run 390 × 844. The `?fake` iframe stands in for the <webview>; the real <webview> is in
// e2e-electron/s14-device-frame.spec.ts. Selectors and hook: ../../tickets/S14-CONTRACT.md (read it first).
//
// Summary: session bar group "Device frame" with buttons Phone / Tablet / Fit (aria-pressed), web view only; web-ground
// (the area) > web-frame (data-frame, data-frag-capture) > web-view; Phone 412 × 915, Tablet 834 × 1194 as layout size
// (the page's innerWidth/innerHeight), scaled down by a CSS transform when the area is smaller; hook viewer.frame;
// localStorage["shatter.frames"] = { "<origin>/<first path segment>": frame }.

type St = { activeSession: string | null; sessions: { id: string; name: string }[]; viewer: { mode: string; frame?: string } };
type W = { __shatter?: { state?: () => St } };

const ORIGIN = "http://localhost:4318";
const HOARD = `${ORIGIN}/hoard/`;
const COLLIDE = `${ORIGIN}/collide/`;
// The fake page reports its own viewport.
const PAGE_HTML = `<!doctype html><title>s14 page</title><body style="margin:0"><p id="size"></p><script>const f=()=>{document.getElementById("size").textContent="w="+innerWidth+" h="+innerHeight};f();addEventListener("resize",f)</script></body>`;

async function routes(context: BrowserContext) {
  await context.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: "text/html", body: PAGE_HTML }));
}
async function open(page: Page) {
  await page.goto("/?fake");
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const shortcutsRegion = (page: Page) => page.getByRole("region", { name: "Shortcuts", exact: true });
const shortcutRow = (page: Page, label: string) =>
  shortcutsRegion(page).getByRole("list", { name: "Shortcuts", exact: true }).getByRole("listitem").filter({ has: page.getByRole("button", { name: label, exact: true }) });
const bar = (page: Page) => page.getByRole("region", { name: "Viewing area", exact: true }).getByRole("toolbar", { name: "Session bar", exact: true });
const frameGroup = (page: Page) => bar(page).getByRole("group", { name: "Device frame", exact: true });
const choice = (page: Page, name: "Phone" | "Tablet" | "Fit") => frameGroup(page).getByRole("button", { name, exact: true });
const webView = (page: Page) => page.getByTestId("web-view");
const ground = (page: Page) => page.getByTestId("web-ground");
const wframe = (page: Page) => page.getByTestId("web-frame");

async function showLeft(page: Page) {
  if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
}
async function newSession(page: Page) {
  const before = (await state(page)).sessions.map((s) => s.id);
  await showLeft(page);
  await sessionsAside(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before.length + 1);
  return (await state(page)).sessions.find((s) => !before.includes(s.id))!;
}
async function addShortcut(page: Page, label: string, type: string, target: string) {
  await shortcutsRegion(page).getByRole("button", { name: "Add shortcut", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
  await dlg.getByRole("textbox", { name: "Label", exact: true }).fill(label);
  await dlg.getByRole("combobox", { name: "Type", exact: true }).selectOption(type);
  await dlg.getByRole("textbox", { name: "Target", exact: true }).fill(target);
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
}
async function openShortcut(page: Page, label: string) {
  await shortcutRow(page, label).getByRole("button", { name: label, exact: true }).click();
  await expect(webView(page)).toBeVisible();
}
/** The page inside the web view (the stand-in iframe's document). */
async function pageFrame(page: Page): Promise<Frame> {
  const src = await webView(page).getAttribute("src");
  await expect.poll(() => page.frames().some((f) => f.url() === src)).toBe(true);
  return page.frames().find((f) => f.url() === src)!;
}
const viewport = async (page: Page) => {
  const f = await pageFrame(page);
  return f.evaluate(() => ({ w: innerWidth, h: innerHeight }));
};
const box = async (loc: ReturnType<Page["locator"]>) => (await loc.boundingBox())!;
const stored = (page: Page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem("shatter.frames") ?? "{}") as Record<string, string>; } catch { return {}; } });
const frameOf = async (page: Page) => (await state(page)).viewer.frame;
const near = (a: number, b: number, tol = 2) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tol);

async function setup(page: Page, context: BrowserContext) {
  await routes(context);
  await open(page);
  const s = await newSession(page);
  await addShortcut(page, "Hoard", "web", HOARD);
  await addShortcut(page, "Collide", "web", COLLIDE);
  return s;
}

for (const [label, size] of [["desktop 1440 × 900", { width: 1440, height: 900 }], ["phone 390 × 844", { width: 390, height: 844 }]] as const) {
  test.describe(label, () => {
    test.use({ viewport: size });
    const phoneRun = size.width < 600;
    const pick = async (page: Page, name: "Phone" | "Tablet" | "Fit") => {
      await choice(page, name).scrollIntoViewIfNeeded();
      await choice(page, name).click();
    };

    test("the control is a group 'Device frame' of Phone / Tablet / Fit in the session bar, Fit pressed by default", async ({ page, context }) => {
      await setup(page, context);
      expect((await state(page)).viewer.frame).toBe("fit");
      await openShortcut(page, "Hoard");
      await expect(frameGroup(page)).toHaveCount(1);
      await expect(frameGroup(page).getByRole("button")).toHaveText(["Phone", "Tablet", "Fit"]);
      await expect(choice(page, "Fit")).toHaveAttribute("aria-pressed", "true");
      await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "false");
      await expect(choice(page, "Tablet")).toHaveAttribute("aria-pressed", "false");
      await expect(wframe(page)).toHaveAttribute("data-frame", "fit");
      expect(await frameOf(page)).toBe("fit");
      // reachable on this viewport
      await choice(page, "Phone").scrollIntoViewIfNeeded();
      await expect(choice(page, "Phone")).toBeVisible();
    });

    test("Fit fills the view: the iframe is the area; the page's width is the area's; T7's View only overlay still covers it", async ({ page, context }) => {
      await setup(page, context);
      await openShortcut(page, "Hoard");
      const g = await box(ground(page));
      const v = await box(webView(page));
      near(v.x, g.x);
      near(v.y, g.y);
      near(v.width, g.width);
      near(v.height, g.height);
      const vp = await viewport(page);
      near(vp.w, g.width);
      near(vp.h, g.height);
      const o = await box(page.getByTestId("view-only-overlay"));
      near(o.width, v.width);
      near(o.height, v.height);
      expect((await stored(page))[`${ORIGIN}/hoard`] ?? "fit").toBe("fit");
    });

    test("Phone: the page reports innerWidth 412 and innerHeight 915, centred, scaled as a whole when the area is smaller, never up", async ({ page, context }) => {
      await setup(page, context);
      await openShortcut(page, "Hoard");
      await pick(page, "Phone");
      await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "true");
      await expect(choice(page, "Fit")).toHaveAttribute("aria-pressed", "false");
      await expect(wframe(page)).toHaveAttribute("data-frame", "phone");
      expect(await frameOf(page)).toBe("phone");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });
      const pf = await pageFrame(page);
      await expect(pf.locator("#size")).toHaveText("w=412 h=915");
      // layout size is the device size; the screen size is that times the scale, inside the area
      expect(await webView(page).evaluate((el) => ({ w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }))).toEqual({ w: 412, h: 915 });
      const g = await box(ground(page));
      const v = await box(webView(page));
      expect(v.width).toBeLessThanOrEqual(g.width + 1);
      expect(v.height).toBeLessThanOrEqual(g.height + 1);
      expect(v.width).toBeLessThanOrEqual(412 + 1);
      near(v.width / v.height, 412 / 915, 0.01);
      near(v.x + v.width / 2, g.x + g.width / 2);
      near(v.y + v.height / 2, g.y + g.height / 2);
      // scaled down when the area is smaller than the device (900-high desktop and every phone), whole, never up
      if (g.height < 915 || g.width < 412) near(Math.min(g.width / 412, g.height / 915), v.width / 412, 0.01);
      if (phoneRun) expect(v.x).toBeGreaterThanOrEqual(-1);
      if (phoneRun) expect(v.x + v.width).toBeLessThanOrEqual(size.width + 1);
      expect(await stored(page)).toMatchObject({ [`${ORIGIN}/hoard`]: "phone" });
    });

    test("Tablet: 834 × 1194; then Fit fills the view again", async ({ page, context }) => {
      await setup(page, context);
      await openShortcut(page, "Hoard");
      await pick(page, "Tablet");
      await expect(wframe(page)).toHaveAttribute("data-frame", "tablet");
      await expect.poll(() => viewport(page)).toEqual({ w: 834, h: 1194 });
      expect(await frameOf(page)).toBe("tablet");
      expect(await stored(page)).toMatchObject({ [`${ORIGIN}/hoard`]: "tablet" });
      const g = await box(ground(page));
      const v = await box(webView(page));
      expect(v.width).toBeLessThanOrEqual(g.width + 1);
      expect(v.height).toBeLessThanOrEqual(g.height + 1);
      near(v.width / v.height, 834 / 1194, 0.01);

      await pick(page, "Fit");
      await expect(choice(page, "Fit")).toHaveAttribute("aria-pressed", "true");
      await expect(wframe(page)).toHaveAttribute("data-frame", "fit");
      expect(await frameOf(page)).toBe("fit");
      const g2 = await box(ground(page));
      const v2 = await box(webView(page));
      near(v2.width, g2.width);
      near(v2.height, g2.height);
      await expect.poll(async () => (await viewport(page)).w).toBeGreaterThan(0);
      near((await viewport(page)).w, g2.width);
      const st = await stored(page);
      expect(st[`${ORIGIN}/hoard`] ?? "fit").toBe("fit");
    });

    test("the buttons work from the keyboard", async ({ page, context }) => {
      await setup(page, context);
      await openShortcut(page, "Hoard");
      await choice(page, "Tablet").focus();
      await page.keyboard.press("Enter");
      await expect(choice(page, "Tablet")).toHaveAttribute("aria-pressed", "true");
      await choice(page, "Phone").focus();
      await page.keyboard.press("Space");
      await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });
    });

    test("the frame is remembered after another tab and back, after Close view and reopening, and after a reload", async ({ page, context }) => {
      const a = await setup(page, context);
      await openShortcut(page, "Hoard");
      await pick(page, "Phone");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });

      // another tab and back
      await newSession(page);
      await expect(webView(page)).toHaveCount(0);
      await showLeft(page);
      await sessionsAside(page).getByRole("button", { name: a.name, exact: true }).click();
      expect((await state(page)).activeSession).toBe(a.id);
      if (await webView(page).count()) {
        await expect(wframe(page)).toHaveAttribute("data-frame", "phone");
        await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });
      } else {
        await openShortcut(page, "Hoard");
      }
      await expect(wframe(page)).toHaveAttribute("data-frame", "phone");
      await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });

      // close and reopen the same app
      await bar(page).getByRole("button", { name: "Close view", exact: true }).click();
      await expect(webView(page)).toHaveCount(0);
      expect(await frameOf(page)).toBe("fit"); // no view: Fit
      await openShortcut(page, "Hoard");
      await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });
      expect(await frameOf(page)).toBe("phone");

      // reload: the sessions and the frames are in localStorage
      await page.reload();
      await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
      expect(await stored(page)).toMatchObject({ [`${ORIGIN}/hoard`]: "phone" });
      await showLeft(page);
      await sessionsAside(page).getByRole("button", { name: a.name, exact: true }).click();
      await openShortcut(page, "Hoard");
      await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });
    });

    test("a different app keeps its own frame (same origin, other first path segment)", async ({ page, context }) => {
      await setup(page, context);
      await openShortcut(page, "Hoard");
      await pick(page, "Phone");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });

      await openShortcut(page, "Collide");
      await expect(webView(page)).toHaveAttribute("src", COLLIDE);
      await expect(choice(page, "Fit")).toHaveAttribute("aria-pressed", "true");
      await expect(wframe(page)).toHaveAttribute("data-frame", "fit");
      await pick(page, "Tablet");
      await expect.poll(() => viewport(page)).toEqual({ w: 834, h: 1194 });

      await openShortcut(page, "Hoard");
      await expect(webView(page)).toHaveAttribute("src", HOARD);
      await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });
      await openShortcut(page, "Collide");
      await expect(choice(page, "Tablet")).toHaveAttribute("aria-pressed", "true");
      expect(await stored(page)).toEqual({ [`${ORIGIN}/hoard`]: "phone", [`${ORIGIN}/collide`]: "tablet" });
    });

    test("a bad shatter.frames value is tolerated: Fit, and a choice still works", async ({ page, context }) => {
      await routes(context);
      await page.addInitScript(() => { try { if (!sessionStorage.getItem("s14-seeded")) { localStorage.setItem("shatter.frames", "{not json"); sessionStorage.setItem("s14-seeded", "1"); } } catch { /* none */ } });
      await open(page);
      await newSession(page);
      await addShortcut(page, "Hoard", "web", HOARD);
      await openShortcut(page, "Hoard");
      await expect(choice(page, "Fit")).toHaveAttribute("aria-pressed", "true");
      await pick(page, "Phone");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });
      expect(await stored(page)).toMatchObject({ [`${ORIGIN}/hoard`]: "phone" });
    });

    test("Frag's rect is the frame's on-screen rect, not the ground (exactly one capture element); View only still blocks clicks inside the frame; Control frames the framed box", async ({ page, context }) => {
      await setup(page, context);
      await openShortcut(page, "Hoard");
      await pick(page, "Phone");
      await expect.poll(() => viewport(page)).toEqual({ w: 412, h: 915 });
      await expect(page.locator("[data-frag-capture]")).toHaveCount(1);
      const rect = await page.locator("[data-frag-capture]").evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      const v = await box(webView(page));
      const g = await box(ground(page));
      near(rect.x, v.x, 3);
      near(rect.y, v.y, 3);
      near(rect.width, v.width, 3);
      near(rect.height, v.height, 3);
      expect(rect.width).toBeLessThan(g.width - 20); // not the whole ground: the frame is a phone
      // the overlay takes the click in the middle of the framed page
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute("data-testid") ?? "", [v.x + v.width / 2, v.y + v.height / 2]);
      expect(hit).toBe("view-only-overlay");

      await bar(page).getByRole("button", { name: "Control", exact: true }).scrollIntoViewIfNeeded();
      await bar(page).getByRole("button", { name: "Control", exact: true }).click();
      const cf = await box(page.getByTestId("control-frame"));
      near(cf.width, v.width, 8);
      near(cf.height, v.height, 8);
      expect(cf.width).toBeLessThan(g.width - 20);
      await expect(page.locator("[data-frag-capture]")).toHaveCount(1);
    });

    test("a VNC view has no device frame control", async ({ page, context }) => {
      await setup(page, context);
      await addShortcut(page, "Line PC", "vnc", "pc-2:5900");
      await shortcutRow(page, "Line PC").getByRole("button", { name: "Line PC", exact: true }).click();
      await expect(page.getByTestId("vnc-view")).toBeVisible();
      await expect(page.getByRole("group", { name: "Device frame", exact: true })).toHaveCount(0);
      await expect(page.getByTestId("web-frame")).toHaveCount(0);
      expect(await frameOf(page)).toBe("fit");
    });
  });
}
