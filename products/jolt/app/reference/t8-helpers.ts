// SPDX-License-Identifier: AGPL-3.0-only
import type { Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { expect, test as base } from "./fixture";
import { REF_AGENT_PORT } from "./targets-t3";

// Helpers of the T8 reference spec (Lydia). The Picker is not redlined (SPEC: first-pass layout), so the spec checks only what the
// prototype really has: a dialog titled Jolt, the Source group Recent / Clipboard / Local / Shared, the accepted-types chip, a grid of
// cards (name, then PC · app · time), the selection line, Cancel and a primary button that is disabled until a card is chosen.
// Prototype: `#picker` opens it for Frag. App: a pick request made through the fake Agent's HTTP surface and the page `?picker=<id>`.
const refDir = fileURLToPath(new URL(".", import.meta.url));
const AGENT = `http://127.0.0.1:${REF_AGENT_PORT}`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function json(method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; json: Record<string, any> }> {
  const res = await fetch(AGENT + path, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

export const test = base.extend<{ openPicker: () => Promise<void> }>({
  openPicker: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "prototype") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript({ path: `${refDir}proto-shim-t8.js` });
        await page.goto(`${targetUrl}#picker`);
      } else {
        // Live mode on the harness Agent, a Frag registration that may put into /T8/ref, one image, one pick request.
        await json("PUT", "/v1/jolt/test/mode", { jolt: "live", registration: "auto" });
        await json("POST", "/v1/jolt/test/reset", {});
        const reg = await json("POST", "/v1/apps/register", { app: "frag", grants: [{ scope: "shared", folder: "/T8" }] });
        const token = reg.json.token as string;
        for (const n of ["ref-shot-a.png", "ref-shot-b.png"]) {
          const put = await json("POST", "/v1/jolt/put", { name: n, scope: "shared", folder: "/T8/ref", contentBase64: PNG.toString("base64") }, token);
          if (put.status !== 200) throw new Error(`put ${n}: ${put.status}`);
        }
        const requestId = `ref-${Date.now().toString(36)}`;
        void fetch(`${AGENT}/v1/jolt/pick`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ requestId, hostApp: "frag", purpose: "Add photo", mode: "pick", accept: ["image/*"], sources: ["recent", "clipboard", "local", "shared"], multiple: false }),
        }).catch(() => undefined);
        const end = Date.now() + 5000;
        for (;;) {
          const r = await json("GET", `/v1/jolt/requests/${requestId}`);
          if (r.status === 200) break;
          if (Date.now() > end) throw new Error("the pick request never reached the Agent's queue");
          await new Promise((ok) => setTimeout(ok, 50));
        }
        const base = new URL(targetUrl);
        await page.goto(`${base.origin}/?agent=${encodeURIComponent(AGENT)}&picker=${encodeURIComponent(requestId)}`);
      }
      await page.getByTestId("picker").waitFor({ state: "visible" });
    });
  },
});
export { expect };
export const sources = (page: Page) => page.getByTestId("picker-sources");
