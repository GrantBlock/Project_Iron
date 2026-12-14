import { expect, test } from "@playwright/test";
import { hoardState, openApp, tid } from "./helpers";
import { FAKE_TOKEN, PHONE_NAME, fakeLog, fakePost, idbDump, idbSeed, kvEntries, mintCode, openPaired, pairViaUi, resetFake, revokeOnFake, checkConnection, setConnection } from "./helpers/pair";

// H3 acceptance: S0 Pair, revoke and the token rules. Selectors and fake controls: TEST-CONTRACT.md "H3 test contract".
// One fake is shared by every spec, so these tests reset it first and last.

test.beforeEach(async ({ request }) => resetFake(request));
test.afterEach(async ({ request }) => resetFake(request));

const pairRequests = async (request: import("@playwright/test").APIRequestContext) =>
  (await fakeLog(request)).filter((r) => r.method === "POST" && r.url.startsWith("/api/v1/devices/pair"));

async function toCodeStep(page: import("@playwright/test").Page) {
  await openApp(page);
  for (let i = 0; i < 4 && (await tid(page, "pair-step-3").getAttribute("data-state")) !== "current"; i++) {
    await tid(page, "pair-primary").click();
    await page.waitForTimeout(150);
  }
  await expect(tid(page, "pair-step-3")).toHaveAttribute("data-state", "current");
}

test.describe("S0 first launch", () => {
  test("the app does not start paired: S0 shows, no shell, no API request, state says unpaired", async ({ page, request }) => {
    await openApp(page);
    await expect(tid(page, "screen-pair")).toBeVisible();
    await expect(tid(page, "tab-bar")).toHaveCount(0);
    await expect(tid(page, "mobile-header")).toHaveCount(0);
    const s = await hoardState(page);
    expect(s.paired).toBe(false);
    expect(s.deviceName).toBeNull();
    expect(s.connection).toBe("unknown");
    await page.waitForTimeout(500);
    expect((await fakeLog(request)).filter((r) => r.url.startsWith("/api/")), "no /api request before the user acts").toEqual([]);
  });

  test("S0 shows 4 step rows in order, step 1 current, a primary button, and fits the viewport", async ({ page }) => {
    await openApp(page);
    const titles = [/tailscale/i, /(netting )?ca|certificate/i, /pairing code|scan/i, /name this phone|name/i];
    for (let n = 1; n <= 4; n++) {
      const row = tid(page, `pair-step-${n}`);
      await expect(row).toBeVisible();
      await expect(row).toContainText(titles[n - 1]);
      await expect(row).toHaveAttribute("data-state", n === 1 ? "current" : "todo");
    }
    const ys = [];
    for (let n = 1; n <= 4; n++) ys.push((await tid(page, `pair-step-${n}`).boundingBox())!.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    const btn = tid(page, "pair-primary");
    await expect(btn).toBeVisible();
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const noScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth);
    expect(noScroll, "no horizontal scroll on S0").toBe(true);
    await expect(tid(page, "pair-code-input")).toHaveCount(0); // inputs belong to their own step
  });

  test("S0 is shown for any route while unpaired (deep link to settings)", async ({ page }) => {
    await openApp(page, "/hoard/settings");
    await expect(tid(page, "screen-pair")).toBeVisible();
    await expect(tid(page, "screen-settings")).toHaveCount(0);
  });

  test("pair from a typed QR payload in 6 user steps or fewer, land on Home with status Online", async ({ page, request }) => {
    const { steps, code } = await openPaired(page);
    expect(steps).toBeLessThanOrEqual(6);
    expect(steps).toBeGreaterThanOrEqual(3); // sanity: the helper really acted
    await expect(tid(page, "screen-home")).toBeVisible();
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "online");
    const s = await hoardState(page);
    expect(s).toMatchObject({ paired: true, connection: "online", deviceName: PHONE_NAME, tab: "home" });
    await expect(tid(page, "screen-pair")).toHaveCount(0);
    // trust check hit /health before pairing; the pair call carried the typed code and the name; exactly one pair call
    const log = await fakeLog(request);
    const iHealth = log.findIndex((r) => r.url.startsWith("/api/v1/health"));
    const pairs = await pairRequests(request);
    expect(iHealth).toBeGreaterThanOrEqual(0);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].status).toBe(201);
    expect(pairs[0].headers["idempotency-key"], "POST needs an Idempotency-Key").toBeTruthy();
    expect(log.findIndex((r) => r.url.startsWith("/api/v1/devices/pair"))).toBeGreaterThan(iHealth);
    expect(code).toBeTruthy();
  });

  test("pairing survives a reload: still paired, Home, Online", async ({ page }) => {
    await openPaired(page);
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __hoard?: unknown }).__hoard !== "undefined");
    await expect(tid(page, "screen-home")).toBeVisible();
    await expect.poll(async () => (await hoardState(page)).connection).toBe("online");
    expect((await hoardState(page)).deviceName).toBe(PHONE_NAME);
  });

  test("an unreadable payload shows an error, stays on S0 step 3 and sends no pair request", async ({ page, request }) => {
    await openApp(page);
    await toCodeStep(page);
    await expect(tid(page, "pair-step-3")).toHaveAttribute("data-state", "current");
    for (const bad of ["not-a-pairing-code", "hoard-pair:v2:http://localhost:4318:PAIR-0001", "hoard-pair:v1:ftp://x:CODE", "hoard-pair:v1:http://localhost:4318:"]) {
      await tid(page, "pair-code-input").fill(bad);
      await tid(page, "pair-primary").click();
      await expect(tid(page, "pair-error"), bad).toBeVisible();
      await expect(tid(page, "pair-step-3")).toHaveAttribute("data-state", /current|error/);
      expect((await hoardState(page)).paired).toBe(false);
    }
    expect(await pairRequests(request)).toEqual([]);
  });
});

test.describe("S0 error paths", () => {
  test("an expired code shows an error and stays on S0, unpaired", async ({ page, request }) => {
    const m = await mintCode(request, { ttlS: -1 });
    await openApp(page);
    await expect(tid(page, "screen-pair")).toBeVisible();
    await pairViaUi(page, m.payload).then(
      () => { throw new Error("pairing with an expired code must not succeed"); },
      () => undefined,
    );
    await expect(tid(page, "pair-error")).toBeVisible();
    await expect(tid(page, "screen-pair")).toBeVisible();
    expect((await hoardState(page)).paired).toBe(false);
    expect(await kvEntries(page)).toEqual([]);
  });

  test("a reused code shows an error and stays on S0, unpaired", async ({ page, request }) => {
    const m = await mintCode(request);
    const used = await request.post("/api/v1/devices/pair", { data: { code: m.code, name: "[phone-8]" }, headers: { "idempotency-key": "h3-reuse-1" } });
    expect(used.status()).toBe(201); // someone else paired first
    await openApp(page);
    await pairViaUi(page, m.payload).then(
      () => { throw new Error("pairing with a used code must not succeed"); },
      () => undefined,
    );
    await expect(tid(page, "pair-error")).toBeVisible();
    await expect(tid(page, "screen-pair")).toBeVisible();
    expect((await hoardState(page)).paired).toBe(false);
  });

  test("after an error a fresh code on the same screen works", async ({ page, request }) => {
    const bad = await mintCode(request, { ttlS: -1 });
    await toCodeStep(page);
    await tid(page, "pair-code-input").fill(bad.payload);
    await tid(page, "pair-primary").click();
    await expect(tid(page, "pair-error")).toBeVisible();
    const good = await mintCode(request);
    await pairViaUi(page, good.payload);
    await expect(tid(page, "screen-home")).toBeVisible();
  });

  test("401 on pairing is never retried", async ({ page, request }) => {
    const m = await mintCode(request);
    await fakePost(request, "/__fake/fail", { match: "POST /api/v1/devices/pair", status: 401, times: 10 });
    await toCodeStep(page);
    await tid(page, "pair-code-input").fill(m.payload);
    await tid(page, "pair-primary").click();
    const name = tid(page, "pair-name-input");
    if (await name.isVisible().catch(() => false)) {
      await name.fill(PHONE_NAME);
      await tid(page, "pair-primary").click();
    }
    await expect(tid(page, "pair-error")).toBeVisible();
    await page.waitForTimeout(4000); // longer than the first backoff step (1 s) and its jitter
    expect(await pairRequests(request), "exactly one pair request, never retried").toHaveLength(1);
    expect((await hoardState(page)).paired).toBe(false);
  });

  test("CA not trusted: step 2 fails and shows the iOS and Android instructions; fixing it moves on", async ({ page, request }) => {
    await setConnection(request, "ca-untrusted");
    await openApp(page);
    await tid(page, "pair-primary").click(); // step 1: I've joined the tailnet
    await expect(tid(page, "pair-step-2")).toHaveAttribute("data-state", "current");
    await tid(page, "pair-primary").click(); // step 2: Check certificate
    await expect(tid(page, "pair-step-2")).toHaveAttribute("data-state", "error");
    await expect(tid(page, "screen-pair")).toBeVisible();
    const help = tid(page, "pair-ca-help");
    await expect(help).toBeVisible();
    const ios = tid(page, "pair-ca-ios");
    const android = tid(page, "pair-ca-android");
    await expect(ios).toBeVisible();
    await expect(android).toBeVisible();
    await expect(ios).toContainText(/iOS/);
    await expect(ios).toContainText(/full trust/i);
    await expect(android).toContainText(/Android/);
    await expect(android).toContainText(/(user|CA) certificate/i);
    await expect(tid(page, "pair-error")).toBeVisible();
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "ca-untrusted");
    expect((await hoardState(page)).connection).toBe("ca-untrusted");
    expect((await hoardState(page)).paired).toBe(false);
    expect(await pairRequests(request)).toEqual([]);
    // user installs the CA; "Check certificate" again
    await setConnection(request, "online");
    await tid(page, "pair-primary").click();
    await expect(tid(page, "pair-step-2")).toHaveAttribute("data-state", "done");
    await expect(tid(page, "pair-step-3")).toHaveAttribute("data-state", "current");
    await expect(tid(page, "pair-ca-help")).toHaveCount(0);
  });
});

test.describe("revoke and wipe", () => {
  test("revoke on the fake, next request: token, cache and outbox wiped, S0 shown", async ({ page, request }) => {
    await openPaired(page);
    await idbSeed(page, "h3-seed/cache", { stand: "in for a cache entry" });
    await idbSeed(page, "h3-seed/outbox", { stand: "in for an outbox item" });
    const before = await idbDump(page);
    const flat = JSON.stringify(before);
    expect(flat, "the device token is stored in IndexedDB (not localStorage)").toContain(FAKE_TOKEN);
    expect((await kvEntries(page)).length).toBeGreaterThanOrEqual(3);

    await revokeOnFake(request);
    await checkConnection(page); // "next request" (hook documented in the contract)
    await expect(tid(page, "screen-pair")).toBeVisible();
    await expect(tid(page, "tab-bar")).toHaveCount(0);
    const s = await hoardState(page);
    expect(s).toMatchObject({ paired: false, deviceName: null, connection: "revoked" });
    expect((s.outbox as { pending: number }).pending).toBe(0);
    await expect(tid(page, "pair-notice")).toBeVisible();
    await expect(tid(page, "status-dot")).toHaveAttribute("data-state", "revoked");
    expect(await kvEntries(page), "the whole kv store is empty").toEqual([]);
    expect(JSON.stringify(await idbDump(page))).not.toContain(FAKE_TOKEN);
    // a second request must not be sent with the dead token again (fail2ban: never retry a 401)
    const authBefore = (await (await request.get("/__fake/auth")).json()).failures;
    await page.waitForTimeout(2500);
    const authAfter = (await (await request.get("/__fake/auth")).json()).failures;
    expect(authAfter - authBefore, "no further 401s after the wipe").toBe(0);
  });

  test("a revoked phone can pair again with a new code", async ({ page, request }) => {
    await openPaired(page);
    await revokeOnFake(request);
    await checkConnection(page);
    await expect(tid(page, "screen-pair")).toBeVisible();
    await fakePost(request, "/__fake/reset"); // the dashboard issued a fresh device
    const m = await mintCode(request);
    await pairViaUi(page, m.payload, "[phone-7]");
    await expect(tid(page, "screen-home")).toBeVisible();
    expect((await hoardState(page)).deviceName).toBe("[phone-7]");
  });
});

test.describe("the token stays out of sight", () => {
  test("never in the URL, the DOM, localStorage, sessionStorage, console, or any request URL; stored in IndexedDB", async ({ page }) => {
    const urls: string[] = [];
    const logs: string[] = [];
    page.on("request", (r) => urls.push(r.url()));
    page.on("console", (m) => logs.push(m.text()));
    await openPaired(page);
    await page.getByTestId("avatar-button").click();
    await expect(tid(page, "screen-settings")).toBeVisible();
    await page.waitForTimeout(500);
    expect(page.url()).not.toContain(FAKE_TOKEN);
    expect(await page.evaluate(() => location.href + location.search + location.hash)).not.toContain(FAKE_TOKEN);
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(FAKE_TOKEN);
    expect(await page.evaluate(() => document.body.innerText)).not.toContain(FAKE_TOKEN);
    const storages = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    expect(storages).not.toContain(FAKE_TOKEN);
    expect(storages.toLowerCase()).not.toMatch(/token|bearer/);
    expect(JSON.stringify(await hoardState(page))).not.toContain(FAKE_TOKEN);
    for (const u of urls) expect(u).not.toContain(FAKE_TOKEN);
    for (const u of urls) expect(u.toLowerCase()).not.toMatch(/token=|access_token|bearer/);
    expect(logs.join("\n")).not.toContain(FAKE_TOKEN);
    expect(JSON.stringify(await idbDump(page))).toContain(FAKE_TOKEN);
  });
});
