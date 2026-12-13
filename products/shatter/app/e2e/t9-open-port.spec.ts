import { expect, test, type Page } from "@playwright/test";
import { connect as tcpConnect } from "node:net";
import { createFakeRfb, type FakeRfb } from "../tests/fixtures/fake-rfb.mjs";

// T9 acceptance (Lydia, written before the app): Open port and New VNC session, in the browser build (`pnpm e2e`),
// desktop 1440 × 900 and phone 390 × 844. The real scan over sockets, the local test servers and the CLI are checked in
// e2e-electron/t9-open-port.spec.ts; the parsing and the scanner in src/native/ports/*.test.ts.
//
// HOW THE BROWSER TEST STANDS IN (A): a browser has no sockets, so the dev build with `?fake&fakeVpn=1` (never in a
// production build) fakes the mesh (T3: Self pc-1 100.64.0.1, pc-2 100.64.0.2 online, pc-3 100.64.0.3 offline) and the
// scan: the REAL scanner (src/native/ports/scanner.ts) runs over an in-page fake `net`, whose answers and log are
//   window.__shatterFake.ports = {
//     open: Record<string, number[]>;                 which ports answer, by node address (default: none)
//     set(open: Record<string, number[]>): void;      replace `open`; keys are node addresses, e.g. "100.64.0.2"
//     attempts: { address: string; port: number }[];  every connection the scanner tried, in order
//   }
// Both `?fake` and `?fakeVpn=1` may be on one page: their doors then share one window.__shatterFake object (A: each adds
// its fields, none replaces it). noVNC is answered as in T8 (page.routeWebSocket piped to tests/fixtures/fake-rfb.mjs); the
// web view is T7's iframe stand-in, whose `src` is the PortConnection's target.
//
// Grant's inputs are Settings fields (decision 2026-12-11): saved ports per node appear in Settings with a placeholder,
// textbox "Saved ports" (placeholder "[Saved ports]", card "Open port"), saved by the same Save as the other fields into
// localStorage["shatter.settings"].savedPorts (Record<node, number[]>), as `node:port` tokens separated by commas or spaces.
//
// What the app must provide (names are (A); the hook is in reference/HOOK.md, "Fields added in T9"):
//   - Left panel (data-testid="sidebar"): buttons "Open port" and "New VNC session" (enabled with a session in front, the
//     mesh connected). "Open port" opens dialog "Open port": textbox "Node and port", buttons "Open", "Save port", "Close",
//     and list "Port nodes" with one listitem per node of the mesh (Self first): the name, the word online/offline, and a
//     button "Scan <node>" (disabled when the node is offline or the mesh is not connected; never scans by itself, R8).
//     Under each node a list "Ports of <node>" of buttons named exactly "<node>:<port>": the saved ports (data-saved="true")
//     and the open ports a scan found (data-open="true"), ascending, no duplicates. A scan with no open port says
//     "No open ports". While scanning the dialog says "Scanning <node>".
//   - One click on a port button opens it (and closes the dialog); typed "<node>:<port>" + "Open" (or Enter) does the same. Bad
//     input or a host that is not a node of the mesh (R8 spirit, A) shows role="alert" (a bad node/port: its words; not a
//     node: it says so and mentions the tailnet); nothing opens.
//   - A PortConnection opens in the ACTIVE session's viewing area: kind "web" → T7's web view (data-testid="web-view",
//     src = target, View only); kind "vnc" → T8's vnc-view to target `node:port` (View only; Control stays a deliberate
//     switch). Opening the same node:port again reuses the connection (no duplicate in the hook). Ports 5900–5903 and
//     Settings → VNC ports are vnc; others web (src/native/ports/parse.ts).
//   - "New VNC session" opens dialog "New VNC session" with a list "VNC nodes": one button per node, named exactly the node
//     name (offline nodes disabled). ONE click on a node connects (vnc, port = first of Settings → VNC ports, else 5900 (A)).
//     So New VNC session = 2 clicks: the left panel button, then the node.
type PC = { node: string; port: number; kind: string; target: string };
type St = {
  activeSession: string | null;
  sessions: { id: string; name: string }[];
  vpn: { state: string };
  vnc: { state: string; target: string | null; viewOnly: boolean };
  viewer: { mode: string; shortcut: string | null };
  savedPorts: Record<string, number[]>;
  portConnections: PC[];
  openPort: { open: boolean; scanning: string | null; scanned: { node: string; ports: number[] }[] };
};
type W = {
  __shatter?: { state?: () => St };
  __shatterFake?: { ports: { open: Record<string, number[]>; set(o: Record<string, number[]>): void; attempts: { address: string; port: number }[] }; vpn: { drop(): void } };
  __clicks?: number;
};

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

async function open(page: Page) {
  await page.routeWebSocket(/\/vnc\?target=/, (ws) => {
    targets.push(new URL(ws.url()).searchParams.get("target") ?? "");
    const sock = tcpConnect(fakePort, "127.0.0.1");
    sock.on("data", (d) => ws.send(d));
    sock.on("close", () => ws.close());
    sock.on("error", () => ws.close());
    ws.onMessage((m) => sock.write(typeof m === "string" ? Buffer.from(m, "binary") : m));
    ws.onClose(() => sock.destroy());
  });
  await page.goto("/?fake&fakeVpn=1");
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function" && !!(window as unknown as W).__shatterFake?.ports);
}
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const attempts = (page: Page) => page.evaluate(() => (window as unknown as W).__shatterFake!.ports.attempts.map((a) => ({ ...a })));
const sidebar = (page: Page) => page.getByTestId("sidebar");
const sessionsAside = (page: Page) => page.getByRole("complementary", { name: "Sessions" });
const viewingArea = (page: Page) => page.getByRole("region", { name: "Viewing area", exact: true });
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const portNodes = (page: Page) => dialog(page, "Open port").getByRole("list", { name: "Port nodes", exact: true });
const nodeRow = (page: Page, node: string) => portNodes(page).getByRole("listitem").filter({ has: page.getByRole("button", { name: `Scan ${node}`, exact: true }) });
const portButtons = (page: Page, node: string) => dialog(page, "Open port").getByRole("list", { name: `Ports of ${node}`, exact: true }).getByRole("button");

async function showLeft(page: Page) {
  if (!(await sessionsAside(page).isVisible())) await page.getByRole("button", { name: "Show or hide left panel" }).click();
}
async function newSession(page: Page) {
  await showLeft(page);
  const before = (await state(page)).sessions.length;
  await sessionsAside(page).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(before + 1);
}
async function connectVpn(page: Page) {
  await showLeft(page);
  await sidebar(page).getByRole("button", { name: "Connect", exact: true }).click();
  await expect.poll(async () => (await state(page)).vpn.state, { timeout: 8000 }).toBe("connected");
}
async function ready(page: Page) {
  await open(page);
  await newSession(page);
  await connectVpn(page);
}
async function openDialog(page: Page) {
  await showLeft(page);
  await sidebar(page).getByRole("button", { name: "Open port", exact: true }).click();
  await expect(dialog(page, "Open port")).toBeVisible();
}
const setOpen = (page: Page, open: Record<string, number[]>) => page.evaluate((o) => (window as unknown as W).__shatterFake!.ports.set(o), open);
async function openSettings(page: Page) {
  await showLeft(page);
  await sessionsAside(page).getByRole("button", { name: "Settings" }).click();
}

test.describe("T9 Open port and New VNC session (desktop 1440 × 900)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the T9 hook fields start empty and the fake is test-only", async ({ page }) => {
    await open(page);
    const st = await state(page);
    expect(st.savedPorts).toEqual({});
    expect(st.portConnections).toEqual([]);
    expect(st.openPort).toEqual({ open: false, scanning: null, scanned: [] });
    expect(await attempts(page)).toEqual([]);
    await page.goto("/");
    await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
    expect(await page.evaluate(() => typeof (window as unknown as W).__shatterFake)).toBe("undefined");
  });

  test("Open port lists the 3 nodes; scanning shows each node's open ports (from the test servers) and nothing scans by itself", async ({ page }) => {
    await ready(page);
    await setOpen(page, { "100.64.0.1": [5900, 3000], "100.64.0.2": [5901, 8080, 443], "100.64.0.3": [80] });
    await openDialog(page);
    expect((await state(page)).openPort.open).toBe(true);
    await expect(portNodes(page).getByRole("listitem")).toHaveCount(3);
    const rows = portNodes(page).getByRole("listitem");
    await expect(rows.nth(0)).toContainText("pc-1");
    await expect(rows.nth(1)).toContainText("pc-2");
    await expect(rows.nth(2)).toContainText("pc-3");
    await expect(rows.nth(2)).toContainText(/offline/i);
    await expect(rows.nth(1)).toContainText(/online/i);
    // R8: opening the dialog, waiting and listing scanned nothing.
    await page.waitForTimeout(1500);
    expect(await attempts(page)).toEqual([]);
    await expect(portButtons(page, "pc-2")).toHaveCount(0);

    // Scan on request: only that node's address, each common port once.
    await nodeRow(page, "pc-2").getByRole("button", { name: "Scan pc-2", exact: true }).click();
    await expect(portButtons(page, "pc-2")).toHaveCount(3, { timeout: 10_000 });
    const pc2 = await portButtons(page, "pc-2").evaluateAll((els) => els.map((e) => (e.textContent ?? "").match(/pc-2:\d+/)?.[0]));
    expect(pc2).toEqual(["pc-2:443", "pc-2:5901", "pc-2:8080"]);
    const a = await attempts(page);
    expect(new Set(a.map((x) => x.address))).toEqual(new Set(["100.64.0.2"]));
    expect(a.map((x) => x.port).sort((x, y) => x - y)).toEqual([80, 443, 3000, 5173, 5900, 5901, 5902, 5903, 8080, 8088]);

    await nodeRow(page, "pc-1").getByRole("button", { name: "Scan pc-1", exact: true }).click();
    await expect(portButtons(page, "pc-1")).toHaveCount(2, { timeout: 10_000 });
    const names = await portButtons(page, "pc-1").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    expect(names.map((n) => n.match(/pc-1:\d+/)?.[0])).toEqual(["pc-1:3000", "pc-1:5900"]);
    const st = await state(page);
    expect(st.openPort.scanning).toBeNull();
    expect(st.openPort.scanned).toEqual([{ node: "pc-2", ports: [443, 5901, 8080] }, { node: "pc-1", ports: [3000, 5900] }]);
    expect(new Set((await attempts(page)).map((x) => x.address))).toEqual(new Set(["100.64.0.1", "100.64.0.2"]));
  });

  test("an offline node cannot be scanned, and nothing can be scanned while the mesh is off (R8)", async ({ page }) => {
    await open(page);
    await newSession(page);
    await openDialog(page);
    // Mesh off: no Scan button is enabled (the list may even be empty).
    expect(await portNodes(page).getByRole("button", { name: /^Scan /, disabled: false }).count()).toBe(0);
    await dialog(page, "Open port").getByRole("button", { name: "Close", exact: true }).click();
    await connectVpn(page);
    await openDialog(page);
    await expect(nodeRow(page, "pc-3").getByRole("button", { name: "Scan pc-3", exact: true })).toBeDisabled();
    await expect(nodeRow(page, "pc-2").getByRole("button", { name: "Scan pc-2", exact: true })).toBeEnabled();
    expect(await attempts(page)).toEqual([]);
  });

  test("a scan finding nothing says so; a second scan replaces the first result, no duplicates", async ({ page }) => {
    await ready(page);
    await setOpen(page, {});
    await openDialog(page);
    await nodeRow(page, "pc-2").getByRole("button", { name: "Scan pc-2", exact: true }).click();
    await expect(nodeRow(page, "pc-2")).toContainText("No open ports", { timeout: 10_000 });
    await setOpen(page, { "100.64.0.2": [8088] });
    await nodeRow(page, "pc-2").getByRole("button", { name: "Scan pc-2", exact: true }).click();
    await expect(portButtons(page, "pc-2")).toHaveCount(1, { timeout: 10_000 });
    await expect(nodeRow(page, "pc-2")).not.toContainText("No open ports");
    expect((await state(page)).openPort.scanned).toEqual([{ node: "pc-2", ports: [8088] }]);
  });

  test("one click on a scanned web port opens it in the active session's web view (T7)", async ({ page }) => {
    await ready(page);
    await setOpen(page, { "100.64.0.2": [8080] });
    await openDialog(page);
    await nodeRow(page, "pc-2").getByRole("button", { name: "Scan pc-2", exact: true }).click();
    await portButtons(page, "pc-2").first().click();
    await expect(dialog(page, "Open port")).toHaveCount(0);
    await expect(viewingArea(page).getByTestId("web-view")).toHaveAttribute("src", "http://pc-2:8080");
    const st = await state(page);
    expect(st.portConnections).toEqual([{ node: "pc-2", port: 8080, kind: "web", target: "http://pc-2:8080" }]);
    expect(st.viewer.mode).toBe("view-only");
    await expect(viewingArea(page).getByTestId("view-only-overlay")).toBeVisible();
  });

  test("a typed node:port opens a vnc port in the VNC view (T8) and the same port again reuses the connection", async ({ page }) => {
    await ready(page);
    await openDialog(page);
    const input = dialog(page, "Open port").getByRole("textbox", { name: "Node and port", exact: true });
    await input.fill("pc-2:5901");
    await dialog(page, "Open port").getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.getByTestId("vnc-view")).toBeVisible();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    let st = await state(page);
    expect(st.vnc).toMatchObject({ target: "pc-2:5901", viewOnly: true });
    expect(st.viewer.mode).toBe("view-only");
    expect(st.portConnections).toEqual([{ node: "pc-2", port: 5901, kind: "vnc", target: "pc-2:5901" }]);
    expect(targets).toEqual(["pc-2:5901"]);
    await expect(viewingArea(page).getByRole("button", { name: "Control", exact: true })).toHaveAttribute("aria-pressed", "false");

    await openDialog(page);
    await dialog(page, "Open port").getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2:5901");
    await page.keyboard.press("Enter");
    await expect(dialog(page, "Open port")).toHaveCount(0);
    st = await state(page);
    expect(st.portConnections).toHaveLength(1);
  });

  test("bad input and a host that is not a node show an alert and open nothing", async ({ page }) => {
    await ready(page);
    await openDialog(page);
    const dlg = dialog(page, "Open port");
    const input = dlg.getByRole("textbox", { name: "Node and port", exact: true });
    const cases: [string, RegExp][] = [
      ["pc-2", /port/i],
      ["pc-2:0", /port/i],
      ["pc-2:70000", /port/i],
      ["pc-2:abc", /port/i],
      [":8080", /node/i],
      ["pc 2:80", /node/i],
      ["example.com:80", /tailnet|node/i],
      ["192.168.1.5:80", /tailnet|node/i],
    ];
    for (const [text, re] of cases) {
      await input.fill(text);
      await dlg.getByRole("button", { name: "Open", exact: true }).click();
      await expect(dlg.getByRole("alert"), text).toContainText(re);
      await expect(dlg, text).toBeVisible();
    }
    const st = await state(page);
    expect(st.portConnections).toEqual([]);
    expect(await attempts(page)).toEqual([]);
    await expect(page.getByTestId("web-view")).toHaveCount(0);
    await expect(page.getByTestId("vnc-view")).toHaveCount(0);
  });

  test("a node's address works as the node", async ({ page }) => {
    await ready(page);
    await openDialog(page);
    await dialog(page, "Open port").getByRole("textbox", { name: "Node and port", exact: true }).fill("100.64.0.2:3000");
    await dialog(page, "Open port").getByRole("button", { name: "Open", exact: true }).click();
    await expect(viewingArea(page).getByTestId("web-view")).toHaveAttribute("src", /^http:\/\/(100\.64\.0\.2|pc-2):3000$/);
    expect((await state(page)).portConnections).toHaveLength(1);
  });

  test("saved ports per node: Save port keeps a typed port, it is listed before any scan, in Settings and after a reload", async ({ page }) => {
    await ready(page);
    await openDialog(page);
    const dlg = dialog(page, "Open port");
    await dlg.getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2:8080");
    await dlg.getByRole("button", { name: "Save port", exact: true }).click();
    await dlg.getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2:5900");
    await dlg.getByRole("button", { name: "Save port", exact: true }).click();
    await dlg.getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-3:80");
    await dlg.getByRole("button", { name: "Save port", exact: true }).click();
    // Saving twice keeps one copy.
    await dlg.getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2:8080");
    await dlg.getByRole("button", { name: "Save port", exact: true }).click();
    expect((await state(page)).savedPorts).toEqual({ "pc-2": [8080, 5900], "pc-3": [80] });
    await expect(portButtons(page, "pc-2")).toHaveCount(2);
    for (const b of await portButtons(page, "pc-2").all()) await expect(b).toHaveAttribute("data-saved", "true");
    expect(await attempts(page)).toEqual([]);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("shatter.settings") ?? "{}") as { savedPorts?: unknown });
    expect(stored.savedPorts).toEqual({ "pc-2": [8080, 5900], "pc-3": [80] });

    // A bad token is not saved.
    await dlg.getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2:99999");
    await dlg.getByRole("button", { name: "Save port", exact: true }).click();
    await expect(dlg.getByRole("alert")).toContainText(/port/i);
    expect((await state(page)).savedPorts).toEqual({ "pc-2": [8080, 5900], "pc-3": [80] });
    await dlg.getByRole("button", { name: "Close", exact: true }).click();

    await openSettings(page);
    await expect(page.getByRole("textbox", { name: "Saved ports", exact: true })).toHaveValue("pc-2:8080, pc-2:5900, pc-3:80");

    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
    expect((await state(page)).savedPorts).toEqual({ "pc-2": [8080, 5900], "pc-3": [80] });
  });

  test("a saved port opens in one click and keeps both a saved and a found mark when a scan finds it too", async ({ page }) => {
    await ready(page);
    await openDialog(page);
    const dlg = dialog(page, "Open port");
    await dlg.getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2:8088");
    await dlg.getByRole("button", { name: "Save port", exact: true }).click();
    await setOpen(page, { "100.64.0.2": [8088, 80] });
    await nodeRow(page, "pc-2").getByRole("button", { name: "Scan pc-2", exact: true }).click();
    await expect(portButtons(page, "pc-2")).toHaveCount(2, { timeout: 10_000 });
    const both = dlg.getByRole("button", { name: /pc-2:8088/ });
    await expect(both).toHaveCount(1);
    await expect(both).toHaveAttribute("data-saved", "true");
    await expect(both).toHaveAttribute("data-open", "true");
    await both.click();
    await expect(viewingArea(page).getByTestId("web-view")).toHaveAttribute("src", "http://pc-2:8088");
  });

  test("Settings: Saved ports has a placeholder, validates, saves with Save and feeds the dialog", async ({ page }) => {
    await ready(page);
    await openSettings(page);
    const field = page.getByRole("textbox", { name: "Saved ports", exact: true });
    await expect(field).toBeVisible();
    await expect(field).toHaveAttribute("placeholder", "[Saved ports]");
    await expect(field).toHaveValue("");
    const save = page.getByRole("button", { name: "Save", exact: true }).first();
    await field.fill("pc-2:80x");
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: /port/i }).first()).toBeVisible();
    expect(await page.evaluate(() => (JSON.parse(localStorage.getItem("shatter.settings") ?? "{}") as { savedPorts?: unknown }).savedPorts ?? null)).toBeNull();
    await field.fill("pc-2:5900, pc-3:80 pc-2:8080");
    await save.click();
    await expect.poll(async () => (await state(page)).savedPorts).toEqual({ "pc-2": [5900, 8080], "pc-3": [80] });
    await openDialog(page);
    await expect(portButtons(page, "pc-2")).toHaveCount(2);
    await expect(portButtons(page, "pc-3")).toHaveCount(1);
  });

  test("Open port needs a session in front", async ({ page }) => {
    await open(page);
    await connectVpn(page);
    await showLeft(page);
    await expect(sidebar(page).getByRole("button", { name: "Open port", exact: true })).toBeDisabled();
    await expect(sidebar(page).getByRole("button", { name: "New VNC session", exact: true })).toBeDisabled();
  });

  test("New VNC session is 2 clicks: the left panel button, then the node", async ({ page }) => {
    await ready(page);
    await showLeft(page);
    await page.evaluate(() => {
      const w = window as unknown as W;
      w.__clicks = 0;
      document.addEventListener("click", (e) => void (e.isTrusted && w.__clicks!++), true);
    });
    await sidebar(page).getByRole("button", { name: "New VNC session", exact: true }).click();
    const dlg = dialog(page, "New VNC session");
    await expect(dlg).toBeVisible();
    const list = dlg.getByRole("list", { name: "VNC nodes", exact: true });
    await expect(list.getByRole("button")).toHaveCount(3);
    await expect(list.getByRole("button", { name: "pc-3", exact: true })).toBeDisabled();
    await list.getByRole("button", { name: "pc-2", exact: true }).click();
    await expect(page.getByTestId("vnc-view")).toBeVisible();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    expect(await page.evaluate(() => (window as unknown as W).__clicks)).toBe(2);
    await expect(dlg).toHaveCount(0);
    const st = await state(page);
    expect(st.vnc).toMatchObject({ target: "pc-2:5900", viewOnly: true });
    expect(st.portConnections).toEqual([{ node: "pc-2", port: 5900, kind: "vnc", target: "pc-2:5900" }]);
    expect(targets).toEqual(["pc-2:5900"]);
    expect(await attempts(page)).toEqual([]);
  });

  test("New VNC session uses the first of Settings → VNC ports (T8)", async ({ page }) => {
    await ready(page);
    await openSettings(page);
    await page.getByRole("textbox", { name: "VNC ports", exact: true }).fill("5902, 5900");
    await page.getByRole("button", { name: "Save", exact: true }).first().click();
    await sidebar(page).getByRole("button", { name: "New VNC session", exact: true }).click();
    await dialog(page, "New VNC session").getByRole("list", { name: "VNC nodes", exact: true }).getByRole("button", { name: "pc-1", exact: true }).click();
    await expect.poll(async () => (await state(page)).vnc.target, { timeout: 10_000 }).toBe("pc-1:5902");
    expect(targets).toEqual(["pc-1:5902"]);
  });

  test("the VNC session lives in the active session only", async ({ page }) => {
    await ready(page);
    await openDialog(page);
    await dialog(page, "Open port").getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2:8080");
    await dialog(page, "Open port").getByRole("button", { name: "Open", exact: true }).click();
    await expect.poll(async () => (await state(page)).portConnections.length).toBe(1);
    await newSession(page);
    expect((await state(page)).portConnections).toEqual([]);
    await expect(page.getByTestId("web-view")).toHaveCount(0);
  });
});

test.describe("T9 Open port and New VNC session (phone 390 × 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the dialogs fit the screen and a typed port opens", async ({ page }) => {
    await ready(page);
    await openDialog(page);
    const box = (await dialog(page, "Open port").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await dialog(page, "Open port").getByRole("textbox", { name: "Node and port", exact: true }).fill("pc-2:8080");
    await dialog(page, "Open port").getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.getByTestId("web-view")).toHaveAttribute("src", "http://pc-2:8080");
  });

  test("New VNC session works on a phone: panel button, node", async ({ page }) => {
    await ready(page);
    await showLeft(page);
    await sidebar(page).getByRole("button", { name: "New VNC session", exact: true }).click();
    const dlg = dialog(page, "New VNC session");
    const box = (await dlg.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    await dlg.getByRole("button", { name: "pc-2", exact: true }).click();
    await expect.poll(async () => (await state(page)).vnc.state, { timeout: 10_000 }).toBe("connected");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});
