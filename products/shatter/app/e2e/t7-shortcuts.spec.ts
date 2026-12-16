import { expect, test, type BrowserContext, type Frame, type Page } from "@playwright/test";

// T7 acceptance (Lydia, written before the app): source shortcuts, Resume and web sources in the viewing area, in the
// browser build (`pnpm e2e`), desktop 1440 × 900 and phone 390 × 844. The real Electron <webview> is checked in
// e2e-electron/t7-webview.spec.ts; here the web view is stood in for by the dev-only fakes (below). Grant's inputs
// are Settings fields (decision 2026-12-11): T7 adds none, so there is no new Settings field in these tests.
//
// What the app must provide (all (A) where it is a name or place the ticket leaves open):
//
// 1. SHORTCUTS in a session tab: a region (role region) named exactly "Shortcuts" with
//      - button "Add shortcut" → dialog (role dialog) named "Add shortcut" with textbox "Label", combobox "Type"
//        (options "Web", "VNC", "Claude Code", "Folder", "App"; value = web | vnc | claude-code | folder | app),
//        textbox "Target", buttons "Save" and "Cancel". A target the path checks refuse (src/native/shortcuts/paths.ts)
//        keeps the dialog open, shows a role="alert" with the reason, and saves nothing.
//      - a list (role list) named "Shortcuts", one listitem per shortcut in saved order: a button named exactly the
//        label (opens it), the type as visible text (Web, VNC, Claude Code, Folder, App), buttons "Edit <label>" (the
//        same dialog, titled "Edit shortcut", fields filled in, Save keeps the shortcut's place and id) and
//        "Delete <label>" (removes it at once, no confirmation (A)).
//      - the shortcut health check (improvement 14): while the VPN is connected (T3) and a web or vnc shortcut's host is
//        a node, its row shows the visible word "offline" (node offline) or "online" (node online) and
//        data-health="offline" | "online" | "unknown"; no node match or VPN off → data-health="unknown" and neither word.
//    Shortcuts are saved with the session (browser build: inside localStorage "shatter.sessions" (A), so a reload keeps
//    them; desktop: <session folder>/shortcuts.json).
//
// 2. WEB VIEW in the viewing area. Opening a web shortcut (click on its label) shows a region (role region) named
//    "Viewing area" holding a session bar (role toolbar, name "Session bar") and an element data-testid="web-view" whose
//    `src` attribute is the shortcut's target: an Electron <webview> in the app, and in the browser build ONLY with ?fake
//    an <iframe> standing in for it (A: <webview> does not exist in Chromium; dev builds only, never production).
//    Opening a shortcut also switches to its session's tab (and with it the Clipboard sidebar, D2).
//      - View only is the default every time a web view opens: the session bar has buttons "View only" and "Control" with
//        aria-pressed (View only pressed); an overlay element data-testid="view-only-overlay" covers the whole web view
//        and takes every pointer event, so a click never reaches the page. No red frame.
//      - Control (button "Control"): the overlay is gone, an element data-testid="control-frame" shows around the web
//        view with a red border or outline (computed colour clearly red: red ≥ 150, green and blue ≤ 110 (A: the design
//        system's danger token)), clicks reach the page. "View only" switches back (frame gone, overlay back).
//        Control is never remembered: leaving the session tab and coming back is View only again; a new shortcut open too.
//      - Session bar button "Close view" removes the web view (hook viewer.mode "none").
//
// 3. STALE BANNER (improvement 8): when the mesh VPN state is "dropped" (T3 fake, ?fakeVpn=1, after the view was open
//    while "connected") or the page stops answering (fake webStalled(true)), the web view container gets
//    data-stale="true" (greyed out) and an element data-testid="stale-banner" shows the visible text "Last frame at HH:MM"
//    (the local time the view last answered/was last live, 24 h or 12 h, e.g. "Last frame at 14:05"). It goes away
//    within 5 s when the VPN is connected again (or webStalled(false)). A stale view stays View only.
//
// 4. RESUME (improvement 7) on each Sessions list row that has at least one shortcut: a button named exactly
//    "Resume <session name>" (one click). It opens the session's primary shortcut (the first in the list, A), switches to
//    that session's tab and Clipboard sidebar, and pastes nothing (the system clipboard is unchanged). A session without
//    shortcuts has no Resume button. From a cold start (fresh page load, no tab open) one click is enough.
//
// 5. COPY AS MARKDOWN (improvement 13): menu item "Copy as Markdown" in the session's `Options for <name>` menu puts the
//    text of src/native/shortcuts/markdown.ts on the system clipboard.
//
// 6. HOOK (reference/HOOK.md, T7): __shatter.state() adds
//      shortcuts: { id, label, type, target, opensIn }[]       the active session's shortcuts in saved order; [] without one
//      viewer: { mode: "none" | "view-only" | "control", shortcut: string | null, stale: boolean, staleSince: string | null }
//        the active session's web view: mode "none" when none is open (shortcut null), the shortcut's id, stale and the
//        ISO time of "Last frame at" (null when not stale).
//
// 7. FAKES (dev builds, only with ?fake, added to window.__shatterFake): webStalled(stalled: boolean) (the web view's page
//    stops/starts answering), externalOpens: { type, target }[] (a getter: what folder, claude-code and app shortcuts
//    asked to open outside the app; the browser build cannot open anything, so it records), and the T4/T5 doors. Combine
//    with ?fakeVpn=1 for the VPN fake.

type Sc = { id: string; label: string; type: string; target: string; opensIn: string };
type Viewer = { mode: string; shortcut: string | null; stale: boolean; staleSince: string | null };
type St = { activeSession: string | null; sessions: { id: string; name: string }[]; shortcuts: Sc[]; viewer: Viewer; clipboard: { name: string }[] };
type W = {
  __shatter?: { state?: () => St };
  __shatterFake?: {
    clipAdded?: (c: unknown) => void;
    webStalled?: (b: boolean) => void;
    externalOpens?: { type: string; target: string }[];
    vpn?: { drop(): void; set(p: { backend?: string }): void };
  };
};

const PAGE_HTML = `<!doctype html><title>t7 test page</title><body style="margin:0"><button id="b" style="position:fixed;left:20px;top:20px;width:200px;height:80px" onclick="window.clicks=(window.clicks||0)+1">Press</button></body>`;
const HOST = "http://t7-page.test";
const URL1 = `${HOST}/panel.html`;

async function routes(context: BrowserContext) {
  for (const host of ["t7-page.test", "pc-2", "pc-3"]) await context.route(`http://${host}/**`, (r) => r.fulfill({ contentType: "text/html", body: PAGE_HTML }));
}
async function open(page: Page, query = "?fake") {
  await page.goto(`/${query}`);
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
  if (query.includes("fake")) await page.waitForFunction(() => typeof (window as unknown as W).__shatterFake?.clipAdded === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const shortcutsRegion = (page: Page) => page.getByRole("region", { name: "Shortcuts", exact: true });
const shortcutList = (page: Page) => shortcutsRegion(page).getByRole("list", { name: "Shortcuts", exact: true });
const shortcutRow = (page: Page, label: string) => shortcutList(page).getByRole("listitem").filter({ has: page.getByRole("button", { name: label, exact: true }) });
const viewingArea = (page: Page) => page.getByRole("region", { name: "Viewing area", exact: true });
const bar = (page: Page) => viewingArea(page).getByRole("toolbar", { name: "Session bar", exact: true });
const webView = (page: Page) => page.getByTestId("web-view");
const overlay = (page: Page) => page.getByTestId("view-only-overlay");
const frameBox = (page: Page) => page.getByTestId("control-frame");
const resumeButton = (page: Page, name: string) => sessionsAside(page).getByRole("button", { name: `Resume ${name}`, exact: true });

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
const fake = (page: Page, fn: "webStalled", ...a: unknown[]) => page.evaluate(([f, args]) => ((window as unknown as { __shatterFake: Record<string, (...x: unknown[]) => void> }).__shatterFake[f as string])(...(args as unknown[])), [fn, a] as const);
const readClipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

function pageFrame(page: Page): Frame {
  const f = page.frames().find((x) => x.url().startsWith("http://t7-page.test/") || x.url().startsWith("http://pc-2/"));
  if (!f) throw new Error("the web view's page frame is not loaded");
  return f;
}
const clicks = (page: Page) => pageFrame(page).evaluate(() => (window as unknown as { clicks?: number }).clicks ?? 0);
// For expect.poll: a throw ends a poll at once, so give null until the page frame has loaded.
const clicksWhenLoaded = async (page: Page): Promise<number | null> => {
  try {
    return await clicks(page);
  } catch {
    return null;
  }
};
async function clickPressButton(page: Page) {
  const box = await pageFrame(page).locator("#b").boundingBox();
  if (!box) throw new Error("Press button not found");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}
function isRed(css: string) {
  const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return !!m && +m[1] >= 150 && +m[2] <= 110 && +m[3] <= 110;
}

test.describe("T7 shortcuts and web view (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  test.beforeEach(async ({ context }) => routes(context));

  test("the T7 hook fields start empty", async ({ page }) => {
    await open(page);
    const st = await state(page);
    expect(st.shortcuts).toEqual([]);
    expect(st.viewer).toEqual({ mode: "none", shortcut: null, stale: false, staleSince: null, frame: "fit" });
    await newSession(page);
    await expect(shortcutsRegion(page)).toBeVisible();
    await expect(shortcutList(page).getByRole("listitem")).toHaveCount(0);
    await expect(page.getByTestId("web-view")).toHaveCount(0);
  });

  test("add, edit and delete a shortcut; saved with the session and in the hook; a reload keeps it", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addShortcut(page, "Line HMI", "web", URL1);
    await addShortcut(page, "Repo", "folder", "/home/grant/proj");
    await expect(shortcutList(page).getByRole("listitem")).toHaveCount(2);
    await expect(shortcutRow(page, "Line HMI")).toContainText("Web");
    await expect(shortcutRow(page, "Repo")).toContainText("Folder");
    let sc = (await state(page)).shortcuts;
    expect(sc.map((x) => ({ label: x.label, type: x.type, target: x.target, opensIn: x.opensIn }))).toEqual([
      { label: "Line HMI", type: "web", target: URL1, opensIn: "viewing-area" },
      { label: "Repo", type: "folder", target: "/home/grant/proj", opensIn: "external" },
    ]);
    const hmiId = sc[0].id;
    expect(new Set(sc.map((x) => x.id)).size).toBe(2);

    // Edit keeps the place and the id.
    await shortcutRow(page, "Line HMI").getByRole("button", { name: "Edit Line HMI", exact: true }).click();
    const dlg = page.getByRole("dialog", { name: "Edit shortcut", exact: true });
    await expect(dlg.getByRole("textbox", { name: "Label", exact: true })).toHaveValue("Line HMI");
    await expect(dlg.getByRole("textbox", { name: "Target", exact: true })).toHaveValue(URL1);
    await dlg.getByRole("textbox", { name: "Label", exact: true }).fill("Packaging HMI");
    await dlg.getByRole("button", { name: "Save", exact: true }).click();
    await expect(shortcutRow(page, "Packaging HMI")).toHaveCount(1);
    sc = (await state(page)).shortcuts;
    expect(sc.map((x) => x.label)).toEqual(["Packaging HMI", "Repo"]);
    expect(sc[0].id).toBe(hmiId);

    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
    await showLeft(page);
    await sessionsAside(page).getByRole("button", { name: s.name, exact: true }).click();
    await expect(shortcutList(page).getByRole("listitem")).toHaveCount(2);
    expect((await state(page)).shortcuts.map((x) => x.label)).toEqual(["Packaging HMI", "Repo"]);

    await shortcutRow(page, "Repo").getByRole("button", { name: "Delete Repo", exact: true }).click();
    await expect(shortcutList(page).getByRole("listitem")).toHaveCount(1);
    expect((await state(page)).shortcuts.map((x) => x.label)).toEqual(["Packaging HMI"]);
  });

  test("path checks: a refused target shows the reason and saves nothing", async ({ page }) => {
    await open(page);
    await newSession(page);
    const tries: [string, string, RegExp][] = [
      ["web", "file:///etc/passwd", /http/i],
      ["folder", "relative/dir", /absolute/i],
      ["folder", "/home/grant/../root", /\.\./],
    ];
    for (const [type, target, reason] of tries) {
      await addShortcut(page, "Bad", type, target);
      const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
      await expect(dlg).toBeVisible();
      await expect(dlg.getByRole("alert")).toContainText(reason);
      await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dlg).toHaveCount(0);
    }
    expect((await state(page)).shortcuts).toEqual([]);
  });

  test("a web shortcut opens in the viewing area in View only: the click does not reach the page", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addShortcut(page, "Test page", "web", URL1);
    await shortcutRow(page, "Test page").getByRole("button", { name: "Test page", exact: true }).click();

    await expect(viewingArea(page)).toBeVisible();
    await expect(webView(page)).toHaveAttribute("src", URL1);
    await expect(bar(page).getByRole("button", { name: "View only", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(bar(page).getByRole("button", { name: "Control", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(overlay(page)).toBeVisible();
    await expect(frameBox(page)).toHaveCount(0);
    const sc = (await state(page)).shortcuts[0];
    expect((await state(page)).viewer).toEqual({ mode: "view-only", shortcut: sc.id, stale: false, staleSince: null, frame: "fit" });
    expect((await state(page)).activeSession).toBe(s.id);

    await expect.poll(() => clicksWhenLoaded(page)).toBe(0); // also waits for the page frame to load
    await clickPressButton(page);
    await page.waitForTimeout(300);
    expect(await clicks(page)).toBe(0);
    // The overlay covers the whole web view.
    const [w, o] = [await webView(page).boundingBox(), await overlay(page).boundingBox()];
    expect(o!.x).toBeLessThanOrEqual(w!.x);
    expect(o!.y).toBeLessThanOrEqual(w!.y);
    expect(o!.x + o!.width).toBeGreaterThanOrEqual(w!.x + w!.width - 1);
    expect(o!.y + o!.height).toBeGreaterThanOrEqual(w!.y + w!.height - 1);
  });

  test("Control shows the red frame and clicks reach the page; View only blocks them again", async ({ page }) => {
    await open(page);
    await newSession(page);
    await addShortcut(page, "Test page", "web", URL1);
    await shortcutRow(page, "Test page").getByRole("button", { name: "Test page", exact: true }).click();
    await expect.poll(() => clicksWhenLoaded(page)).toBe(0);

    await bar(page).getByRole("button", { name: "Control", exact: true }).click();
    await expect(bar(page).getByRole("button", { name: "Control", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(overlay(page)).toHaveCount(0);
    await expect(frameBox(page)).toBeVisible();
    const colours = await frameBox(page).evaluate((el) => {
      const cs = getComputedStyle(el);
      return [cs.borderTopColor, cs.outlineColor, cs.boxShadow];
    });
    expect(colours.some(isRed), JSON.stringify(colours)).toBe(true);
    expect((await state(page)).viewer.mode).toBe("control");
    await clickPressButton(page);
    await expect.poll(() => clicksWhenLoaded(page)).toBe(1);

    await bar(page).getByRole("button", { name: "View only", exact: true }).click();
    await expect(frameBox(page)).toHaveCount(0);
    await expect(overlay(page)).toBeVisible();
    expect((await state(page)).viewer.mode).toBe("view-only");
    await clickPressButton(page);
    await page.waitForTimeout(300);
    expect(await clicks(page)).toBe(1);
  });

  test("Control is not remembered: another tab and back, or re-opening, is View only again; Close view removes the view", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    await addShortcut(page, "Test page", "web", URL1);
    await shortcutRow(page, "Test page").getByRole("button", { name: "Test page", exact: true }).click();
    await bar(page).getByRole("button", { name: "Control", exact: true }).click();
    await expect(frameBox(page)).toBeVisible();

    const b = await newSession(page);
    expect((await state(page)).viewer).toEqual({ mode: "none", shortcut: null, stale: false, staleSince: null, frame: "fit" });
    await expect(webView(page)).toHaveCount(0);
    await showLeft(page);
    await sessionsAside(page).getByRole("button", { name: a.name, exact: true }).click();
    expect((await state(page)).activeSession).toBe(a.id);
    expect((await state(page)).viewer.mode).not.toBe("control");
    await expect(frameBox(page)).toHaveCount(0);
    if (await webView(page).count()) await expect(overlay(page)).toBeVisible();
    expect(b.id).not.toBe(a.id);

    await shortcutRow(page, "Test page").getByRole("button", { name: "Test page", exact: true }).click();
    await expect(bar(page).getByRole("button", { name: "View only", exact: true })).toHaveAttribute("aria-pressed", "true");
    await bar(page).getByRole("button", { name: "Close view", exact: true }).click();
    await expect(webView(page)).toHaveCount(0);
    expect((await state(page)).viewer).toEqual({ mode: "none", shortcut: null, stale: false, staleSince: null, frame: "fit" });
  });

  test("folder, claude-code and app shortcuts open outside the app (recorded by the fake); web does not", async ({ page }) => {
    await open(page);
    await newSession(page);
    await addShortcut(page, "Docs", "folder", "/home/grant/docs");
    await addShortcut(page, "Code", "claude-code", "/home/grant/proj");
    await addShortcut(page, "Web", "web", URL1);
    await shortcutRow(page, "Docs").getByRole("button", { name: "Docs", exact: true }).click();
    await shortcutRow(page, "Code").getByRole("button", { name: "Code", exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as W).__shatterFake!.externalOpens)).toEqual([
      { type: "folder", target: "/home/grant/docs" },
      { type: "claude-code", target: "/home/grant/proj" },
    ]);
    await shortcutRow(page, "Web").getByRole("button", { name: "Web", exact: true }).click();
    await expect(webView(page)).toHaveAttribute("src", URL1);
    expect(await page.evaluate(() => (window as unknown as W).__shatterFake!.externalOpens!.length)).toBe(2);
  });

  test("Resume = 1 click from the Sessions list at a cold start: the primary shortcut, that session's tab and clipboard, nothing pasted", async ({ page, context }) => {
    await open(page);
    const a = await newSession(page);
    await addShortcut(page, "Test page", "web", URL1);
    await addShortcut(page, "Second", "web", `${HOST}/second.html`);
    const b = await newSession(page); // B is in front and has no shortcuts
    await expect(resumeButton(page, b.name)).toHaveCount(0);
    await expect(resumeButton(page, a.name)).toBeVisible();

    const cold = await context.newPage();
    await open(cold);
    await cold.evaluate(() => navigator.clipboard.writeText("marker-before"));
    await cold.evaluate((c) => (window as unknown as W).__shatterFake!.clipAdded!(c), {
      id: "clip-t7-1",
      sessionId: a.id,
      type: "snip",
      origin: "collide",
      name: "snip for A",
      sourcePC: "pc-2",
      createdAt: new Date(Date.UTC(2026, 11, 11, 9, 30)).toISOString(),
      scope: "communal",
      pullOnly: false,
      flagged: false,
      files: [{ name: "export.png", size: 1500 }],
    });
    expect((await state(cold)).activeSession).toBeNull();
    expect((await state(cold)).clipboard).toEqual([]);

    await showLeft(cold);
    await resumeButton(cold, a.name).click(); // the one click
    await expect.poll(async () => (await state(cold)).activeSession).toBe(a.id);
    const st = await state(cold);
    expect(st.viewer).toMatchObject({ mode: "view-only", shortcut: st.shortcuts[0].id });
    expect(st.shortcuts[0].label).toBe("Test page");
    await expect(webView(cold)).toHaveAttribute("src", URL1);
    await expect(overlay(cold)).toBeVisible();
    await expect(cold.getByRole("complementary", { name: "Clipboard" }).getByRole("list", { name: "Clipboard" })).toContainText("snip for A");
    expect((await state(cold)).clipboard.map((c) => c.name)).toEqual(["snip for A"]);
    expect(await readClipboard(cold)).toBe("marker-before");
    await cold.close();
  });

  test("Resume on another session's row switches the tab, the web view and the clipboard together", async ({ page }) => {
    await open(page);
    const a = await newSession(page);
    await addShortcut(page, "A page", "web", URL1);
    const b = await newSession(page);
    await addShortcut(page, "B page", "web", `${HOST}/b.html`);
    await showLeft(page);
    await resumeButton(page, a.name).click();
    await expect.poll(async () => (await state(page)).activeSession).toBe(a.id);
    await expect(webView(page)).toHaveAttribute("src", URL1);
    await resumeButton(page, b.name).click();
    await expect.poll(async () => (await state(page)).activeSession).toBe(b.id);
    await expect(webView(page)).toHaveAttribute("src", `${HOST}/b.html`);
  });

  test("Copy as Markdown puts the session on the clipboard", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addShortcut(page, "Line HMI", "web", URL1);
    await showLeft(page);
    await sessionsAside(page).getByRole("button", { name: `Options for ${s.name}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "Copy as Markdown", exact: true }).click();
    const md = await readClipboard(page);
    expect(md.split("\n")[0]).toBe(`# ${s.name}`);
    expect(md).toContain("- State: wip");
    expect(md).toContain(`## Shortcuts\n- Line HMI (web): ${URL1}\n`);
    expect(md.endsWith("\n")).toBe(true);
  });
});

test.describe("T7 stale banner and health check (fake VPN, desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(async ({ context }) => routes(context));

  async function connect(page: Page) {
    await showLeft(page);
    await page.getByTestId("sidebar").getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByRole("banner").getByRole("status", { name: "Mesh VPN" })).toHaveAttribute("data-state", "connected", { timeout: 6000 });
  }

  test("a fake VPN drop greys the web view and shows 'Last frame at'; reconnecting clears it", async ({ page }) => {
    await open(page, "?fake&fakeVpn=1");
    await newSession(page);
    await connect(page);
    await addShortcut(page, "Node page", "web", "http://pc-2/panel.html");
    await shortcutRow(page, "Node page").getByRole("button", { name: "Node page", exact: true }).click();
    await expect(webView(page)).toBeVisible();
    await expect(page.getByTestId("stale-banner")).toHaveCount(0);
    expect((await state(page)).viewer.stale).toBe(false);

    await page.evaluate(() => (window as unknown as W).__shatterFake!.vpn!.drop());
    await expect(page.getByRole("banner").getByRole("status", { name: "Mesh VPN" })).toHaveAttribute("data-state", "dropped", { timeout: 5000 });
    await expect(page.getByTestId("stale-banner")).toContainText(/Last frame at \d{1,2}:\d{2}/, { timeout: 5000 });
    await expect(page.getByTestId("web-view").locator("xpath=ancestor-or-self::*[@data-stale='true']").first()).toBeAttached();
    const v = (await state(page)).viewer;
    expect(v.stale).toBe(true);
    expect(v.mode).toBe("view-only");
    expect(Math.abs(Date.now() - Date.parse(v.staleSince!))).toBeLessThan(60_000);

    await page.evaluate(() => (window as unknown as W).__shatterFake!.vpn!.set({ backend: "Running" }));
    await expect(page.getByTestId("stale-banner")).toHaveCount(0, { timeout: 5000 });
    expect((await state(page)).viewer).toMatchObject({ stale: false, staleSince: null });
  });

  test("a page that stops answering is stale too", async ({ page }) => {
    await open(page);
    await newSession(page);
    await addShortcut(page, "Test page", "web", URL1);
    await shortcutRow(page, "Test page").getByRole("button", { name: "Test page", exact: true }).click();
    await expect(webView(page)).toBeVisible();
    await fake(page, "webStalled", true);
    await expect(page.getByTestId("stale-banner")).toContainText(/Last frame at \d{1,2}:\d{2}/, { timeout: 5000 });
    expect((await state(page)).viewer.stale).toBe(true);
    await fake(page, "webStalled", false);
    await expect(page.getByTestId("stale-banner")).toHaveCount(0, { timeout: 5000 });
  });

  test("shortcut health check: offline nodes are marked, online ones too; nothing without the VPN", async ({ page }) => {
    await open(page, "?fake&fakeVpn=1");
    await newSession(page);
    await addShortcut(page, "On pc-2", "web", "http://pc-2/panel.html");
    await addShortcut(page, "On pc-3", "vnc", "pc-3:5900");
    await addShortcut(page, "Elsewhere", "web", URL1);
    await expect(shortcutRow(page, "On pc-3")).toHaveAttribute("data-health", "unknown");
    await expect(shortcutRow(page, "On pc-3")).not.toContainText(/offline/i);

    await connect(page);
    await expect(shortcutRow(page, "On pc-3")).toHaveAttribute("data-health", "offline", { timeout: 5000 });
    await expect(shortcutRow(page, "On pc-3")).toContainText(/offline/i);
    await expect(shortcutRow(page, "On pc-2")).toHaveAttribute("data-health", "online");
    await expect(shortcutRow(page, "On pc-2")).toContainText(/online/i);
    await expect(shortcutRow(page, "Elsewhere")).toHaveAttribute("data-health", "unknown");
    await expect(shortcutRow(page, "Elsewhere")).not.toContainText(/online|offline/i);
  });
});

test.describe("T7 Resume (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
  test.beforeEach(async ({ context }) => routes(context));

  test("a web shortcut opens in View only and Resume is one click, without horizontal scroll", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addShortcut(page, "Test page", "web", URL1);
    await shortcutRow(page, "Test page").getByRole("button", { name: "Test page", exact: true }).click();
    await expect(webView(page)).toHaveAttribute("src", URL1);
    await expect(overlay(page)).toBeVisible();
    await bar(page).getByRole("button", { name: "Close view", exact: true }).click();
    await expect(webView(page)).toHaveCount(0);

    await showLeft(page);
    await resumeButton(page, s.name).click();
    await expect(webView(page)).toHaveAttribute("src", URL1);
    expect((await state(page)).viewer.mode).toBe("view-only");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
