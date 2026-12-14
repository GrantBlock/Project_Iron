// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

// T1 acceptance (Lydia, written before the app): `pnpm build:web` builds the web entry to dist-web/, and the built
// files, served as static files (no Vite), show the same frame with state().platform === "web" (`pnpm e2e`).
// The web entry is web.html -> src/web/main.tsx; its built page is dist-web/web.html or dist-web/index.html.

const appDir = fileURLToPath(new URL("..", import.meta.url));
const dist = join(appDir, "dist-web");
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".woff2": "font/woff2", ".woff": "font/woff" };

let server: Server;
let base = "";
let page = "";

test.beforeAll(async () => {
  test.setTimeout(300_000);
  execFileSync("pnpm", ["build:web"], { cwd: appDir, stdio: "pipe", timeout: 240_000, shell: process.platform === "win32" });
  page = ["web.html", "index.html"].find((f) => existsSync(join(dist, f))) ?? "";
  server = createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^([/\\])+/, "");
    const file = join(dist, path === "" ? page : path);
    if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});
test.afterAll(async () => {
  await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
});

test.use({ viewport: { width: 1440, height: 900 } });

test("dist-web/ exists and holds a built page with a script", () => {
  expect(existsSync(dist)).toBe(true);
  expect(page, "dist-web/web.html or dist-web/index.html").not.toBe("");
  expect(readFileSync(join(dist, page), "utf8")).toMatch(/<script\b/);
});

test("the built web entry shows the frame and platform web", async ({ page: p }) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${base}/${page}`);
  await p.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
  const s = await p.evaluate(() => (window as unknown as { __distill: { state: () => Record<string, unknown> } }).__distill.state());
  expect(s.platform).toBe("web");
  expect(s.version).toBe(1);
  expect(s.columns).toEqual({ left: "expanded", right: "expanded" });
  expect(s.syncState).toBe("no-host");
  expect(String(s.accent).toUpperCase()).toBe("#5C7474");
  await expect(p.getByTestId("app-header")).toContainText("Distill");
  await expect(p.getByTestId("app-header").getByTestId("distill-mark")).toBeVisible();
  const cols = await p.locator("[data-col]").evaluateAll((els) => els.map((e) => e.getAttribute("data-col")));
  expect(cols).toEqual(["left", "view", "right"]);
  await expect(p.locator('[data-col="view"]')).toContainText("No note open · Ctrl+N");
  await expect(p.getByTestId("status-bar")).toBeVisible();
  await expect(p.locator("body")).not.toContainText(/Collide/i);
  expect(errors).toEqual([]);
});

test("in the built web entry the sidebars still collapse and expand", async ({ page: p }) => {
  await p.goto(`${base}/${page}`);
  await p.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
  const cols = () => p.evaluate(() => (window as unknown as { __distill: { state: () => { columns: unknown } } }).__distill.state().columns);
  await p.getByTestId("collapse-left").click();
  await expect.poll(cols).toEqual({ left: "collapsed", right: "expanded" });
  await p.getByTestId("collapse-left").click();
  await expect.poll(cols).toEqual({ left: "expanded", right: "expanded" });
});
