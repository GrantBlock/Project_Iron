import { expect, test } from "@playwright/test";
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { tid } from "./helpers";
import { openPaired } from "./helpers/pair";

// H1 reference step (@ref): screenshots of the design board and of the app's Home at 402x874 into reports/H1/, and a check
// that the app's shell is in the same order: header, heading, cards, composer, tab bar. No pixel diff (A).
// The board is the read-only copy products/netting/desktop/apps/hoard/ served by a tiny static server here;
// its /_blob/* images are not in the repo, so they 404 (expected).

const here = dirname(fileURLToPath(import.meta.url));
const BOARD_DIR = join(here, "../../../netting/desktop/apps/hoard");
const OUT_DIR = join(here, "../../reports/H1");
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };

let server: Server;
let boardUrl = "";

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^(\.\.[/\\])+/, "");
    const file = join(BOARD_DIR, path);
    if (!file.startsWith(BOARD_DIR) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  boardUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/Home.dc.html`;
  mkdirSync(OUT_DIR, { recursive: true });
});
test.afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

test.use({ viewport: { width: 402, height: 874 } });

test("@ref design board Home and app Home at 402x874, same structure order", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390", "one set of reference files, taken once");

  // 1. the design board
  await page.goto(boardUrl);
  await page.waitForLoadState("load");
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(OUT_DIR, "Home-design-402x874.png") });

  // 2. the app
  await openPaired(page); // H3
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(OUT_DIR, "Home-app-402x874.png") });
  expect(existsSync(join(OUT_DIR, "Home-design-402x874.png"))).toBe(true);

  // 3. order: header -> heading -> cards -> composer -> tab bar (top to bottom)
  const top = async (id: string, nth = 0) => (await tid(page, id).nth(nth).boundingBox())!.y;
  const ys = [await top("mobile-header"), await top("home-heading"), await top("action-card", 0), await top("composer"), await top("tab-bar")];
  expect(ys, "header < heading < first card < composer < tab bar").toEqual([...ys].sort((a, b) => a - b));
  expect(new Set(ys).size).toBe(5);
  const lastCardBottom = await (async () => {
    const b = (await tid(page, "action-card").last().boundingBox())!;
    return b.y + b.height;
  })();
  const composerTop = await top("composer");
  expect(lastCardBottom).toBeLessThanOrEqual(composerTop + 1);
  const composer = (await tid(page, "composer").boundingBox())!;
  expect(composer.y + composer.height).toBeLessThanOrEqual(ys[4] + 1);
});
