// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator, Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { expect, test as base } from "./fixture";
import { REF_AGENT_PORT } from "./targets-t3";

// Helpers of the screen-3 reference spec "Open from another app" (R2-2, Lydia; replaces the T8 picker-window helpers). No picker
// window any more: a host app opens the full Jolt app in a new tab with an orange bar, dimmed files and Open in <Host>.
// Prototype v2: its "Host app" buttons (Collide · Browse in Jolt…, Shatter · Open Jolt…, Frag · Add photo) open the request.
// App: a pick request made through the harness Agent in live mode (the app's main page learns of it from the Agent).
// Test ids: test/R2-2-CONTRACT.md section 4; reference/proto-shim-t8.js gives them to the prototype.
const refDir = fileURLToPath(new URL(".", import.meta.url));
const AGENT = `http://127.0.0.1:${REF_AGENT_PORT}`;

export type HostKey = "frag" | "shatter" | "collide";
export const HOST_UI: Record<HostKey, { name: string; seg: string; trigger: string; accept: string[]; sources: string[]; start?: string }> = {
  frag: { name: "Frag", seg: "Frag · Add photo", trigger: "Add photo", accept: ["image/*"], sources: ["recent", "clipboard", "local", "shared"], start: "/Snips" },
  shatter: { name: "Shatter", seg: "Shatter · Open Jolt…", trigger: "Open Jolt…", accept: ["*/*"], sources: ["clipboard", "recent"] },
  collide: { name: "Collide", seg: "Collide · Browse in Jolt…", trigger: "Browse in Jolt…", accept: ["text/markdown", "image/png"], sources: ["recent", "shared", "local"] },
};
/** Names that differ between the prototype's sample tree and the app's seed (the folder under which Frag's notes live). */
export const PROJECTS_DIR = { prototype: "Project Iron", app: "Projects" } as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function json(method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; json: Record<string, any> }> {
  const res = await fetch(AGENT + path, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

/** What a started request gives back: on the app the host's call (settles with the PickResult), on the prototype nothing. */
export interface Started {
  host: HostKey;
  result: Promise<{ status: number; json: Record<string, any> }> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export const test = base.extend<{ openRequest: (host?: HostKey) => Promise<Started>; openSave: (name?: string, start?: string) => Promise<Started> }>({
  // R2-3 (app only: prototype v2 has no Save bar): a save request of Collide through the harness Agent, the app shows its Save here tab.
  openSave: async ({ page, target, targetUrl }, use) => {
    await use(async (name = "snip.png", start?: string) => {
      if (target === "prototype") throw new Error("prototype v2 has no Save bar");
      await json("PUT", "/v1/jolt/test/mode", { jolt: "live", registration: "auto" });
      await json("POST", "/v1/jolt/test/reset", {});
      await page.goto(targetUrl);
      await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
      await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
      const token = (await json("POST", "/v1/apps/register", { app: "collide", grants: [{ scope: "shared", folder: "/T8" }] })).json.token as string;
      const requestId = `ref-save-${Date.now().toString(36)}`;
      const result = fetch(`${AGENT}/v1/jolt/save`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ requestId, hostApp: "collide", purpose: "Save snip", mode: "save", accept: [], sources: [], multiple: false, saveAs: { name, mime: "image/png", blobRef: "inline" }, contentBase64: "iVBORw0KGgo=", ...(start ? { start } : {}) }),
      }).then(async (r) => ({ status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> })); // eslint-disable-line @typescript-eslint/no-explicit-any
      result.catch(() => undefined);
      await page.getByTestId("req-bar").waitFor({ state: "visible", timeout: 10_000 });
      return { host: "collide", result };
    });
  },
  openRequest: async ({ page, target, targetUrl }, use) => {
    await use(async (host: HostKey = "frag") => {
      const ui = HOST_UI[host];
      if (target === "prototype") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript({ path: `${refDir}proto-shim-t8.js` });
        await page.goto(`${targetUrl}#picker`);
        await page.getByRole("button", { name: ui.seg, exact: true }).click();
        await page.getByRole("button", { name: ui.trigger, exact: true }).click();
        await page.getByTestId("req-bar").waitFor({ state: "visible" });
        return { host, result: null };
      }
      await json("PUT", "/v1/jolt/test/mode", { jolt: "live", registration: "auto" });
      await json("POST", "/v1/jolt/test/reset", {});
      await page.goto(targetUrl);
      await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
      await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
      const reg = await json("POST", "/v1/apps/register", { app: host, grants: [{ scope: "shared", folder: "/T8" }] });
      const token = reg.json.token as string;
      const requestId = `ref-${host}-${Date.now().toString(36)}`;
      const result = fetch(`${AGENT}/v1/jolt/pick`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ requestId, hostApp: host, purpose: ui.trigger, mode: "pick", accept: ui.accept, sources: ui.sources, multiple: false, ...(ui.start ? { start: ui.start } : {}) }),
      }).then(async (r) => ({ status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> })); // eslint-disable-line @typescript-eslint/no-explicit-any
      result.catch(() => undefined);
      await page.getByTestId("req-bar").waitFor({ state: "visible", timeout: 10_000 });
      return { host, result };
    });
  },
});
export { expect };

export const files = (page: Page): Locator => page.getByTestId("col-files");
export const reqBar = (page: Page): Locator => page.getByTestId("req-bar");
export const reqOpen = (page: Page): Locator => page.getByTestId("req-open");
export const reqCancel = (page: Page): Locator => page.getByTestId("req-cancel");
export const reqSelection = (page: Page): Locator => page.getByTestId("req-selection");
export const openInHost = (page: Page): Locator => page.getByTestId("open-in-host");
/** A row of the list of the folder on screen whose Name cell is exactly `name`. */
export const rowNamed = (page: Page, name: string): Locator =>
  files(page).locator("tbody tr").filter({ has: page.locator("td:first-child").filter({ hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) }) });
/** Open folders by clicking their rows, one after the other. */
export async function openFolders(page: Page, ...names: string[]): Promise<void> {
  for (const n of names) await rowNamed(page, n).locator("td").first().click();
}
export const stateR = (page: Page): Promise<{ tabs: unknown[]; activeTab: number; activePath: string; selection: string[]; request: { id: string; host: string; mode: string; accepts: string[] } | null }> =>
  page.evaluate(() => (window as unknown as { __jolt: { state(): never } }).__jolt.state());
export const reqSave = (page: Page): Locator => page.getByTestId("req-save");
export const reqName = (page: Page): Locator => page.getByTestId("req-name");
export const reqReason = (page: Page): Locator => page.getByTestId("req-reason");
