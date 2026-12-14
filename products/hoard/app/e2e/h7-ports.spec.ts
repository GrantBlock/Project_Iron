import http from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { gotoTab, hoardState } from "./helpers";
import { FAKE_TOKEN, fakeLog, fakePost, openPaired, setConnection, checkConnection } from "./helpers/pair";
import { FAKE_PORT, addPort, isAllowedOrigin, portLog, portOrigin, portView, portsOf, removePort, rgb, setPortStatus } from "./helpers/ports";

// H7 acceptance (Lydia): S4 Ports and S4a Port view. Contract: TEST-CONTRACT.md "H7 test contract". Written before the code.
// Seed ports on the fake: port-1 "Dev server" [project-1] up, port-2 "Storybook" [project-1] down, port-3 hidden (not on phones).

async function openPortsTab(page: Page) {
  await openPaired(page);
  await gotoTab(page, "ports");
  await expect(page.getByTestId("screen-ports")).toBeVisible();
}
const row = (page: Page, id: string) => page.locator(`[data-testid="port-row"][data-port-id="${id}"]`);
const dot = (page: Page, id: string) => row(page, id).getByTestId("port-health");
async function openPort(page: Page, id: string) {
  await row(page, id).click();
  await expect(page.getByTestId("screen-port")).toBeVisible();
}
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("environment", () => {
  test("Chromium resolves <id>.ports.localhost to loopback (the port origins in these tests rely on it)", async ({ page }) => {
    const server = http.createServer((req, res) => res.end(`host:${req.headers.host}`));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as { port: number };
    try {
      await page.goto(`http://port-9.ports.localhost:${port}/`);
      await expect(page.locator("body")).toHaveText(`host:port-9.ports.localhost:${port}`);
    } finally {
      server.close();
    }
  });
});

test.describe("S4 Ports list", () => {
  test("groups ports by project with label, computer and a health dot; hidden ports stay hidden", async ({ page }) => {
    await openPortsTab(page);
    const g1 = page.locator('[data-testid="port-group"][data-project="[project-1]"]');
    await expect(g1).toBeVisible();
    await expect(g1.getByTestId("port-group-title")).toContainText("[project-1]");
    await expect(g1.getByTestId("port-row")).toHaveCount(2);
    await expect(g1.locator('[data-port-id="port-1"]')).toContainText("Dev server");
    await expect(g1.locator('[data-port-id="port-1"]').getByTestId("port-computer")).toContainText("[pc-1]");
    await expect(g1.locator('[data-port-id="port-2"]')).toContainText("Storybook");
    await expect(dot(page, "port-1")).toHaveAttribute("data-state", "up");
    await expect(dot(page, "port-2")).toHaveAttribute("data-state", "down");
    await expect(row(page, "port-3")).toHaveCount(0); // showOnPhones: false
    expect(await portsOf(page)).toEqual(expect.arrayContaining([{ id: "port-1", status: "up" }, { id: "port-2", status: "down" }]));
    expect((await portsOf(page)).some((p) => p.id === "port-3")).toBe(false);
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test("a port added on the fake (as Shatter) shows within 5 s in its own group; several projects group separately", async ({ page, request }) => {
    await openPortsTab(page);
    await addPort(request, { id: "port-new", label: "Agent preview", project: "[project-3]", nodeId: "pc-2", status: "unknown" });
    await addPort(request, { id: "port-new2", label: "Docs site", project: "[project-1]", nodeId: "pc-1", status: "up" });
    await expect(row(page, "port-new")).toBeVisible({ timeout: 5000 });
    await expect(row(page, "port-new2")).toBeVisible({ timeout: 5000 });
    const g3 = page.locator('[data-testid="port-group"][data-project="[project-3]"]');
    await expect(g3.getByTestId("port-row")).toHaveCount(1);
    await expect(g3.getByTestId("port-computer")).toContainText("[pc-2]");
    await expect(page.locator('[data-testid="port-group"][data-project="[project-1]"] [data-testid="port-row"]')).toHaveCount(3);
    await expect(dot(page, "port-new")).toHaveAttribute("data-state", "unknown");
    await expect.poll(async () => (await portsOf(page)).map((p) => p.id)).toEqual(expect.arrayContaining(["port-new", "port-new2"]));
  });

  test("a port added while the app is on another tab is there when the Ports tab opens", async ({ page, request }) => {
    await openPaired(page);
    await addPort(request, { id: "port-bg", label: "Background", project: "[project-4]" });
    await expect.poll(async () => (await portsOf(page)).some((p) => p.id === "port-bg"), { timeout: 5000 }).toBe(true);
    await gotoTab(page, "ports");
    await expect(row(page, "port-bg")).toBeVisible();
  });

  test("port.removed removes the row (and an emptied group); port.status changes the dot live; hidden ports never appear", async ({ page, request }) => {
    await openPortsTab(page);
    await addPort(request, { id: "port-x", label: "Temp", project: "[project-5]", status: "up" });
    await expect(row(page, "port-x")).toBeVisible({ timeout: 5000 });
    await expect(dot(page, "port-x")).toHaveAttribute("data-state", "up");
    await setPortStatus(request, "port-x", "down");
    await expect(dot(page, "port-x")).toHaveAttribute("data-state", "down", { timeout: 5000 });
    await expect.poll(async () => (await portsOf(page)).find((p) => p.id === "port-x")?.status, { timeout: 5000 }).toBe("down");
    await setPortStatus(request, "port-x", "up");
    await expect(dot(page, "port-x")).toHaveAttribute("data-state", "up", { timeout: 5000 });
    await removePort(request, "port-x");
    await expect(row(page, "port-x")).toHaveCount(0, { timeout: 5000 });
    await expect(page.locator('[data-testid="port-group"][data-project="[project-5]"]')).toHaveCount(0);
    await addPort(request, { id: "port-hidden", label: "Desktop only", project: "[project-1]", showOnPhones: false });
    await page.waitForTimeout(1500);
    await expect(row(page, "port-hidden")).toHaveCount(0);
  });

  test("health dots: down is red, up and unknown are not red, unknown is grey; up differs from down", async ({ page, request }) => {
    await openPortsTab(page);
    await addPort(request, { id: "port-unk", label: "Unknown one", project: "[project-1]", status: "unknown" });
    await expect(dot(page, "port-unk")).toBeVisible({ timeout: 5000 });
    const bg = async (id: string) => rgb(await dot(page, id).evaluate((el) => getComputedStyle(el).backgroundColor));
    const [dr, dg, db] = await bg("port-2");
    expect(dr, "down is red").toBeGreaterThan(150);
    expect(dg).toBeLessThan(110);
    expect(db).toBeLessThan(110);
    const [ur, ug, ub] = await bg("port-1");
    expect(ur > 150 && ug < 110 && ub < 110, "up is not red").toBe(false);
    const [kr, kg, kb] = await bg("port-unk");
    expect(Math.max(kr, kg, kb) - Math.min(kr, kg, kb), "unknown is grey").toBeLessThan(30);
  });

  test("Hoard has no create-port UI and never sends POST /ports", async ({ page }) => {
    await openPortsTab(page);
    for (const id of ["port-create", "port-add", "port-new", "add-port", "create-port"]) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /\b(add|new|create|register)\b.*port|port.*\b(add|new|create)\b/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /\b(add|new|create|register)\b.*port/i })).toHaveCount(0);
    await expect(page.getByRole("textbox")).toHaveCount(0);
    const posts = (await fakeLog(page.request)).filter((r) => r.method === "POST" && /\/api\/v1\/ports\/?(\?|$)/.test(r.url));
    expect(posts).toEqual([]);
  });

  test("rows are at least 44px high and reachable at this viewport", async ({ page }) => {
    await openPortsTab(page);
    for (const id of ["port-1", "port-2"]) {
      const box = await row(page, id).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  });
});

test.describe("S4a Port view", () => {
  test("POST /ports/{id}/open sets a short-lived cookie; the port origin refuses without an open and the device token is not needed", async ({ request }) => {
    await fakePost(request, "/__fake/reset");
    const before = await request.get(`${portOrigin("port-1")}/`);
    expect(before.status(), "no open yet: the proxy wants the per-device cookie").toBe(401);
    const res = await request.post("/api/v1/ports/port-1/open", { headers: { authorization: `Bearer ${FAKE_TOKEN}`, "idempotency-key": "h7-open-1" } });
    expect(res.status()).toBe(200);
    const setCookie = res.headers()["set-cookie"] ?? "";
    expect(setCookie).toMatch(/^netting_port=[A-Za-z0-9]+/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(Number(/Max-Age=(\d+)/i.exec(setCookie)?.[1] ?? "99999")).toBeLessThanOrEqual(600);
    expect((await res.json()).proxyUrl).toBe(`${portOrigin("port-1")}/`);
    const after = await request.get(`${portOrigin("port-1")}/`);
    expect(after.status()).toBe(200);
    expect(await after.text()).toContain("Test app port-1");
  });

  test("tap opens full screen: back bar (label, reload, Open in browser), a frame whose src is the proxyUrl, no tab bar", async ({ page }) => {
    await openPortsTab(page);
    const opens = () => fakeLog(page.request).then((l) => l.filter((r) => r.method === "POST" && r.url.endsWith("/api/v1/ports/port-1/open")));
    await openPort(page, "port-1");
    expect((await opens()).length).toBe(1);
    const frame = page.getByTestId("port-frame");
    await expect(frame).toHaveAttribute("src", `${portOrigin("port-1")}/`);
    expect(await frame.evaluate((el) => el.tagName)).toBe("IFRAME");
    await expect(page.frameLocator('[data-testid="port-frame"]').locator("#app-title")).toHaveText("Test app port-1", { timeout: 10_000 });
    await expect(page.getByTestId("port-title")).toContainText("Dev server");
    for (const id of ["port-back", "port-reload", "port-open-browser"]) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box!.height, `${id} tap target`).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByTestId("tab-bar")).toBeHidden();
    await expect(page.getByTestId("port-refused")).toHaveCount(0);
    const { width, height } = page.viewportSize()!;
    const fb = (await frame.boundingBox())!;
    expect(fb.width).toBeGreaterThanOrEqual(width - 1);
    expect(fb.height).toBeGreaterThanOrEqual(height - 90); // everything but the thin bar
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(await portView(page)).toMatchObject({ id: "port-1", status: "open" });
    expect((await hoardState(page)).tab).toBe("ports");
    // every request of the frame went to the port origin and carries Host <id>.ports.localhost
    const log = await portLog(page.request);
    expect(log.some((r) => r.host === `port-1.ports.localhost:${FAKE_PORT}` && r.method === "GET" && r.status === 200)).toBe(true);
  });

  test("a WebSocket echo works inside the frame", async ({ page }) => {
    await openPortsTab(page);
    await openPort(page, "port-1");
    const app = page.frameLocator('[data-testid="port-frame"]');
    await expect(app.locator("#ws-status")).toHaveText("open", { timeout: 10_000 });
    await app.locator("#ws-input").fill("hello hoard");
    await app.locator("#ws-send").click();
    await expect(app.locator("#ws-echo")).toHaveText("echo:hello hoard");
    expect((await portLog(page.request)).some((r) => r.ws && r.host === `port-1.ports.localhost:${FAKE_PORT}`)).toBe(true);
  });

  test("reload reloads the frame; back returns to the list; Open in browser opens the proxy URL in a new tab", async ({ page, context }) => {
    await openPortsTab(page);
    await openPort(page, "port-1");
    await expect(page.frameLocator('[data-testid="port-frame"]').locator("#app-title")).toBeVisible({ timeout: 10_000 });
    const gets = async () => (await portLog(page.request)).filter((r) => r.method === "GET" && new URL(r.url, "http://x").pathname === "/" && r.host.startsWith("port-1.")).length;
    const n0 = await gets();
    await page.getByTestId("port-reload").click();
    await expect.poll(gets).toBeGreaterThan(n0);

    const link = page.getByTestId("port-open-browser");
    await expect(link).toHaveAttribute("href", `${portOrigin("port-1")}/`);
    await expect(link).toHaveAttribute("target", "_blank");
    const popup = context.waitForEvent("page");
    await link.click();
    expect((await popup).url()).toBe(`${portOrigin("port-1")}/`);

    await page.getByTestId("port-back").click();
    await expect(page.getByTestId("screen-ports")).toBeVisible();
    await expect(page.getByTestId("port-frame")).toHaveCount(0);
    expect(await portView(page)).toBeNull();
    await expect(page.getByTestId("tab-bar")).toBeVisible();
    await expect(row(page, "port-1")).toBeVisible();
  });

  test("a port that goes down while open and a down port: the list dot is red; the proxy answers 502 for a down port", async ({ page, request }) => {
    await openPortsTab(page);
    await expect(dot(page, "port-2")).toHaveAttribute("data-state", "down");
    // the proxy side of a down port (the fake's "down port"): 502, after an open grant
    await request.post("/api/v1/ports/port-2/open", { headers: { authorization: `Bearer ${FAKE_TOKEN}`, "idempotency-key": "h7-open-2" } });
    expect((await request.get(`${portOrigin("port-2")}/`)).status()).toBe(502);
    await openPort(page, "port-1");
    await setPortStatus(request, "port-1", "down");
    await page.getByTestId("port-back").click();
    await expect(dot(page, "port-1")).toHaveAttribute("data-state", "down", { timeout: 5000 });
  });

  test("a frame-refusing app (X-Frame-Options DENY + CSP frame-ancestors 'none') offers Open in browser", async ({ page, request }) => {
    await openPortsTab(page);
    await addPort(request, { id: "port-ref", label: "Strict app", project: "[project-6]", app: "refuse" });
    await expect(row(page, "port-ref")).toBeVisible({ timeout: 5000 });
    await request.post("/api/v1/ports/port-ref/open", { headers: { authorization: `Bearer ${FAKE_TOKEN}`, "idempotency-key": "h7-open-ref" } });
    const direct = await request.get(`${portOrigin("port-ref")}/`);
    expect(direct.headers()["x-frame-options"]).toBe("DENY");
    expect(direct.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    await openPort(page, "port-ref");
    await expect(page.getByTestId("port-refused")).toBeVisible({ timeout: 10_000 }); // detection: load timeout <= 8 s (A) or a violation message
    const open = page.getByTestId("port-refused-open");
    await expect(open).toBeVisible();
    await expect(open).toHaveAttribute("href", `${portOrigin("port-ref")}/`);
    await expect(open).toHaveAttribute("target", "_blank");
    expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await portView(page)).toMatchObject({ id: "port-ref", status: "refused" });
    await page.getByTestId("port-back").click(); // the back bar stays usable
    await expect(page.getByTestId("screen-ports")).toBeVisible();
  });

  test("no Authorization header and no device token on any request to a port origin; Hoard's own storage has no port cookie", async ({ page }) => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    page.on("request", async (r) => {
      if (new URL(r.url()).hostname.endsWith(".ports.localhost")) seen.push({ url: r.url(), headers: await r.allHeaders() });
    });
    await openPortsTab(page);
    await openPort(page, "port-1");
    const app = page.frameLocator('[data-testid="port-frame"]');
    await expect(app.locator("#ws-status")).toHaveText("open", { timeout: 10_000 });
    await page.getByTestId("port-reload").click();
    await expect(app.locator("#ws-status")).toHaveText("open", { timeout: 10_000 });
    expect(seen.length).toBeGreaterThan(0);
    for (const r of seen) {
      expect(Object.keys(r.headers).map((h) => h.toLowerCase()), r.url).not.toContain("authorization");
      expect(JSON.stringify(r)).not.toContain(FAKE_TOKEN);
    }
    const log = await portLog(page.request);
    expect(log.length).toBeGreaterThan(0);
    for (const r of log) {
      expect(Object.keys(r.headers).map((h) => h.toLowerCase()), r.url).not.toContain("authorization");
      expect(JSON.stringify(r)).not.toContain(FAKE_TOKEN);
    }
    expect(await page.evaluate(() => document.cookie)).not.toContain(FAKE_TOKEN);
  });

  test("offline, a port cannot be opened: a message, no open request, the list stays", async ({ page, request }) => {
    await openPortsTab(page);
    await setConnection(request, "no-tailnet");
    await checkConnection(page);
    await expect.poll(async () => (await hoardState(page)).connection).toBe("no-tailnet");
    const before = (await fakeLog(request)).filter((r) => /\/ports\/[^/]+\/open$/.test(r.url)).length;
    await row(page, "port-1").click();
    await expect(page.getByTestId("port-offline-notice")).toBeVisible();
    await expect(page.getByTestId("port-offline-notice")).toContainText(/offline|connect/i);
    await expect(page.getByTestId("screen-port")).toHaveCount(0);
    expect(await portView(page)).toBeNull();
    await expect(row(page, "port-1")).toBeVisible(); // cached list
    await setConnection(request, "online");
    expect((await fakeLog(request)).filter((r) => /\/ports\/[^/]+\/open$/.test(r.url)).length).toBe(before);
  });
});

test.describe("network allowlist (SPEC Acceptance 3, extended for H7)", () => {
  test("the fake origin and <id>.ports.localhost origins only, with a frame, a WebSocket page and a refusing app", async ({ page, context, request, baseURL }) => {
    const seen: string[] = [];
    const rec = (u: string) => { if (!/^(data|blob|about):/.test(u)) seen.push(u); };
    context.on("request", (r) => rec(r.url()));
    page.on("request", (r) => rec(r.url()));
    await openPortsTab(page);
    await addPort(request, { id: "port-ref", label: "Strict app", project: "[project-6]", app: "refuse" });
    await openPort(page, "port-1");
    await expect(page.frameLocator('[data-testid="port-frame"]').locator("#ws-status")).toHaveText("open", { timeout: 10_000 });
    await page.getByTestId("port-back").click();
    await expect(row(page, "port-ref")).toBeVisible({ timeout: 5000 });
    await openPort(page, "port-ref");
    await expect(page.getByTestId("port-refused")).toBeVisible({ timeout: 10_000 });
    const origins = [...new Set(seen.map((u) => new URL(u).origin))];
    const foreign = origins.filter((o) => !isAllowedOrigin(o));
    expect(foreign, "requests outside the fake origin and *.ports.localhost").toEqual([]);
    expect(origins).toContain(new URL(baseURL!).origin);
    expect(origins).toContain(portOrigin("port-1"));
  });

  test("the allow rule itself: bare ports.localhost, other hosts and other ports are not allowed", () => {
    for (const bad of [`http://ports.localhost:${FAKE_PORT}`, `http://port-1.ports.localhost.evil.example:${FAKE_PORT}`, `http://example.com`, `http://port-1.ports.localhost:${FAKE_PORT + 1}`, `https://port-1.ports.localhost:${FAKE_PORT}`, `http://port-1.other.localhost:${FAKE_PORT}`]) {
      expect(isAllowedOrigin(bad), bad).toBe(false);
    }
    expect(isAllowedOrigin(`http://port-1.ports.localhost:${FAKE_PORT}`)).toBe(true);
    expect(isAllowedOrigin(`http://localhost:${FAKE_PORT}`)).toBe(true);
  });
});
