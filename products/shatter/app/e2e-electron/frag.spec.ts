import { expect, test, type Locator, type Page } from "@playwright/test";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T8b acceptance (Lydia, written before the code): Frag in Shatter's right sidebar, in the real Electron app (`xvfb-run -a pnpm e2e:electron`).
// Contract: src/frag/host.test.ts (the host), src/frag/main.test.ts and src/frag/frag-main.test.ts (main process), src/frag/preload.test.ts
// (window.fragHost), src/frag/FragSidebarParts.test.tsx (the parts), packages/frag/FragPanel-parts.test.tsx (the panel's parts mode).
//
// No real `claude` is ever run: FRAG_CLAUDE_BIN is Frag's fake (products/frag/app/e2e-electron/fixtures/fake-claude.mjs), honoured because Shatter is not
// packaged in this test (electron/frag-main.cjs: an unpackaged Shatter without FRAG_CLAUDE_BIN gets a program that does not exist).
//
// What the app must provide, beyond the unit contracts:
//   - Right sidebar, inside <aside aria-label="Clipboard">, top to bottom: [data-testid="frag-header"] (mark, "Frag", the "Pause capture" toggle),
//     Shatter's Clipboard and Copies sections, [data-testid="frag-thread"] (the chat, newest just above the box), [data-testid="frag-composer"] (message
//     box, fixed at the bottom of the sidebar: its bottom edge is the aside's bottom edge).
//   - A question with a web view open captures only the web view's box (.webwrap) with webContents.capturePage into <user data>/Frag/Local/captures/
//     shatter-YYYYMMDD-HHMMSS.png (never bigger than that box, in device pixels); the thumbnail is that file and is labelled "Shatter · <node>:<port>"
//     (here the test page's 127.0.0.1:<port>).
//   - Pin to Clipboard adds the answer as a text clip to the session in front through the host's clip API: it shows in the Clipboard list (name starts "Frag
//     answer") and is stored as a file of the session's clips folder.
//   - Pause capture on: the question goes without a picture (no new PNG, no thumbnail, the answer says capture is paused).
//   - A stale view (the mesh VPN dropped, the stale banner shows; D32: no capture while the stream is stale): the question goes without a picture and the answer says the view is stale.

const FAKE_CLAUDE = fileURLToPath(new URL("../../../frag/app/e2e-electron/fixtures/fake-claude.mjs", import.meta.url));
// What fixtures/fake-claude.mjs answers (RECORDED there).
const ANSWER = "Fake Claude: the shot shows the Frag window.";
const freePort = () => 40000 + Math.floor(Math.random() * 20000);

type Hooked = { __shatter?: { state?: () => unknown } };

/** Width and height from a PNG's IHDR chunk. */
function pngSize(file: Buffer) {
  expect(file.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
}

let server: Server;
let origin = "";
let hostPort = 0;
test.beforeEach(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><title>frag page</title><body style="margin:0;background:linear-gradient(135deg,#1e6b52,#d9822b)"><h1 style="font:700 48px sans-serif;color:#fff;padding:24px">Line 3 HMI</h1><button style="position:fixed;left:24px;top:140px;width:240px;height:90px;font:700 28px sans-serif">Start</button></body>`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  hostPort = (server.address() as { port: number }).port;
  origin = `http://127.0.0.1:${hostPort}/panel.html`;
});
test.afterEach(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((r) => server.close(() => r()));
});

async function addShortcut(page: Page, label: string, type: string, target: string) {
  const region = page.getByRole("region", { name: "Shortcuts", exact: true });
  await region.getByRole("button", { name: "Add shortcut", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
  await dlg.getByRole("textbox", { name: "Label", exact: true }).fill(label);
  await dlg.getByRole("combobox", { name: "Type", exact: true }).selectOption(type);
  await dlg.getByRole("textbox", { name: "Target", exact: true }).fill(target);
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
}

/** A session with the test page open in its web view, loaded. */
async function openWebView(page: Page) {
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
  await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
  await addShortcut(page, "Line 3 HMI", "web", origin);
  await page.getByRole("region", { name: "Shortcuts", exact: true }).getByRole("button", { name: "Line 3 HMI", exact: true }).click();
  const view = page.getByTestId("web-view");
  await expect(view).toBeVisible();
  await expect.poll(() => view.evaluate((el) => (el as unknown as { isLoading(): boolean }).isLoading()), { timeout: 15_000 }).toBe(false);
  return view;
}

const launchFrag = (env: Record<string, string> = {}) => launch({ isolateHome: true, env: { FRAG_CLAUDE_BIN: FAKE_CLAUDE, ...env }, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
const captures = (userData: string) => {
  const dir = join(userData, "Frag", "Local", "captures");
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".png")).sort() : [];
};
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Clipboard" });
async function ask(page: Page, text: string) {
  const composer = page.getByTestId("frag-composer");
  await composer.getByRole("textbox", { name: "Message" }).fill(text);
  await composer.getByRole("button", { name: "Send" }).click();
}
const top = async (l: Locator) => (await l.boundingBox())!.y;

test("right sidebar order, a question with a web view open, the capture, Pin to Clipboard and Pause capture", async () => {
  const { app, userData, home, close } = await launchFrag();
  try {
    const page = await app.firstWindow();
    // The page has the Frag bridge, and Shatter's own bridge is as it was.
    await page.waitForFunction(() => typeof (window as unknown as { fragHost?: unknown }).fragHost === "object");
    expect(await page.evaluate(() => Object.keys((window as unknown as { fragHost: object }).fragHost).sort())).toEqual(["ask", "capture", "pin", "status"]);
    expect(await page.evaluate(() => typeof (window as unknown as { shatter?: unknown }).shatter)).toBe("object");

    const view = await openWebView(page);

    // --- the sidebar, top to bottom (D-A12) ---
    const side = sidebar(page);
    const header = side.getByTestId("frag-header");
    const clipboardHead = side.getByRole("heading", { name: "Clipboard" });
    const copiesHead = side.getByRole("heading", { name: "Copies" });
    const thread = side.getByTestId("frag-thread");
    const composer = side.getByTestId("frag-composer");
    await expect(header).toContainText("Frag");
    await expect(header.locator("svg").first()).toBeVisible();
    await expect(header.getByRole("button", { name: "Pause capture" })).toHaveAttribute("aria-pressed", "false");
    const ys = [await top(header), await top(clipboardHead), await top(copiesHead), await top(thread), await top(composer)];
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(new Set(ys).size).toBe(5);
    // The message box is fixed at the bottom of the sidebar, the chat scrolls between.
    const sideBox = (await side.boundingBox())!;
    const compBox = (await composer.boundingBox())!;
    expect(Math.abs(compBox.y + compBox.height - (sideBox.y + sideBox.height))).toBeLessThanOrEqual(2);
    const threadBox = (await thread.boundingBox())!;
    expect(threadBox.y + threadBox.height).toBeLessThanOrEqual(compBox.y + 1);
    expect(threadBox.height).toBeGreaterThan(40);

    // --- ask ---
    expect(captures(userData)).toEqual([]);
    await ask(page, "What is on screen?");
    await expect(thread.getByText(ANSWER)).toBeVisible({ timeout: 20000 });
    await expect(thread.getByTestId("msg-seen")).toContainText("the Frag window");
    await expect(thread.getByTestId("msg-assumed")).toContainText("this is a test run");
    const thumb = thread.getByTestId("msg-shot");
    await expect(thumb).toBeVisible();
    await expect(thumb).toContainText(`Shatter · 127.0.0.1:${hostPort}`);
    // Newest just above the message box.
    const answerBox = (await thread.getByTestId("msg-frag").last().boundingBox())!;
    expect(answerBox.y + answerBox.height).toBeLessThanOrEqual(compBox.y + 1);

    // --- the capture: one PNG, only the viewing area (the web view's box), not the window ---
    const files = captures(userData);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^shatter-\d{8}-\d{6}\.png$/);
    const bytes = readFileSync(join(userData, "Frag", "Local", "captures", files[0]));
    expect(bytes.length).toBeGreaterThan(300);
    const { width, height } = pngSize(bytes);
    const dpr = await page.evaluate(() => window.devicePixelRatio);
    const wrap = (await page.locator(".webwrap").boundingBox())!;
    const viewBox = (await view.boundingBox())!;
    const content = await app.evaluate(({ BrowserWindow }) => {
      const [w, h] = BrowserWindow.getAllWindows()[0].getContentSize();
      return { width: w, height: h };
    });
    expect(width).toBeLessThanOrEqual(wrap.width * dpr + 2);
    expect(height).toBeLessThanOrEqual(wrap.height * dpr + 2);
    expect(width).toBeGreaterThanOrEqual(viewBox.width * dpr - 2);
    expect(height).toBeGreaterThanOrEqual(viewBox.height * dpr - 2);
    // Not the window: the sidebars and the session bar are not in it.
    expect(width).toBeLessThan(content.width * dpr - 100);
    expect(height).toBeLessThan(content.height * dpr - 20);
    // The thumbnail shows that same file.
    expect(await thumb.getByRole("img").getAttribute("src")).toBe(`data:image/png;base64,${bytes.toString("base64")}`);
    // The data of this run stays in Shatter's own user data.
    expect(statSync(join(userData, "Frag", "Local", "captures")).isDirectory()).toBe(true);

    // --- Pin to Clipboard ---
    const clipList = side.getByRole("list", { name: "Clipboard", exact: true });
    await expect(clipList.getByRole("listitem")).toHaveCount(0);
    await thread.getByRole("button", { name: "Pin to Clipboard" }).click();
    await expect(clipList.getByRole("listitem")).toHaveCount(1, { timeout: 10000 });
    await expect(clipList.getByRole("listitem").first()).toContainText("Frag answer");
    await expect(side.getByTestId("clip-count")).toHaveText("1");
    // Stored by the host's clip API as the session's clip: a text file with the answer.
    const root = join(home, "sessions");
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.txt$/.test(n) && readFileSync(p, "utf8") === ANSWER) found.push(p);
      }
    };
    walk(root);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/clips/);

    // --- Pause capture: the question goes without a picture ---
    const pause = header.getByRole("button", { name: "Pause capture" });
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    await ask(page, "And now?");
    await expect(thread.getByTestId("msg-frag")).toHaveCount(2, { timeout: 20000 });
    await expect(thread.getByText(ANSWER)).toHaveCount(2);
    await expect(thread.getByTestId("msg-nopicture")).toHaveCount(1);
    await expect(thread.getByTestId("msg-nopicture")).toContainText(/paused/i);
    await expect(thread.getByTestId("msg-shot")).toHaveCount(1);
    expect(captures(userData)).toEqual(files);
    // Back on: a picture again.
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "false");
    await ask(page, "Once more");
    await expect(thread.getByTestId("msg-frag")).toHaveCount(3, { timeout: 20000 });
    await expect(thread.getByTestId("msg-shot")).toHaveCount(2);
    expect(captures(userData)).toHaveLength(2);
  } finally {
    await close();
  }
});

// Stale (D32): the mesh VPN drops while a view is open, so the stale banner shows ("Last frame at HH:MM"). Driven with T3's fake tailscale CLI
// (tests/fixtures/fake-tailscale.mjs, a POSIX sh wrapper; Windows is checked by hand, as in e2e-electron/t3-vpn.spec.ts).
test("a stale view: no capture, the question goes without a picture and the answer says why", async () => {
  test.skip(process.platform === "win32", "the fake CLI wrapper is a POSIX sh script");
  const fixtures = fileURLToPath(new URL("../tests/fixtures/", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "shatter-frag-cli-"));
  const stateFile = join(dir, "state.json");
  copyFileSync(join(fixtures, "tailscale", "state-stopped.json"), stateFile);
  const bin = join(dir, "tailscale");
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${join(fixtures, "fake-tailscale.mjs")}" "$@"\n`);
  chmodSync(bin, 0o755);
  const { app, userData, close } = await launchFrag({ SHATTER_TAILSCALE_BIN: bin, SHATTER_FAKE_TAILSCALE_STATE: stateFile });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await page.getByTestId("sidebar").getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByRole("banner").getByRole("status", { name: "Mesh VPN" })).toHaveAttribute("data-state", "connected", { timeout: 10000 });
    await openWebView(page);
    const thread = sidebar(page).getByTestId("frag-thread");

    // While it is live a picture is taken ...
    await ask(page, "Is it running?");
    await expect(thread.getByText(ANSWER)).toBeVisible({ timeout: 20000 });
    await expect(thread.getByTestId("msg-shot")).toHaveCount(1);
    expect(captures(userData)).toHaveLength(1);

    // ... the route drops outside Shatter: the stale banner shows, and no picture is taken.
    writeFileSync(stateFile, JSON.stringify({ ...JSON.parse(readFileSync(stateFile, "utf8")), backend: "Stopped" }));
    await expect(page.getByTestId("stale-banner")).toBeVisible({ timeout: 15000 });
    await ask(page, "And now?");
    await expect(thread.getByTestId("msg-frag")).toHaveCount(2, { timeout: 20000 });
    await expect(thread.getByTestId("msg-nopicture")).toHaveCount(1);
    await expect(thread.getByTestId("msg-nopicture")).toContainText(/stale/i);
    await expect(thread.getByTestId("msg-shot")).toHaveCount(1);
    expect(captures(userData)).toHaveLength(1);
  } finally {
    await close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("each session has its own Frag chat; switching sessions swaps it", async () => {
  const { app, close } = await launchFrag();
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    const sessions = page.getByRole("complementary", { name: "Sessions" });
    await sessions.getByRole("button", { name: "New session", exact: true }).click();
    const thread = sidebar(page).getByTestId("frag-thread");
    // No view is open: the question still goes, without a picture, and says there is no view to look at.
    await ask(page, "First session question");
    await expect(thread.getByText(ANSWER)).toBeVisible({ timeout: 20000 });
    await expect(thread.getByTestId("msg-nopicture")).toContainText(/no .*view/i);
    await expect(thread).toContainText("First session question");

    await sessions.getByRole("button", { name: "New session", exact: true }).click();
    await expect(thread).not.toContainText("First session question");
    await expect(thread.getByText(ANSWER)).toHaveCount(0);
    await ask(page, "Second session question");
    await expect(thread.getByText(ANSWER)).toBeVisible({ timeout: 20000 });
    await expect(thread).toContainText("Second session question");

    // Back to the first session (the tab bar lists both).
    await page.getByRole("tablist").getByRole("tab").first().click();
    await expect(thread).toContainText("First session question");
    await expect(thread).not.toContainText("Second session question");
  } finally {
    await close();
  }
});

test("with no FRAG_CLAUDE_BIN an unpackaged Shatter never reaches a real claude: AI is off", async () => {
  const noClaude = await launch({ isolateHome: true, env: { FRAG_CLAUDE_BIN: "" }, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await noClaude.app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as { fragHost?: unknown }).fragHost === "object");
    await expect(sidebar(page).getByTestId("frag-composer").getByTestId("ai-off")).toContainText("AI is off");
    await expect(sidebar(page).getByTestId("frag-composer").getByRole("button", { name: "Send" })).toHaveCount(0);
  } finally {
    await noClaude.close();
  }
});
