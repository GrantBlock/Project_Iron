import { expect, test, type Locator, type Page } from "@playwright/test";

// T3 acceptance (Lydia, written before the code): mesh VPN control, header status light and Nodes list in the
// browser build (`pnpm e2e`, Vite dev server).
//
// What the app must provide:
//
// 1. TEST-ONLY FAKE (the browser has no Tailscale and no window.shatter). Only when ALL of: dev build
//    (import.meta.env.DEV), no window.shatter (not Electron), and the page URL has the query `fakeVpn=1`, the shell
//    runs the real watcher (src/native/vpnWatcher.ts) over an in-page fake adapter and exposes
//      window.__shatterFake = { vpn: {
//        backend: string;               // read: "Stopped" | "Starting" | "Running" | "NeedsLogin"
//        connectDelayMs: number;        // default 1500; up() sets "Starting", waits this long, then sets "Running"
//        drop(): void;                  // backend → "Stopped" without the app asking (a dropped route)
//        set(p: { backend?: string }): void;
//      } }
//    Start: backend "Stopped"; Self pc-1 100.64.0.1; peers pc-2 100.64.0.2 online, pc-3 100.64.0.3 offline.
//    down() → "Stopped". Without the query (and in every production or Electron build) window.__shatterFake is
//    undefined and no fake code path runs.
//
// 2. HEADER STATUS LIGHT in the header strip (role banner): an element with role="status" and accessible name
//    "Mesh VPN" whose visible text is exactly one of "Off" | "Connecting" | "Connected" | "Dropped" | "Not installed"
//    (text, not colour alone; a coloured dot beside it is aria-hidden), and data-state = the hook's vpn.state.
//
// 3. LEFT PANEL (data-testid="sidebar"): a button named exactly "Connect" when off or not installed, and exactly
//    "Disconnect" when connecting, connected or dropped. Above Sessions (before and above the "Recent sessions"
//    label): a list with accessible name "Nodes" (e.g. <ul aria-label="Nodes">); one listitem per node (Self first,
//    then peers by name) whose text holds the node name and the word "online" or "offline" (may be visually hidden;
//    not colour alone). The list is in the page in every state (empty is fine while off).
//
// 4. HOOK (reference/HOOK.md, T3 section): __shatter.state().vpn =
//      { state: "off" | "connecting" | "connected" | "dropped" | "not-installed",
//        self: { name, address, online } | null, nodes: [{ name, address, online }] }   // nodes include Self
//
// 5. A drop shows "Dropped" within 5 s (the watcher polls every 2 s).

type Vpn = { state: string; self: { name: string; address: string; online: boolean } | null; nodes: { name: string; address: string; online: boolean }[] };
type W = {
  __shatter?: { state?: () => { vpn?: Vpn } };
  __shatterFake?: { vpn: { backend: string; connectDelayMs: number; drop(): void; set(p: { backend?: string }): void } };
};

const LABEL: Record<string, string> = { off: "Off", connecting: "Connecting", connected: "Connected", dropped: "Dropped", "not-installed": "Not installed" };
const NODES = [
  { name: "pc-1", address: "100.64.0.1", online: true },
  { name: "pc-2", address: "100.64.0.2", online: true },
  { name: "pc-3", address: "100.64.0.3", online: false },
];

async function open(page: Page, query = "?fakeVpn=1") {
  await page.goto(`/${query}`);
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
}
const vpn = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!().vpn);
const light = (page: Page) => page.getByRole("banner").getByRole("status", { name: "Mesh VPN" });
const sidebar = (page: Page) => page.getByTestId("sidebar");
const nodes = (page: Page) => sidebar(page).getByRole("list", { name: "Nodes" });

async function expectState(page: Page, state: keyof typeof LABEL, timeout = 5000) {
  await expect(light(page)).toHaveText(new RegExp(`^\\s*${LABEL[state]}\\s*$`), { timeout });
  await expect(light(page)).toHaveAttribute("data-state", state);
  await expect.poll(async () => (await vpn(page))?.state, { timeout }).toBe(state);
}

async function nodeRows(list: Locator) {
  const items = list.getByRole("listitem");
  const out: { text: string; online: boolean | null }[] = [];
  for (let i = 0; i < (await items.count()); i++) {
    const text = ((await items.nth(i).textContent()) ?? "").replace(/\s+/g, " ").trim();
    const on = /\bonline\b/i.test(text);
    const off = /\boffline\b/i.test(text);
    out.push({ text, online: on === off ? null : on });
  }
  return out;
}

test.describe("T3 mesh VPN (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the fake is test-only: no __shatterFake without ?fakeVpn=1", async ({ page }) => {
    await open(page, "");
    expect(await page.evaluate(() => typeof (window as unknown as W).__shatterFake)).toBe("undefined");
    await expect(light(page)).toBeVisible();
  });

  test("starts off: light says Off, button Connect, hook vpn.state off", async ({ page }) => {
    await open(page);
    await expect(light(page)).toBeVisible();
    await expectState(page, "off");
    await expect(sidebar(page).getByRole("button", { name: "Connect", exact: true })).toBeVisible();
    await expect(sidebar(page).getByRole("button", { name: "Disconnect", exact: true })).toHaveCount(0);
  });

  test("Connect → Connecting → Connected; Nodes lists 3 nodes with online/offline marks; hook matches", async ({ page }) => {
    await open(page);
    await expectState(page, "off");
    await sidebar(page).getByRole("button", { name: "Connect", exact: true }).click();
    await expectState(page, "connecting", 1400);
    await expect(sidebar(page).getByRole("button", { name: "Disconnect", exact: true })).toBeVisible();
    await expectState(page, "connected", 5000);

    const list = nodes(page);
    await expect(list).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(3);
    const rows = await nodeRows(list);
    expect(rows.map((r) => r.online)).toEqual([true, true, false]);
    NODES.forEach((n, i) => expect(rows[i].text).toContain(n.name));

    const v = await vpn(page);
    expect(v).toEqual({ state: "connected", self: NODES[0], nodes: NODES });
  });

  test("the Nodes list sits above Sessions in the left panel", async ({ page }) => {
    await open(page);
    const list = nodes(page);
    const sessions = sidebar(page).getByText("Recent sessions", { exact: true });
    await expect(list).toBeAttached();
    await expect(sessions).toBeVisible();
    const before = await list.evaluate((el, label) => !!(el.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING), await sessions.elementHandle());
    expect(before).toBe(true);
    await sidebar(page).getByRole("button", { name: "Connect", exact: true }).click();
    await expectState(page, "connected");
    const a = await list.boundingBox();
    const b = await sessions.boundingBox();
    expect(a && b && a.y + a.height <= b.y + 1).toBe(true);
  });

  test("a dropped route shows Dropped within 5 s; Disconnect → Off", async ({ page }) => {
    await open(page);
    await sidebar(page).getByRole("button", { name: "Connect", exact: true }).click();
    await expectState(page, "connected");
    await page.evaluate(() => (window as unknown as W).__shatterFake!.vpn.drop());
    const t0 = Date.now();
    await expectState(page, "dropped", 5000);
    expect(Date.now() - t0).toBeLessThanOrEqual(5000);
    await sidebar(page).getByRole("button", { name: "Disconnect", exact: true }).click();
    await expectState(page, "off");
    expect(await page.evaluate(() => (window as unknown as W).__shatterFake!.vpn.backend)).toBe("Stopped");
    await expect(sidebar(page).getByRole("button", { name: "Connect", exact: true })).toBeVisible();
  });

  test("Disconnect from connected → Off and the fake is Stopped", async ({ page }) => {
    await open(page);
    await sidebar(page).getByRole("button", { name: "Connect", exact: true }).click();
    await expectState(page, "connected");
    expect(await page.evaluate(() => (window as unknown as W).__shatterFake!.vpn.backend)).toBe("Running");
    await sidebar(page).getByRole("button", { name: "Disconnect", exact: true }).click();
    await expectState(page, "off");
    expect(await page.evaluate(() => (window as unknown as W).__shatterFake!.vpn.backend)).toBe("Stopped");
  });

  test("the hook is a fresh plain object each call", async ({ page }) => {
    await open(page);
    const same = await page.evaluate(() => {
      const h = (window as unknown as W).__shatter!.state!;
      const a = h().vpn!;
      a.state = "changed";
      a.nodes.push({ name: "x", address: "", online: false });
      const b = h().vpn!;
      return { state: b.state, n: b.nodes.length, proto: Object.getPrototypeOf(b) === Object.prototype };
    });
    expect(same).toEqual({ state: "off", n: (await vpn(page))!.nodes.length, proto: true });
  });
});

test.describe("T3 mesh VPN (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the header light shows the state as text on a phone", async ({ page }) => {
    await open(page);
    await expect(light(page)).toBeVisible();
    await expectState(page, "off");
    await page.evaluate(() => (window as unknown as W).__shatterFake!.vpn.set({ backend: "Running" }));
    await expectState(page, "connected", 5000);
    await expect(light(page)).toBeInViewport();
    await page.evaluate(() => (window as unknown as W).__shatterFake!.vpn.drop());
    await expectState(page, "dropped", 5000);
  });
});
