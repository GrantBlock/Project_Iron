import { expect, test, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { launch } from "./launch";

// T7 review round 1 (Hrongar's own test, not an acceptance test): in the real <webview>, View only blocks the keyboard
// too, even when the page focuses its own field (autofocus); Control lets keys through; back to View only blocks them.
// The page reports each key press to the test server (GET /key).
let server: Server;
let base = "";
let keys = 0;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith("/key")) {
      keys += 1;
      res.writeHead(204).end();
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><title>kb</title><body style="margin:0"><input id="i" style="position:fixed;left:20px;top:20px;width:240px;height:60px">
<script>addEventListener("keydown",()=>fetch("/key"),true);onload=()=>document.getElementById("i").focus();setInterval(()=>document.getElementById("i").focus(),200);</script></body>`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/kb.html`;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function addAndOpen(page: Page, label: string, target: string) {
  const region = page.getByRole("region", { name: "Shortcuts", exact: true });
  await region.getByRole("button", { name: "Add shortcut", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
  await dlg.getByRole("textbox", { name: "Label", exact: true }).fill(label);
  await dlg.getByRole("textbox", { name: "Target", exact: true }).fill(target);
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await region.getByRole("button", { name: label, exact: true }).click();
}

test("View only drops every key of the <webview> guest, even with the page's own focus; Control lets them through", async () => {
  const { app, close } = await launch({ isolateHome: true, settings: (h) => ({ mode: "host", port: 40000 + Math.floor(Math.random() * 20000), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as { __shatter?: { state?: unknown } }).__shatter?.state === "function");
    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    await addAndOpen(page, "KB", base);
    const view = page.getByTestId("web-view");
    await expect.poll(() => view.evaluate((el) => (el as unknown as { isLoading(): boolean }).isLoading()), { timeout: 10_000 }).toBe(false);
    await page.waitForTimeout(500);

    keys = 0;
    await page.keyboard.type("abc");
    for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
    await page.keyboard.type("def");
    await page.waitForTimeout(500);
    expect(keys).toBe(0);

    const bar = page.getByRole("toolbar", { name: "Session bar", exact: true });
    await bar.getByRole("button", { name: "Control", exact: true }).click();
    const box = (await view.boundingBox())!;
    await page.mouse.click(box.x + 60, box.y + 40);
    await page.keyboard.type("xy");
    await expect.poll(() => keys, { timeout: 5000 }).toBeGreaterThanOrEqual(2);

    await bar.getByRole("button", { name: "View only", exact: true }).click();
    const before = keys;
    await page.waitForTimeout(300);
    await page.keyboard.type("zzz");
    await page.waitForTimeout(500);
    expect(keys).toBe(before);
  } finally {
    await close();
  }
});
