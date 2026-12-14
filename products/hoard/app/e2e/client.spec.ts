import { expect, test } from "@playwright/test";
import { hoardState, openApp } from "./helpers";

// H2: the app's `client` singleton is wired to IndexedDB, and __hoard.state() reports connection and outbox.pending.
const CONNECTIONS = ["unknown", "online", "relayed", "no-tailnet", "server-down", "ca-untrusted", "revoked"];

test("__hoard.state() has connection and outbox: { pending }", async ({ page }) => {
  await openApp(page);
  const s = await hoardState(page);
  expect(CONNECTIONS).toContain(s.connection);
  expect(s.outbox).toBeTruthy();
  expect(typeof (s.outbox as { pending: unknown }).pending).toBe("number");
  expect((s.outbox as { pending: number }).pending).toBe(0);
});

test("the client's storage is an IndexedDB database named hoard", async ({ page }) => {
  await openApp(page);
  await expect
    .poll(() => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name)))
    .toContain("hoard");
});

test("no URL the app requests carries a token", async ({ page }) => {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await openApp(page);
  await page.waitForTimeout(500);
  for (const u of urls) expect(u.toLowerCase(), u).not.toMatch(/token=|access_token|bearer/);
});
