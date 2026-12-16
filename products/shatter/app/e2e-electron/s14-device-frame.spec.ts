import { expect, test, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { launch } from "./launch";

// S14 acceptance (Lydia, written before the code): the device frame on a real Electron <webview>
// (`xvfb-run -a pnpm e2e:electron --trace off -g s14`). The browser spec e2e/s14-device-frame.spec.ts stands in an iframe;
// this one proves the thing that ships: the guest page's own innerWidth / innerHeight. Contract: ../../tickets/S14-CONTRACT.md.
// A local test server stands in for an app (/hoard/ and /collide/); a web shortcut opens it (T7), as the S13 Open button does.

type Hooked = { __shatter?: { state?: () => { viewer: { mode: string; frame?: string } } } };
type Guest = { executeJavaScript(code: string): Promise<unknown>; isLoading(): boolean };
const freePort = () => 40000 + Math.floor(Math.random() * 20000);
const PAGE = `<!doctype html><title>s14 page</title><body style="margin:0"><p id="size"></p><script>const f=()=>{document.getElementById("size").textContent="w="+innerWidth+" h="+innerHeight};f();addEventListener("resize",f)</script></body>`;

let server: Server;
let base = "";
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(PAGE);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function addShortcut(page: Page, label: string, target: string) {
  const region = page.getByRole("region", { name: "Shortcuts", exact: true });
  await region.getByRole("button", { name: "Add shortcut", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Add shortcut", exact: true });
  await dlg.getByRole("textbox", { name: "Label", exact: true }).fill(label);
  await dlg.getByRole("combobox", { name: "Type", exact: true }).selectOption("web");
  await dlg.getByRole("textbox", { name: "Target", exact: true }).fill(target);
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
}
const openRow = (page: Page, label: string) =>
  page.getByRole("region", { name: "Shortcuts", exact: true }).getByRole("list", { name: "Shortcuts", exact: true }).getByRole("listitem").filter({ has: page.getByRole("button", { name: label, exact: true }) }).getByRole("button", { name: label, exact: true });
const bar = (page: Page) => page.getByRole("region", { name: "Viewing area", exact: true }).getByRole("toolbar", { name: "Session bar", exact: true });
const choice = (page: Page, name: "Phone" | "Tablet" | "Fit") => bar(page).getByRole("group", { name: "Device frame", exact: true }).getByRole("button", { name, exact: true });
const view = (page: Page) => page.getByTestId("web-view");
const js = <T,>(page: Page, code: string) => view(page).evaluate((el, c) => (el as unknown as Guest).executeJavaScript(c) as Promise<T>, code);
const loaded = (page: Page) => expect.poll(() => view(page).evaluate((el) => (el as unknown as Guest).isLoading()), { timeout: 10_000 }).toBe(false);
const guestSize = (page: Page) => js<{ w: number; h: number }>(page, "({ w: innerWidth, h: innerHeight })");
const near = (a: number, b: number, tol = 2) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tol);

test("a real <webview> in Phone frame reports innerWidth 412 (and 915), Tablet 834 × 1194, Fit fills the view", async () => {
  const { app, close } = await launch({ isolateHome: true, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    await addShortcut(page, "Hoard", `${base}/hoard/`);
    await openRow(page, "Hoard").click();
    expect(await view(page).evaluate((el) => el.tagName.toLowerCase())).toBe("webview");
    await loaded(page);
    const ground = page.getByTestId("web-ground");

    // Fit: the view is the area
    await expect(choice(page, "Fit")).toHaveAttribute("aria-pressed", "true");
    let g = (await ground.boundingBox())!;
    let v = (await view(page).boundingBox())!;
    near(v.width, g.width);
    near(v.height, g.height);
    near((await guestSize(page)).w, g.width);

    // Phone
    await choice(page, "Phone").click();
    await expect(page.getByTestId("web-frame")).toHaveAttribute("data-frame", "phone");
    await expect.poll(() => guestSize(page)).toEqual({ w: 412, h: 915 });
    expect(await js<string>(page, "document.getElementById('size').textContent")).toBe("w=412 h=915");
    expect(await page.evaluate(() => (window as unknown as Hooked).__shatter!.state!().viewer.frame)).toBe("phone");
    g = (await ground.boundingBox())!;
    v = (await view(page).boundingBox())!;
    expect(v.width).toBeLessThanOrEqual(g.width + 1);
    expect(v.height).toBeLessThanOrEqual(g.height + 1);
    expect(v.width).toBeLessThanOrEqual(413);
    near(v.x + v.width / 2, g.x + g.width / 2);
    near(v.y + v.height / 2, g.y + g.height / 2);
    expect(await view(page).evaluate((el) => ({ w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }))).toEqual({ w: 412, h: 915 });
    // View only still blocks the page inside the frame: the overlay is on top at the page's middle
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute("data-testid") ?? "", [v.x + v.width / 2, v.y + v.height / 2])).toBe("view-only-overlay");

    // Tablet
    await choice(page, "Tablet").click();
    await expect.poll(() => guestSize(page)).toEqual({ w: 834, h: 1194 });
    expect(await js<string>(page, "document.getElementById('size').textContent")).toBe("w=834 h=1194");

    // back to Fit
    await choice(page, "Fit").click();
    g = (await ground.boundingBox())!;
    await expect.poll(async () => Math.abs((await guestSize(page)).w - g.width)).toBeLessThanOrEqual(2);
    v = (await view(page).boundingBox())!;
    near(v.width, g.width);
    near(v.height, g.height);
  } finally {
    await close();
  }
});

test("the frame is remembered per app: after closing and reopening, and another app has its own", async () => {
  const { app, close } = await launch({ isolateHome: true, settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "sessions") }) });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
    await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
    await addShortcut(page, "Hoard", `${base}/hoard/`);
    await addShortcut(page, "Collide", `${base}/collide/`);
    await openRow(page, "Hoard").click();
    await loaded(page);
    await choice(page, "Phone").click();
    await expect.poll(() => guestSize(page)).toEqual({ w: 412, h: 915 });

    await bar(page).getByRole("button", { name: "Close view", exact: true }).click();
    await expect(view(page)).toHaveCount(0);
    await openRow(page, "Hoard").click();
    await loaded(page);
    await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => guestSize(page)).toEqual({ w: 412, h: 915 });

    await openRow(page, "Collide").click();
    await expect(choice(page, "Fit")).toHaveAttribute("aria-pressed", "true");
    await loaded(page);
    await choice(page, "Tablet").click();
    await expect.poll(() => guestSize(page)).toEqual({ w: 834, h: 1194 });
    await openRow(page, "Hoard").click();
    await expect(choice(page, "Phone")).toHaveAttribute("aria-pressed", "true");
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("shatter.frames") ?? "{}") as Record<string, string>);
    expect(stored).toEqual({ [`${base}/hoard`]: "phone", [`${base}/collide`]: "tablet" });
  } finally {
    await close();
  }
});
