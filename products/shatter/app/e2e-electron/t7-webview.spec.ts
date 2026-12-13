import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { launch } from "./launch";

// T7 acceptance (Lydia, written before the code): the real Electron <webview> and the external openers
// (`xvfb-run -a pnpm e2e:electron`). The browser spec e2e/t7-shortcuts.spec.ts stands in an <iframe> for the view; this
// one proves the thing that ships.
//
// What the app must provide (same UI and hook as e2e/t7-shortcuts.spec.ts, read its header):
//   - The window is created with webPreferences.webviewTag = true; the web view is an Electron <webview> element
//     (data-testid="web-view", tag name "webview", not an iframe) whose `src` is the shortcut's target.
//   - View only: the overlay (data-testid="view-only-overlay") covers it and a real mouse click on the page's button does
//     not reach the page (checked on the test server: it counts GET /clicked, which the page's button requests). Control:
//     the overlay is gone, data-testid="control-frame" shows (red), the same click reaches the page. Back to View only:
//     blocked again. (A: Playwright's page.mouse.click on the window is routed by Chromium to the guest page.)
//   - folder, claude-code and app shortcuts are opened with Electron's shell.openPath from the main process, after the
//     path checks (src/native/shortcuts). With SHATTER_E2E=1 the main process does NOT open anything: it records each path
//     it would pass to shell.openPath in globalThis.__shatterMain.openedPaths (string[]; reference/HOOK.md, T7) and
//     answers as shell.openPath does on success (""). A refused or missing path is never recorded.
//   - shortcuts.json: <saveLocation>/<slug>/shortcuts.json holds the session's shortcuts as a JSON array in saved order
//     ({ id, label, type, target, opensIn }), written when a shortcut is added.

type Hooked = {
  __shatter?: { state?: () => { activeSession: string | null; sessions: { id: string; name: string }[]; viewer: { mode: string; shortcut: string | null } } };
};
const freePort = () => 40000 + Math.floor(Math.random() * 20000);

let server: Server;
let base = "";
let hits = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith("/clicked")) {
      hits += 1;
      res.writeHead(204).end();
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><title>t7 page</title><body style="margin:0"><button id="b" style="position:fixed;left:20px;top:20px;width:240px;height:100px" onclick="fetch('/clicked')">Press</button></body>`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/panel.html`;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function addShortcut(page: Page, label: string, type: string, target: string) {
  const region = page.getByRole("region", { name: "Shortcuts", exact: true });
  await region.getByRole("button", { name: "Add shortcut", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
  await dlg.getByRole("textbox", { name: "Label", exact: true }).fill(label);
  await dlg.getByRole("combobox", { name: "Type", exact: true }).selectOption(type);
  await dlg.getByRole("textbox", { name: "Target", exact: true }).fill(target);
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
}
const row = (page: Page, label: string) =>
  page.getByRole("region", { name: "Shortcuts", exact: true }).getByRole("list", { name: "Shortcuts", exact: true }).getByRole("listitem").filter({ has: page.getByRole("button", { name: label, exact: true }) });

test("web shortcut in a real <webview>: View only blocks the click, Control (red frame) lets it through", async () => {
  const { app, close } = await launch({ isolateHome: true, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    await addShortcut(page, "Test page", "web", base);
    await row(page, "Test page").getByRole("button", { name: "Test page", exact: true }).click();

    const view = page.getByTestId("web-view");
    await expect(view).toHaveAttribute("src", base);
    expect(await view.evaluate((el) => el.tagName.toLowerCase())).toBe("webview");
    // Electron keeps an internal iframe inside every <webview>, so look for iframes outside one.
    await expect(page.locator("iframe:not(webview iframe)")).toHaveCount(0);
    await expect(page.locator("webview")).toHaveCount(1);
    await expect(page.getByTestId("view-only-overlay")).toBeVisible();
    await expect.poll(() => view.evaluate((el) => (el as unknown as { isLoading(): boolean }).isLoading()), { timeout: 10_000 }).toBe(false);

    const box = (await view.boundingBox())!;
    const press = { x: box.x + 20 + 120, y: box.y + 20 + 50 }; // the page's button, the page drawn at 1:1 from the view's corner
    hits = 0;
    await page.mouse.click(press.x, press.y);
    await page.waitForTimeout(500);
    expect(hits).toBe(0);

    await page.getByRole("region", { name: "Viewing area", exact: true }).getByRole("toolbar", { name: "Session bar", exact: true }).getByRole("button", { name: "Control", exact: true }).click();
    await expect(page.getByTestId("view-only-overlay")).toHaveCount(0);
    await expect(page.getByTestId("control-frame")).toBeVisible();
    await page.mouse.click(press.x, press.y);
    await expect.poll(() => hits, { timeout: 5000 }).toBe(1);

    await page.getByRole("toolbar", { name: "Session bar", exact: true }).getByRole("button", { name: "View only", exact: true }).click();
    await expect(page.getByTestId("view-only-overlay")).toBeVisible();
    await page.mouse.click(press.x, press.y);
    await page.waitForTimeout(500);
    expect(hits).toBe(1);
  } finally {
    await close();
  }
});

test("folder, claude-code and app shortcuts go through shell.openPath after the path checks; shortcuts.json is written", async () => {
  const { app, home, close } = await launch({ isolateHome: true, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    const folder = join(home, "docs folder");
    mkdirSync(folder, { recursive: true });
    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    await addShortcut(page, "Docs", "folder", folder);
    await addShortcut(page, "Code", "claude-code", folder);
    await addShortcut(page, "Gone", "folder", join(home, "does-not-exist"));
    await addShortcut(page, "Page", "web", base);

    const opened = () => app.evaluate(() => (globalThis as unknown as { __shatterMain: { openedPaths: string[] } }).__shatterMain.openedPaths);
    expect(await opened()).toEqual([]);
    await row(page, "Docs").getByRole("button", { name: "Docs", exact: true }).click();
    await expect.poll(opened).toEqual([folder]);
    await row(page, "Code").getByRole("button", { name: "Code", exact: true }).click();
    await expect.poll(opened).toEqual([folder, folder]);
    // A missing folder is not opened and the user is told.
    await row(page, "Gone").getByRole("button", { name: "Gone", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /not found/i })).toBeVisible();
    // A web shortcut is never handed to the operating system.
    await row(page, "Page").getByRole("button", { name: "Page", exact: true }).click();
    await expect(page.getByTestId("web-view")).toBeVisible();
    expect(await opened()).toEqual([folder, folder]);

    // A relative path is refused at Add, before anything is saved.
    await addShortcut(page, "Rel", "folder", "relative/dir");
    await expect(page.getByRole("dialog", { name: "Add shortcut", exact: true }).getByRole("alert")).toContainText(/absolute/i);
    await page.getByRole("dialog", { name: "Add shortcut", exact: true }).getByRole("button", { name: "Cancel", exact: true }).click();

    const root = join(home, "sessions");
    const slug = readdirSync(root).find((d) => existsSync(join(root, d, "shortcuts.json")))!;
    const saved = JSON.parse(readFileSync(join(root, slug, "shortcuts.json"), "utf8")) as { label: string; type: string; target: string; opensIn: string }[];
    expect(saved.map((x) => [x.label, x.type, x.opensIn])).toEqual([
      ["Docs", "folder", "external"],
      ["Code", "claude-code", "external"],
      ["Gone", "folder", "external"],
      ["Page", "web", "viewing-area"],
    ]);
    expect(saved[3].target).toBe(base);
  } finally {
    await close();
  }
});
