import { expect, test, type Frame, type Page } from "@playwright/test";

// T7 review round 1 (Hrongar's own test, not an acceptance test): View only blocks the keyboard as well as the mouse.
// The test page grabs focus on load (like an HMI's autofocus) and counts key presses; in View only none may reach it,
// by typing, by Tab, or after a switch back from Control. A page that focuses itself again while View only is
// covered in e2e-electron/t7-keyboard.spec.ts: the browser build's <iframe> stand-in cannot stop that (inert does not
// reach a cross-origin frame); the desktop app drops the guest's keys in main (before-input-event).
const PAGE = `<!doctype html><title>kb page</title><body style="margin:0"><input id="i" style="position:fixed;left:20px;top:20px;width:200px;height:40px">
<script>window.keys=0;addEventListener("keydown",()=>window.keys++,true);onload=()=>document.getElementById("i").focus();</script></body>`;
const URL1 = "http://t7-kb.test/panel.html";

type W = { __shatter?: { state?: () => { sessions: { id: string }[] } }; __shatterFake?: { clipAdded?: unknown } };

const frame = (page: Page): Frame | undefined => page.frames().find((f) => f.url().startsWith("http://t7-kb.test/"));
const keys = (page: Page) => frame(page)!.evaluate(() => (window as unknown as { keys: number }).keys);

test.use({ viewport: { width: 1440, height: 900 } });

test("View only: no key reaches the page (Tab, the page's own focus, after Control); Control: keys reach it", async ({ page, context }) => {
  await context.route("http://t7-kb.test/**", (r) => r.fulfill({ contentType: "text/html", body: PAGE }));
  await page.goto("/?fake");
  await page.waitForFunction(() => typeof (window as unknown as W).__shatterFake?.clipAdded === "function");
  await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
  const region = page.getByRole("region", { name: "Shortcuts", exact: true });
  await region.getByRole("button", { name: "Add shortcut", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
  await dlg.getByRole("textbox", { name: "Label", exact: true }).fill("KB page");
  await dlg.getByRole("textbox", { name: "Target", exact: true }).fill(URL1);
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await region.getByRole("button", { name: "KB page", exact: true }).click();
  await expect.poll(() => !!frame(page)).toBe(true);
  await expect.poll(() => keys(page)).toBe(0);

  // View only: typing, tabbing through the window and the page focusing itself all leave the page at 0 keys.
  await page.keyboard.type("abc");
  for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
  await page.keyboard.type("def");
  expect(await keys(page)).toBe(0);
  expect(await page.evaluate(() => document.activeElement?.tagName.toLowerCase())).not.toBe("iframe");

  // Control: a click in the field, then keys reach the page.
  const bar = page.getByRole("toolbar", { name: "Session bar", exact: true });
  await bar.getByRole("button", { name: "Control", exact: true }).click();
  const box = (await frame(page)!.locator("#i").boundingBox())!;
  await page.mouse.click(box.x + 10, box.y + 10);
  await page.keyboard.type("xy");
  await expect.poll(() => keys(page)).toBe(2);

  // Back to View only: focus leaves the page and keys stop.
  await bar.getByRole("button", { name: "View only", exact: true }).click();
  await page.keyboard.type("zz");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
  await page.keyboard.type("zz");
  expect(await keys(page)).toBe(2);
});
