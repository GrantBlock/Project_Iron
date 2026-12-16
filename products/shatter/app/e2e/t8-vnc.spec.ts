import { expect, test, type Page } from "@playwright/test";
import { connect as tcpConnect } from "node:net";
import { createFakeRfb, type FakeRfb } from "../tests/fixtures/fake-rfb.mjs";

// T8 acceptance (Lydia, written before the app): embedded VNC in the viewing area, in the browser build (`pnpm e2e`),
// desktop 1440 × 900 and phone 390 × 844. The real chain (noVNC → the host's bridge → the helper's VNC server, and
// x11vnc) is checked in e2e-electron/t8-vnc.spec.ts; the bridge itself in src/native/vnc/bridge.test.ts.
//
// HOW THE BROWSER TEST STANDS IN (A): there is no main process in a browser, so no bridge and no helper. In the dev build
// (only with ?fake, never in a production build) the VNC view still runs the real noVNC client, which connects to
// `ws://<page host>/vnc?target=<host>:<port>` (the bridge's URL on the Shatter host's port). Here Playwright answers that
// WebSocket (page.routeWebSocket) and pipes it to a fake RFB server (tests/fixtures/fake-rfb.mjs, an RFB 3.8 server with
// security None and one Raw rectangle: left half red, right half blue) in this process. No helper is started in the
// browser build. TigerVNC/x11vnc were installable in the cloud box (x11vnc is used by the bridge test and the Electron
// e2e), so the fake is only the stand-in where no process can be started.
//
// Grant's inputs are Settings fields (decision 2026-12-11), so T8's appear in Settings with placeholders: textbox
// "VNC ports" (placeholder "[VNC ports]") and textbox "Control rule" (placeholder "[Control rule]"), card "Remote viewing".
//
// What the app must provide (names are (A) where the ticket leaves them open; the hook and selectors are in
// reference/HOOK.md, "Fields added in T8"):
//   - A shortcut of type "vnc" (T7) opens, on a click on its label, a VNC view in the region "Viewing area": an element
//     data-testid="vnc-view" with a <canvas> that noVNC draws the remote screen in, and the toolbar "Session bar" with
//     buttons "View only" / "Control" (aria-pressed), "Fit" (aria-pressed, default on), "Send keys", "Full screen",
//     "Disconnect" and "Close view". Hook: vnc.state "connecting" → "connected" once a frame is drawn; viewer.mode "view-only".
//   - View only is the default (noVNC viewOnly): no key or pointer event reaches the server. Control (a deliberate switch)
//     shows data-testid="control-frame" (red, as T7) and key and pointer events reach the server; back to View only stops them.
//     Control is never remembered: every new open starts in View only.
//   - Send keys sends Ctrl+Alt+Del: key down Control_L (0xffe3), Alt_L (0xffe9), Delete (0xffff), then the three key ups;
//     it is disabled in View only (a deliberate action needs Control).
//   - Fit scales the remote screen to the viewing area (default on); off shows it at 1:1. Full screen puts the view in the
//     browser's full screen (document.fullscreenElement is inside vnc-view or is it); Disconnect closes the connection
//     (the server sees it close), removes the view and sets vnc.state "none".
//   - The session bar auto-hides (improvement 5) after 3 s (A) without pointer movement: data-hidden="true" on the toolbar
//     and vnc.barHidden; a pointer move brings it back.
//   - A connection that ends without Disconnect (the server went away) keeps the view with data-testid="vnc-ended"
//     "Connection closed" and vnc.state "disconnected".
//   - A shortcut target without a port uses the first of Settings → VNC ports, else 5900 (A).

type Vnc = { state: string; target: string | null; viewOnly: boolean; fit: boolean; fullscreen: boolean; frames: number; barHidden: boolean };
type St = {
  activeSession: string | null;
  sessions: { id: string; name: string }[];
  vnc: Vnc;
  viewer: { mode: string; shortcut: string | null; stale: boolean; staleSince: string | null };
  shortcuts: { id: string; label: string; type: string; target: string; opensIn: string }[];
};
type W = { __shatter?: { state?: () => St }; __shatterFake?: unknown };

let fake: FakeRfb;
let fakePort = 0;
const targets: string[] = [];

test.beforeEach(async () => {
  fake = createFakeRfb({ width: 320, height: 240 });
  fakePort = await fake.listen(0, "127.0.0.1");
  targets.length = 0;
});
test.afterEach(async () => {
  await fake.close();
});

async function route(page: Page) {
  await page.routeWebSocket(/\/vnc\?target=/, (ws) => {
    targets.push(new URL(ws.url()).searchParams.get("target") ?? "");
    const sock = tcpConnect(fakePort, "127.0.0.1");
    sock.on("data", (d) => ws.send(d));
    sock.on("close", () => ws.close());
    sock.on("error", () => ws.close());
    ws.onMessage((m) => sock.write(typeof m === "string" ? Buffer.from(m, "binary") : m));
    ws.onClose(() => sock.destroy());
  });
}
async function open(page: Page) {
  await route(page);
  await page.goto("/?fake");
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const shortcutsRegion = (page: Page) => page.getByRole("region", { name: "Shortcuts", exact: true });
const shortcutRow = (page: Page, label: string) =>
  shortcutsRegion(page).getByRole("list", { name: "Shortcuts", exact: true }).getByRole("listitem").filter({ has: page.getByRole("button", { name: label, exact: true }) });
const viewingArea = (page: Page) => page.getByRole("region", { name: "Viewing area", exact: true });
const bar = (page: Page) => viewingArea(page).getByRole("toolbar", { name: "Session bar", exact: true });
const btn = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });
const view = (page: Page) => page.getByTestId("vnc-view");
const canvas = (page: Page) => view(page).locator("canvas").first();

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
async function openVnc(page: Page, target = "pc-2:5900", label = "Line PC") {
  await addShortcut(page, label, "vnc", target);
  await shortcutRow(page, label).getByRole("button", { name: label, exact: true }).click();
  await expect(view(page)).toBeVisible();
  await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
}
/** Server-side input events (key and pointer only). */
const input = () => fake.events.filter((e) => e.type === "key" || e.type === "pointer");
function isRed(css: string) {
  const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return !!m && +m[1] >= 150 && +m[2] <= 110 && +m[3] <= 110;
}
async function centre(page: Page) {
  const b = (await canvas(page).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test.describe("T8 embedded VNC (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the T8 hook field starts empty", async ({ page }) => {
    await open(page);
    expect((await state(page)).vnc).toEqual({ state: "none", target: null, viewOnly: true, fit: true, fullscreen: false, frames: 0, barHidden: false });
    await newSession(page);
    await expect(view(page)).toHaveCount(0);
  });

  test("Settings: VNC ports and Control rule appear with placeholders, validate, and persist", async ({ page }) => {
    await open(page);
    await showLeft(page);
    await sessionsAside(page).getByRole("button", { name: "Settings" }).click();
    const ports = page.getByRole("textbox", { name: "VNC ports", exact: true });
    const rule = page.getByRole("textbox", { name: "Control rule", exact: true });
    await expect(ports).toBeVisible();
    await expect(rule).toBeVisible();
    await expect(ports).toHaveValue("");
    await expect(rule).toHaveValue("");
    await expect(ports).toHaveAttribute("placeholder", "[VNC ports]");
    await expect(rule).toHaveAttribute("placeholder", "[Control rule]");
    await expect(page.getByRole("region", { name: "Remote viewing", exact: true })).toBeVisible();

    const save = page.getByRole("button", { name: "Save", exact: true });
    await ports.fill("5901, abc");
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: /port/i })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("shatter.settings") ?? "{}").vncPorts)).toBeUndefined();

    await ports.fill("5901, 5902 5901");
    await rule.fill("  Ask on the phone first  ");
    await save.click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("shatter.settings") ?? "{}"))).toMatchObject({ vncPorts: [5901, 5902], controlRule: "Ask on the phone first" });

    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
    await showLeft(page);
    await sessionsAside(page).getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("textbox", { name: "VNC ports", exact: true })).toHaveValue("5901, 5902");
    await expect(page.getByRole("textbox", { name: "Control rule", exact: true })).toHaveValue("Ask on the phone first");
  });

  test("a vnc shortcut with no port uses the first of Settings → VNC ports, else 5900; Control rule is the Control button's title", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page, "pc-2", "No port");
    expect(targets).toEqual(["pc-2:5900"]);
    expect((await state(page)).vnc.target).toBe("pc-2:5900");
    await btn(page, "Disconnect").click();
    await expect(view(page)).toHaveCount(0);

    await sessionsAside(page).getByRole("button", { name: "Settings" }).click();
    await page.getByRole("textbox", { name: "VNC ports", exact: true }).fill("5907 5908");
    await page.getByRole("textbox", { name: "Control rule", exact: true }).fill("Ask first");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const s = (await state(page)).sessions[0];
    await sessionsAside(page).getByRole("button", { name: s.name, exact: true }).click();
    await shortcutRow(page, "No port").getByRole("button", { name: "No port", exact: true }).click();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    expect(targets).toEqual(["pc-2:5900", "pc-2:5907"]);
    await expect(btn(page, "Control")).toHaveAttribute("title", /Ask first/);
  });

  test("opening a vnc shortcut draws the remote screen in a canvas, in View only, with the session bar", async ({ page }) => {
    await open(page);
    const s = await newSession(page);
    await addShortcut(page, "Line PC", "vnc", "pc-2:5900");
    await shortcutRow(page, "Line PC").getByRole("button", { name: "Line PC", exact: true }).click();
    await expect(viewingArea(page)).toBeVisible();
    await expect(view(page)).toBeVisible();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    expect(targets).toEqual(["pc-2:5900"]);

    const st = await state(page);
    expect(st.activeSession).toBe(s.id);
    expect(st.vnc).toMatchObject({ state: "connected", target: "pc-2:5900", viewOnly: true, fit: true, fullscreen: false });
    expect(st.vnc.frames).toBeGreaterThanOrEqual(1);
    expect(st.viewer).toEqual({ mode: "view-only", shortcut: st.shortcuts[0].id, stale: false, staleSince: null, frame: "fit" });

    // A frame is drawn: the canvas is not blank (left half red, right half blue, as the fake serves it).
    await expect(canvas(page)).toBeVisible();
    const px = await canvas(page).evaluate((c: HTMLCanvasElement) => {
      const g = c.getContext("2d")!;
      const at = (x: number, y: number) => Array.from(g.getImageData(x, y, 1, 1).data);
      return { w: c.width, h: c.height, left: at(10, c.height / 2), right: at(c.width - 10, c.height / 2) };
    });
    expect([px.w, px.h]).toEqual([320, 240]);
    expect(px.left[0]).toBeGreaterThan(150);
    expect(px.left[2]).toBeLessThan(100);
    expect(px.right[2]).toBeGreaterThan(150);
    expect(px.right[0]).toBeLessThan(100);

    await expect(btn(page, "View only")).toHaveAttribute("aria-pressed", "true");
    await expect(btn(page, "Control")).toHaveAttribute("aria-pressed", "false");
    for (const name of ["Fit", "Send keys", "Full screen", "Disconnect", "Close view"]) await expect(btn(page, name)).toBeVisible();
    await expect(btn(page, "Fit")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("control-frame")).toHaveCount(0);
  });

  test("View only: no key or pointer event reaches the server; Control: they do; and back to View only stops them", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);

    const c = await centre(page);
    await page.mouse.move(c.x, c.y);
    await page.mouse.click(c.x, c.y);
    await page.keyboard.press("a");
    await page.keyboard.type("hello");
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(700);
    expect(input()).toEqual([]);

    await btn(page, "Control").click();
    await expect(btn(page, "Control")).toHaveAttribute("aria-pressed", "true");
    await expect(btn(page, "View only")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("control-frame")).toBeVisible();
    const colours = await page.getByTestId("control-frame").evaluate((el) => {
      const cs = getComputedStyle(el);
      return [cs.borderTopColor, cs.outlineColor, cs.boxShadow];
    });
    expect(colours.some(isRed), JSON.stringify(colours)).toBe(true);
    const st = await state(page);
    expect(st.viewer.mode).toBe("control");
    expect(st.vnc.viewOnly).toBe(false);

    await page.mouse.click(c.x, c.y);
    await page.keyboard.press("a");
    await expect
      .poll(() => input().some((e) => e.type === "pointer" && (e.mask & 1) === 1))
      .toBe(true);
    const down = input().find((e) => e.type === "pointer" && e.mask === 1);
    expect(down).toMatchObject({ type: "pointer" });
    if (down?.type === "pointer") {
      expect(down.x).toBeGreaterThanOrEqual(150);
      expect(down.x).toBeLessThanOrEqual(170);
      expect(down.y).toBeGreaterThanOrEqual(110);
      expect(down.y).toBeLessThanOrEqual(130);
    }
    await expect.poll(() => input().filter((e) => e.type === "key")).toEqual([
      { type: "key", down: true, key: 0x61 },
      { type: "key", down: false, key: 0x61 },
    ]);

    await btn(page, "View only").click();
    await expect(page.getByTestId("control-frame")).toHaveCount(0);
    expect((await state(page)).vnc.viewOnly).toBe(true);
    await page.waitForTimeout(300);
    const settled = input().length;
    await page.mouse.click(c.x, c.y);
    await page.keyboard.press("b");
    await page.waitForTimeout(700);
    expect(input().length).toBe(settled);
  });

  test("Control is never remembered: Disconnect and open again is View only", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);
    await btn(page, "Control").click();
    await expect(page.getByTestId("control-frame")).toBeVisible();
    await btn(page, "Disconnect").click();
    await expect(view(page)).toHaveCount(0);
    await shortcutRow(page, "Line PC").getByRole("button", { name: "Line PC", exact: true }).click();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    await expect(btn(page, "View only")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("control-frame")).toHaveCount(0);
    expect((await state(page)).viewer.mode).toBe("view-only");
  });

  test("Send keys sends Ctrl+Alt+Del in Control and is disabled in View only", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);
    await expect(btn(page, "Send keys")).toBeDisabled();
    await btn(page, "Control").click();
    await expect(btn(page, "Send keys")).toBeEnabled();
    await btn(page, "Send keys").click();
    await expect.poll(() => input().length).toBe(6);
    const keys = input().map((e) => (e.type === "key" ? [e.down, e.key] : null));
    expect(keys.slice(0, 3)).toEqual([[true, 0xffe3], [true, 0xffe9], [true, 0xffff]]);
    expect(keys.slice(3).map((k) => k![0])).toEqual([false, false, false]);
    expect(new Set(keys.slice(3).map((k) => k![1]))).toEqual(new Set([0xffe3, 0xffe9, 0xffff]));
  });

  test("Fit scales the screen to the viewing area; off shows it 1:1", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);
    const w = () => canvas(page).evaluate((c: HTMLCanvasElement) => c.getBoundingClientRect().width);
    const area = (await view(page).boundingBox())!;
    await expect.poll(w).toBeGreaterThan(330); // 320 px screen scaled up to the larger area
    expect(await w()).toBeLessThanOrEqual(area.width + 1);
    await btn(page, "Fit").click();
    await expect(btn(page, "Fit")).toHaveAttribute("aria-pressed", "false");
    expect((await state(page)).vnc.fit).toBe(false);
    await expect.poll(w).toBeCloseTo(320, 0);
    await btn(page, "Fit").click();
    await expect(btn(page, "Fit")).toHaveAttribute("aria-pressed", "true");
    expect((await state(page)).vnc.fit).toBe(true);
  });

  test("Full screen puts the view in the browser's full screen", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);
    await btn(page, "Full screen").click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
    await expect.poll(async () => (await state(page)).vnc.fullscreen).toBe(true);
    await page.evaluate(() => document.exitFullscreen());
    await expect.poll(async () => (await state(page)).vnc.fullscreen).toBe(false);
  });

  test("the session bar auto-hides without pointer movement and returns on movement", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);
    const c = await centre(page);
    await page.mouse.move(c.x, c.y);
    await expect(bar(page)).toHaveAttribute("data-hidden", "false");
    await expect(bar(page)).toHaveAttribute("data-hidden", "true", { timeout: 8000 });
    expect((await state(page)).vnc.barHidden).toBe(true);
    await page.mouse.move(c.x + 30, c.y + 10);
    await expect(bar(page)).toHaveAttribute("data-hidden", "false", { timeout: 2000 });
    expect((await state(page)).vnc.barHidden).toBe(false);
  });

  test("Disconnect closes the connection, removes the view and resets the hook", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);
    expect(fake.stats.open).toBe(1);
    await btn(page, "Disconnect").click();
    await expect(view(page)).toHaveCount(0);
    await expect.poll(() => fake.stats.open).toBe(0);
    const st = await state(page);
    expect(st.vnc).toEqual({ state: "none", target: null, viewOnly: true, fit: true, fullscreen: false, frames: 0, barHidden: false });
    expect(st.viewer).toEqual({ mode: "none", shortcut: null, stale: false, staleSince: null, frame: "fit" });
    // The End session dialog of the session tab is not what the bar's Disconnect opens.
    await expect(page.getByRole("dialog", { name: "End session" })).toHaveCount(0);
  });

  test("a connection that ends by itself says so", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);
    await fake.close();
    await expect(page.getByTestId("vnc-ended")).toContainText("Connection closed", { timeout: 8000 });
    expect((await state(page)).vnc.state).toBe("disconnected");
    await btn(page, "Close view").click();
    await expect(view(page)).toHaveCount(0);
    expect((await state(page)).vnc.state).toBe("none");
  });

  test("a bridge that refuses the connection ends the view with Connection closed", async ({ page }) => {
    await page.routeWebSocket(/\/vnc\?target=/, (ws) => ws.close({ code: 1011, reason: "no" }));
    await page.goto("/?fake");
    await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
    await newSession(page);
    await addShortcut(page, "Dead", "vnc", "pc-3:5900");
    await shortcutRow(page, "Dead").getByRole("button", { name: "Dead", exact: true }).click();
    await expect(page.getByTestId("vnc-ended")).toBeVisible({ timeout: 8000 });
    expect((await state(page)).vnc.state).toBe("disconnected");
  });
});

test.describe("T8 embedded VNC (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the VNC view fits the phone: no sideways scroll, the bar's buttons are reachable", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openVnc(page);
    const b = (await canvas(page).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(-1);
    expect(b.x + b.width).toBeLessThanOrEqual(391);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    for (const name of ["Control", "Fit", "Disconnect"]) await expect(btn(page, name)).toBeVisible();
    await btn(page, "Control").click();
    await expect(page.getByTestId("control-frame")).toBeVisible();
    await btn(page, "Disconnect").click();
    await expect(view(page)).toHaveCount(0);
  });
});
