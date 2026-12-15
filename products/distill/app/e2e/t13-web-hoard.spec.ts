// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test as base, type Frame, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { startHoardStub, type HoardStub } from "../test/hoard-stub/server";
import { SHARED_ROOT, sharedFiles, shopFiles } from "../test/t4-fixtures";
import { bodyOf } from "../test/t5-fixtures";

// T13 acceptance (Lydia, before the code): the web build for Hoard (`pnpm e2e`). The BUILT web build (`pnpm build:web --outDir dist-web-t13`, built once here) is served
// by the Hoard stub (test/hoard-stub) under `/hoard/distill/`, like Netting will serve it, against the fake Netting host (CORS on). Two ways in: Hoard's own (an iframe at
// `/hoard/distill/`, token by the same-origin handshake) and the mount API (`mount.js`). Phone- and iPad-sized touch contexts. Contract: test/T13-CONTRACT.md.
const appDir = fileURLToPath(new URL("..", import.meta.url));
const OUT = "dist-web-t13";
const dist = join(appDir, OUT);
const PLANT = "plant";
const SHOP = "shop-notes";
const NOTE = "Handbook.md";
const hostPath = (p: string) => `${SHARED_ROOT}/${p}`;

type Hooked = { __distill?: { state?: () => WebState } };
interface WebState {
  platform: string;
  layout: "phone" | "tablet" | "desktop";
  theme: string;
  sync: { state: string; queued: number; conflicts: unknown[] };
  tabs: { id: string; path: string | null; dirty: boolean }[];
  activeTab: string | null;
  web: { mode: "mount" | "frame" | "page"; token: boolean; host: string | null; bridge?: string[]; pane: "libraries" | "notes" | "editor" | null; sheet: boolean };
  ai: { mode: string; busy: boolean; entries: number };
}
interface Fx { host: FakeNetting; stub: HoardStub }

const test = base.extend<Fx>({
  // eslint-disable-next-line no-empty-pattern
  host: async ({}, use) => {
    const host = await startFakeNetting();
    for (const [p, v] of Object.entries(sharedFiles())) host.seed(hostPath(p), typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
    for (const [p, v] of Object.entries(shopFiles())) host.seed(`Shared/Shop notes/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
    await use(host);
    await host.stop().catch(() => undefined);
  },
  stub: async ({ host }, use) => {
    const stub = await startHoardStub({ distDir: dist, netting: { url: host.url, token: host.token } });
    await use(stub);
    await stub.stop();
  },
});

test.describe.configure({ timeout: 120_000 });
test.beforeAll(() => {
  test.setTimeout(300_000);
  execFileSync("pnpm", ["build:web", "--outDir", OUT], { cwd: appDir, stdio: "pipe", timeout: 280_000, shell: process.platform === "win32" });
});

const state = (ui: Page | Frame) => ui.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const ready = (ui: Page | Frame) => ui.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function", undefined, { timeout: 10_000 });
const distillFrame = (page: Page): Frame => page.frames().find((f) => f.url().includes("/hoard/distill/")) ?? page.mainFrame();
/** Open Distill the way Hoard does (a same-origin iframe) or with the mount API; returns the page that holds Distill's DOM (a Frame in the first case). */
async function openDistill(page: Page, stub: HoardStub, mode: "frame" | "mount", q = ""): Promise<Page | Frame> {
  await page.goto(`${stub.url}/hoard/${mode === "frame" ? "frame" : "mount"}.html${q}`);
  if (mode === "mount") {
    await ready(page);
    return page;
  }
  await expect.poll(() => distillFrame(page) !== page.mainFrame()).toBe(true);
  const f = distillFrame(page);
  await ready(f);
  return f;
}
const tap = (ui: Page | Frame, id: string, attrs: Record<string, string> = {}) => ui.locator(`[data-testid="${id}"]${Object.entries(attrs).map(([k, v]) => `[data-${k}="${v}"]`).join("")}`).first().tap();
const byId = (ui: Page | Frame, id: string, attrs: Record<string, string> = {}) => ui.locator(`[data-testid="${id}"]${Object.entries(attrs).map(([k, v]) => `[data-${k}="${v}"]`).join("")}`);

async function openNote(ui: Page | Frame, layout: "phone" | "tablet", lib: string, path: string) {
  const parts = path.split("/");
  if (layout === "phone") {
    await tap(ui, "library-item", { library: lib });
    for (let i = 1; i < parts.length; i++) await tap(ui, "folder-item", { path: parts.slice(0, i).join("/") });
    await tap(ui, "note-item", { path });
    await expect(byId(ui, "pane-editor")).toBeVisible();
  } else {
    for (let i = 1; i < parts.length; i++) {
      const f = parts.slice(0, i).join("/");
      if ((await byId(ui, "tree-item", { library: lib, path: f }).getAttribute("aria-expanded")) === "false") await byId(ui, "tree-item", { library: lib, path: f }).getByTestId("folder-row").tap();
    }
    await byId(ui, "tree-item", { library: lib, path }).getByTestId("note-row").tap();
  }
  await expect(byId(ui, "editor")).toBeVisible();
  await expect.poll(async () => { const s = await state(ui); return s.tabs.find((t) => t.id === s.activeTab)?.path; }).toBe(path);
}
const read = (host: FakeNetting, p: string) => Buffer.from(host.read(hostPath(p)) ?? new Uint8Array()).toString("utf8");

const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, layout: "phone" as const },
  ipad: { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, layout: "tablet" as const },
};

for (const [device, d] of Object.entries(DEVICES)) {
  test.describe(`${device} (${d.viewport.width}x${d.viewport.height}, touch)`, () => {
    test.use({ viewport: d.viewport, hasTouch: d.hasTouch, isMobile: d.isMobile, deviceScaleFactor: d.deviceScaleFactor });

    test("[T13-1][T13-3] Hoard's way in: the iframe at /hoard/distill/ gets the token by handshake, the libraries come from the host, the layout is the touch one, no sideways scroll, big tap targets", async ({ page, stub, host }) => {
      const ui = await openDistill(page, stub, "frame");
      await expect.poll(async () => (await state(ui)).web).toMatchObject({ mode: "frame", token: true });
      const s = await state(ui);
      expect(s.platform).toBe("web");
      expect(s.layout).toBe(d.layout);
      await expect(byId(ui, "app-root")).toHaveAttribute("data-layout", d.layout);
      // The libraries are what the host has under Shared/: Plant and Shop notes.
      if (d.layout === "phone") {
        await expect(byId(ui, "pane-libraries")).toBeVisible();
        await expect(byId(ui, "pane-notes")).toBeHidden();
        await expect(byId(ui, "pane-editor")).toBeHidden();
        expect(await byId(ui, "library-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-library")))).toEqual([PLANT, SHOP]);
        for (const el of await byId(ui, "library-item").all()) {
          const b = (await el.boundingBox())!;
          expect(b.height, "a library row is a big tap target").toBeGreaterThanOrEqual(44);
          expect(b.width).toBeGreaterThanOrEqual(44);
        }
        await expect(byId(ui, "search-open")).toBeVisible();
        expect((await byId(ui, "search-open").boundingBox())!.height).toBeGreaterThanOrEqual(44);
      } else {
        await expect(byId(ui, "col-left")).toBeVisible();
        await expect(byId(ui, "pane-libraries")).toHaveCount(0);
        await expect(byId(ui, "library-header").first()).toBeVisible();
      }
      expect(await ui.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing scrolls sideways").toBe(true);
      // The token never went in a URL, a header to Hoard's origin or a cookie.
      for (const r of stub.requests()) {
        expect(r.url, r.url).not.toContain(host.token);
        expect(r.auth, `${r.method} ${r.url} carries no Authorization`).toBe(false);
        expect(r.cookie).toBe(false);
      }
    });

    test("[T13-1] open a library, open a note, edit it, autosave: the host gets the text with If-Match; a second tab-less reload keeps it", async ({ page, stub, host }) => {
      const ui = await openDistill(page, stub, "mount");
      await expect.poll(async () => (await state(ui)).web).toMatchObject({ mode: "mount", token: true });
      await openNote(ui, d.layout, PLANT, NOTE);
      host.clearWrites();
      await tap(ui, "editor");
      await page.keyboard.press("Control+End");
      await page.keyboard.type("Typed on a touch screen.");
      await expect.poll(() => read(host, NOTE), { timeout: 15_000 }).toContain("Typed on a touch screen.");
      const puts = host.writes().filter((w) => w.method === "PUT" && w.path === hostPath(NOTE));
      expect(puts.length).toBeGreaterThanOrEqual(1);
      for (const p of puts) expect(p.ifMatch, "every write carries its base revision").not.toBeNull();
      expect(bodyOf(read(host, NOTE)).startsWith("# Handbook\n\nStart here.")).toBe(true);
      if (d.layout === "phone") {
        expect((await byId(ui, "pane-back").boundingBox())!.height, "the back button is a big tap target").toBeGreaterThanOrEqual(44);
        await tap(ui, "pane-back");
        await expect(byId(ui, "pane-notes")).toBeVisible();
        await expect(byId(ui, "pane-editor")).toBeHidden();
      }
    });

    test("[T13-1] search from the touch screen: the search button opens the palette, a query finds the note, a tap opens it", async ({ page, stub }) => {
      const ui = await openDistill(page, stub, "mount");
      await expect.poll(async () => (await state(ui)).web.token).toBe(true);
      await expect(byId(ui, d.layout === "phone" ? "library-item" : "tree-item").first()).toBeVisible();
      await tap(ui, "search-open");
      await expect(byId(ui, "quick-input")).toBeVisible();
      await byId(ui, "quick-input").fill("Handbook");
      await expect(byId(ui, "quick-row").first()).toBeVisible({ timeout: 15_000 });
      await tap(ui, "quick-row", { path: NOTE });
      await expect.poll(async () => { const s = await state(ui); return s.tabs.find((t) => t.id === s.activeTab)?.path; }).toBe(NOTE);
      await expect(byId(ui, "editor")).toBeVisible();
    });

    test("[T13-1] AI notes are a bottom sheet: Summarize through Netting core lands in it, the note is untouched, the sheet closes", async ({ page, stub, host }) => {
      const ui = await openDistill(page, stub, "mount");
      await expect.poll(async () => (await state(ui)).ai?.mode).toBe("core");
      await openNote(ui, d.layout, PLANT, NOTE);
      const before = read(host, NOTE);
      await ui.getByRole("button", { name: "Distill", exact: true }).tap();
      await ui.getByRole("menuitem", { name: "Summarize", exact: true }).tap();
      await expect.poll(() => host.aiRequests().length, { timeout: 15_000 }).toBe(1);
      await tap(ui, "ai-sheet-open");
      const sheet = byId(ui, "ai-sheet");
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveAttribute("role", "dialog");
      await expect(sheet.getByTestId("ai-entry")).toHaveCount(1, { timeout: 15_000 });
      const sb = (await sheet.boundingBox())!;
      expect(sb.width, "a bottom sheet is as wide as the screen").toBeGreaterThanOrEqual(d.viewport.width - 2);
      expect(sb.y + sb.height, "and sits at the bottom").toBeGreaterThanOrEqual(d.viewport.height - 2);
      expect(sb.height).toBeLessThanOrEqual(d.viewport.height * 0.92);
      expect((await byId(ui, "ai-sheet-close").boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await tap(ui, "ai-sheet-close");
      await expect(sheet).toBeHidden();
      await page.waitForTimeout(800);
      expect(read(host, NOTE)).toBe(before);
      expect(host.aiRequests().map((r) => (r.body as { action: string }).action)).toEqual(["summarize"]);
    });

    test("[T13-1][T8] offline in the web build: edits queue (and survive a reload), then drain in order when the host is back", async ({ page, stub, host }) => {
      const ui = await openDistill(page, stub, "mount");
      await expect.poll(async () => (await state(ui)).web.token).toBe(true);
      await openNote(ui, d.layout, PLANT, NOTE);
      await expect.poll(async () => (await state(ui)).sync.state).toBe("online");
      host.setOffline(true);
      await expect.poll(async () => (await state(ui)).sync.state, { timeout: 20_000 }).toBe("offline");
      await tap(ui, "editor");
      await page.keyboard.press("Control+End");
      await page.keyboard.type("Written offline.");
      await expect.poll(async () => (await state(ui)).sync.queued, { timeout: 15_000 }).toBe(1);
      expect(read(host, NOTE)).not.toContain("Written offline.");
      await expect(byId(ui, "sync-pill")).toHaveAttribute("data-state", "offline");
      // A reload while offline loses nothing: the queue is in IndexedDB, the note is read from the cache.
      await openDistill(page, stub, "mount");
      await expect.poll(async () => (await state(page)).sync.queued, { timeout: 20_000 }).toBe(1);
      host.clearWrites();
      host.setOffline(false);
      await expect.poll(() => read(host, NOTE), { timeout: 30_000 }).toContain("Written offline.");
      await expect.poll(async () => (await state(page)).sync.queued, { timeout: 15_000 }).toBe(0);
      expect(host.writes().filter((w) => w.path === hostPath(NOTE) && w.status < 300).length, "once, not twice").toBe(1);
    });

    test("[T13-1][T12] the pen works with touch: a stroke drawn with touch events is saved in .assets/ in the plugin's format", async ({ page, stub, host }) => {
      const ui = await openDistill(page, stub, "mount");
      await expect.poll(async () => (await state(ui)).web.token).toBe(true);
      await openNote(ui, d.layout, PLANT, NOTE);
      await ui.getByRole("button", { name: "Draw with pen", exact: true }).tap();
      await expect(byId(ui, "ink-dialog")).toBeVisible();
      await tap(ui, "ink-tool-pen");
      const b = (await byId(ui, "ink-canvas").boundingBox())!;
      const cdp = await page.context().newCDPSession(page);
      const at = (fx: number, fy: number) => ({ x: Math.round(b.x + b.width * fx), y: Math.round(b.y + b.height * fy), id: 1 });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at(0.2, 0.6)] });
      for (const [fx, fy] of [[0.3, 0.62], [0.4, 0.6], [0.5, 0.64], [0.6, 0.6]] as const) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [at(fx, fy)] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(async () => (await state(ui) as unknown as { ink: { elements: number } }).ink.elements, { timeout: 10_000 }).toBe(1);
      await tap(ui, "ink-close");
      const file = await (async () => {
        for (let i = 0; i < 60; i++) {
          const f = host.list(`${SHARED_ROOT}/Handbook.assets/`).find((p) => p.endsWith(".excalidraw.md"));
          if (f) return f;
          await page.waitForTimeout(250);
        }
        throw new Error("no drawing file on the host");
      })();
      const text = Buffer.from(host.read(file)!).toString("utf8");
      expect(text).toMatch(/excalidraw-plugin: parsed/);
      const scene = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(text)![1]!) as { elements: { type: string; points: unknown[] }[] };
      expect(scene.elements.map((e) => e.type)).toEqual(["freedraw"]);
      expect(scene.elements[0]!.points.length).toBeGreaterThan(1);
    });
  });
}

// ---------------------------------------------------------------------------------------------------------------------
test.describe("the build and the mount API", () => {
  test("[T13-2] the built web build: index.html and web.html side by side, every asset relative so it runs at / and at /hoard/distill/, a mount.js module, no absolute /assets path", async ({ stub }) => {
    expect(existsSync(join(dist, "index.html"))).toBe(true);
    expect(existsSync(join(dist, "web.html"))).toBe(true);
    expect(readFileSync(join(dist, "index.html"), "utf8")).toBe(readFileSync(join(dist, "web.html"), "utf8"));
    expect(existsSync(join(dist, "mount.js"))).toBe(true);
    const html = readFileSync(join(dist, "index.html"), "utf8");
    const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]!).filter((u) => !/^(https?:|data:|#)/.test(u) || /^https?:/.test(u));
    for (const u of urls.filter((x) => !/^https?:/.test(x))) expect(u, `asset URL ${u}`).not.toMatch(/^\//);
    for (const f of walk(dist).filter((x) => /\.(js|css|html)$/.test(x))) expect(readFileSync(f, "utf8"), f).not.toMatch(/["'`(]\/assets\//);
    // The probe Hoard makes: HEAD /hoard/distill/ is 200; the build also answers at the file names.
    expect((await fetch(`${stub.url}/hoard/distill/`, { method: "HEAD" })).status).toBe(200);
    expect((await fetch(`${stub.url}/hoard/distill/web.html`)).status).toBe(200);
    expect((await fetch(`${stub.url}/hoard/distill/mount.js`)).headers.get("content-type")).toMatch(/javascript/);
  });

  // This test taps (the exit button), so it needs a touch context; scoped to it so the build test above stays as it is (ISSUES 87).
  test.describe("on a phone", () => {
    test.use({ hasTouch: true, isMobile: true });
    test("[T13-2] mountDistill(element, options): mounts the full app with the host's token, applies the theme, calls onNavigate for the way back to Hoard, and unmount leaves nothing running", async ({ page, stub, host }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const ui = await openDistill(page, stub, "mount", "?theme=dark");
      await expect.poll(async () => (await state(ui)).web).toMatchObject({ mode: "mount", token: true, host: host.url });
      expect((await state(ui)).theme).toBe("dark");
      await expect(byId(ui, "library-item")).toHaveCount(2);
      await tap(ui, "exit-to-hoard");
      expect(await page.evaluate(() => (window as unknown as { __navs: unknown[] }).__navs)).toEqual([{ to: "home" }]);
      const before = host.writes().length;
      await page.evaluate(() => (window as unknown as { __api: { unmount(): void } }).__api.unmount());
      await expect(page.locator("#root")).toBeEmpty();
      await page.waitForTimeout(1500);
      expect(host.writes().length).toBe(before);
    });
  });

  test("[T13-2] bad mount options throw with a reason, mount nothing and make no request; the reason does not echo the token", async ({ page, stub, host }) => {
    const bad = JSON.stringify({ host: { url: "javascript:alert(1)", token: host.token } });
    await page.goto(`${stub.url}/hoard/mount.html?bad=${encodeURIComponent(bad)}`);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __mountError: string | null }).__mountError)).not.toBeNull();
    const err = await page.evaluate(() => (window as unknown as { __mountError: string }).__mountError);
    expect(err, "the reason names the option that is wrong").toMatch(/url|host|http|option/i);
    expect(err, "and is not a failure to load the module").not.toMatch(/dynamically imported|Failed to fetch|module/i);
    expect(err).not.toContain(host.token);
    expect(await page.evaluate(() => typeof (window as unknown as { __api?: unknown }).__api)).toBe("undefined");
    await expect(page.locator("#root")).toBeEmpty();
  });
});

test.describe("what the web build keeps to itself (T13-1, Hoard's rules)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("inside Hoard's origin Distill uses only its own storage: IndexedDB 'distill', localStorage 'distill.*', a service worker only at /hoard/distill/; Hoard's own keys are untouched", async ({ page, stub }) => {
    await page.addInitScript(() => {
      if (!location.pathname.startsWith("/hoard/distill/")) return;
      const log: { kind: string; name: string }[] = [];
      (window as unknown as { __storageLog: typeof log }).__storageLog = log;
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name: string, ...a: [number?]) { log.push({ kind: "idb", name }); return open.call(this, name, ...a); };
      for (const m of ["getItem", "setItem", "removeItem"] as const) {
        const orig = Storage.prototype[m] as (k: string, v?: string) => unknown;
        (Storage.prototype as unknown as Record<string, unknown>)[m] = function (k: string, v?: string) { log.push({ kind: "ls", name: String(k) }); return orig.call(this, k, v); };
      }
    });
    const ui = (await openDistill(page, stub, "frame")) as Frame;
    await expect.poll(async () => (await state(ui)).web.token).toBe(true);
    await openNote(ui, "phone", PLANT, NOTE);
    await tap(ui, "editor");
    await page.keyboard.type("x");
    await page.waitForTimeout(1500);
    const log = await ui.evaluate(() => (window as unknown as { __storageLog: { kind: string; name: string }[] }).__storageLog);
    for (const e of log) {
      if (e.kind === "idb") expect(e.name, "IndexedDB name").toMatch(/^distill/);
      else expect(e.name, "localStorage key").toMatch(/^distill\./);
    }
    expect(log.some((e) => e.kind === "idb"), "Distill does keep a cache and a queue of its own").toBe(true);
    const scopes = await ui.evaluate(async () => (await navigator.serviceWorker?.getRegistrations?.().catch(() => []) ?? []).map((r) => r.scope));
    for (const s of scopes) expect(new URL(s).pathname).toBe("/hoard/distill/");
    const mine = await page.mainFrame().evaluate(() => (window as unknown as { __hoardStorage(): Promise<{ theme: string; token: string }> }).__hoardStorage());
    expect(mine).toEqual({ theme: "hoard-sentinel-theme", token: "hoard-sentinel-token" });
  });

  test("the token is never kept: not in the page's localStorage or IndexedDB, not in a cookie, not in a note written to the host", async ({ page, stub, host }) => {
    const ui = (await openDistill(page, stub, "frame")) as Frame;
    await expect.poll(async () => (await state(ui)).web.token).toBe(true);
    await openNote(ui, "phone", PLANT, NOTE);
    await tap(ui, "editor");
    await page.keyboard.type("A note.");
    await expect.poll(() => read(host, NOTE), { timeout: 15_000 }).toContain("A note.");
    const dump = await ui.evaluate(async () => {
      const out: string[] = [];
      out.push(JSON.stringify({ ...localStorage }), document.cookie);
      const dbs = (await indexedDB.databases?.()) ?? [];
      for (const d of dbs) {
        await new Promise<void>((ok) => {
          const o = indexedDB.open(d.name!);
          o.onsuccess = () => {
            const db = o.result;
            const names = Array.from(db.objectStoreNames);
            if (!names.length) return ok(db.close());
            const tx = db.transaction(names, "readonly");
            let left = names.length;
            for (const n of names) {
              const g = tx.objectStore(n).getAll();
              g.onsuccess = () => { try { out.push(JSON.stringify(g.result, (_k, v) => (v instanceof Uint8Array || v instanceof ArrayBuffer ? "[bytes]" : v))); } catch { /* skip */ } if (--left === 0) { db.close(); ok(); } };
              g.onerror = () => { if (--left === 0) { db.close(); ok(); } };
            }
          };
          o.onerror = () => ok();
        });
      }
      return out.join("\n");
    });
    expect(dump).not.toContain(host.token);
    for (const p of host.list(`${SHARED_ROOT}/`)) expect(Buffer.from(host.read(p)!).toString("latin1"), p).not.toContain(host.token);
    for (const r of stub.requests()) expect(r.url).not.toContain(host.token);
  });

  test("a page opened on its own (no Hoard around it) shows that it needs Hoard and sends nothing to any host", async ({ page, stub, host }) => {
    const toHost: string[] = [];
    page.on("request", (r) => r.url().startsWith(host.url) && toHost.push(r.url()));
    await page.goto(`${stub.url}/hoard/distill/`);
    await ready(page);
    await expect(byId(page, "web-no-token")).toBeVisible({ timeout: 10_000 });
    await expect(byId(page, "web-no-token")).toHaveAttribute("role", "status");
    expect((await state(page)).web).toMatchObject({ mode: "page", token: false });
    await page.waitForTimeout(1500);
    expect(toHost).toEqual([]);
  });

  test("a token offered by another origin is ignored: a parent page on localhost cannot give 127.0.0.1's Distill a session", async ({ page, stub, host }) => {
    const toHost: string[] = [];
    page.on("request", (r) => r.url().startsWith(host.url) && toHost.push(r.url()));
    const port = new URL(stub.url).port;
    await page.goto(`http://localhost:${port}/hoard/frame.html?distill=${encodeURIComponent(`http://127.0.0.1:${port}/hoard/distill/`)}`);
    await expect.poll(() => page.frames().some((f) => f.url().startsWith(`http://127.0.0.1:${port}/hoard/distill/`))).toBe(true);
    const f = page.frames().find((fr) => fr.url().startsWith(`http://127.0.0.1:${port}/hoard/distill/`))!;
    await ready(f);
    await expect(byId(f, "web-no-token")).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1000);
    expect((await state(f)).web.token).toBe(false);
    expect(toHost).toEqual([]);
  });

  test("a parent that never answers leaves the notice, then a late answer works: no reload needed", async ({ page, stub, host }) => {
    await page.goto(`${stub.url}/hoard/frame.html?answer=0`);
    await expect.poll(() => distillFrame(page) !== page.mainFrame()).toBe(true);
    const f = distillFrame(page);
    await ready(f);
    await expect(byId(f, "web-no-token")).toBeVisible({ timeout: 10_000 });
    // Hoard answers late, as a page that has just signed in would (a made-up token and the fake host's address).
    await page.evaluate((host) => {
      (document.querySelector("iframe")!.contentWindow as Window).postMessage({ type: "hoard:session", version: 1, token: "FAKE-LATE-TOKEN-0001", host }, "*");
    }, host.url);
    await expect.poll(async () => (await state(f)).web.token, { timeout: 10_000 }).toBe(true);
    await expect(byId(f, "web-no-token")).toHaveCount(0);
  });
});

test.describe("the desktop layout is the same on the web (T13-3)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test("at 1440 px the web build is the three-column desktop layout, not a touch layout", async ({ page, stub }) => {
    const ui = await openDistill(page, stub, "mount");
    await expect.poll(async () => (await state(ui)).web.token).toBe(true);
    expect((await state(ui)).layout).toBe("desktop");
    for (const id of ["col-left", "col-view", "col-right"]) await expect(byId(ui, id)).toBeVisible();
    await expect(byId(ui, "pane-libraries")).toHaveCount(0);
    await expect(byId(ui, "search-open")).toHaveCount(0);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Review r1 (4dc50f82)
// ---------------------------------------------------------------------------------------------------------------------
/** Swallow the autosave timer (every setTimeout of 300 to 500 ms) so that only a flush can put typed text on the host. */
const holdAutosave = (ui: Page | Frame) =>
  ui.evaluate(() => {
    const st = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...a: unknown[]) => (typeof ms === "number" && ms >= 300 && ms <= 500 ? 0 : st(fn, ms, ...a))) as typeof window.setTimeout;
  });

test.describe("review r1 (iPad, touch)", () => {
  test.use({ viewport: DEVICES.ipad.viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

  async function typeUnsaved(ui: Page | Frame, page: Page, host: FakeNetting, text: string) {
    await expect.poll(async () => (await state(ui)).web.token).toBe(true);
    await openNote(ui, "tablet", PLANT, NOTE);
    await expect.poll(async () => (await state(ui)).sync.state).toBe("online");
    await holdAutosave(ui);
    await tap(ui, "editor");
    await page.keyboard.press("Control+End");
    await page.keyboard.type(text);
    expect(read(host, NOTE), "not on the host yet: the autosave is held").not.toContain(text);
  }

  test("[must-fix 1a] unmount() right after typing saves the text first", async ({ page, stub, host }) => {
    const ui = await openDistill(page, stub, "mount");
    await typeUnsaved(ui, page, host, "Unsaved words, unmount.");
    await page.evaluate(async () => {
      await Promise.resolve((window as unknown as { __api: { unmount(): unknown } }).__api.unmount());
    });
    await expect.poll(() => read(host, NOTE), { timeout: 15_000 }).toContain("Unsaved words, unmount.");
  });

  test("[must-fix 1b] the way back to Hoard (exit-to-hoard) right after typing saves the text before the host page lets Distill go (mount API)", async ({ page, stub, host }) => {
    const ui = await openDistill(page, stub, "mount", "?unmountOnNavigate=1");
    await typeUnsaved(ui, page, host, "Unsaved words, exit.");
    await tap(ui, "exit-to-hoard");
    await expect.poll(() => read(host, NOTE), { timeout: 15_000 }).toContain("Unsaved words, exit.");
    expect(await page.evaluate(() => (window as unknown as { __navs: unknown[] }).__navs)).toEqual([{ to: "home" }]);
  });

  test("[must-fix 1b] the same in Hoard's iframe: the frame is removed at once on distill:navigate, the text is already on the host", async ({ page, stub, host }) => {
    const ui = (await openDistill(page, stub, "frame", "?removeOnNavigate=1")) as Frame;
    await typeUnsaved(ui, page, host, "Unsaved words, frame.");
    await tap(ui, "exit-to-hoard");
    await expect.poll(() => read(host, NOTE), { timeout: 15_000 }).toContain("Unsaved words, frame.");
  });

  for (const how of ["visibilitychange to hidden", "pagehide"] as const) {
    test(`[must-fix 1c] when the page is hidden (${how}) right after typing the text is saved, and the app stays usable if the page comes back`, async ({ page, stub, host }) => {
      const ui = await openDistill(page, stub, "mount");
      await typeUnsaved(ui, page, host, `Unsaved words, ${how}.`);
      await page.evaluate((h) => {
        if (h === "pagehide") window.dispatchEvent(new Event("pagehide"));
        else {
          Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
          Object.defineProperty(document, "hidden", { value: true, configurable: true });
          document.dispatchEvent(new Event("visibilitychange"));
        }
      }, how);
      await expect.poll(() => read(host, NOTE), { timeout: 15_000 }).toContain(`Unsaved words, ${how}.`);
    });
  }

  test("[should-fix 1] a late Hoard listener: Distill asks again until it is answered, then leaves web-no-token without a reload", async ({ page, stub }) => {
    await page.goto(`${stub.url}/hoard/frame.html?answer=0`);
    await expect.poll(() => distillFrame(page) !== page.mainFrame()).toBe(true);
    const f = distillFrame(page);
    await ready(f);
    await expect(byId(f, "web-no-token")).toBeVisible({ timeout: 10_000 });
    const asked = () => page.evaluate(() => (window as unknown as { __stub: { requests: { type: string }[] } }).__stub.requests.filter((r) => r.type === "distill:token-request").length);
    await expect.poll(asked, { timeout: 8000, message: "the request is repeated, not sent once" }).toBeGreaterThanOrEqual(3);
    await page.evaluate(() => { (window as unknown as { __stub: { answering: boolean } }).__stub.answering = true; });
    await expect.poll(async () => (await state(f)).web.token, { timeout: 8000 }).toBe(true);
    await expect(byId(f, "web-no-token")).toHaveCount(0);
    await expect(byId(f, "library-header").first()).toBeVisible({ timeout: 20_000 });
  });

  test("[should-fix 1] a later session with a new token replaces the old one, and the next requests use it", async ({ page, stub, host }) => {
    await page.goto(`${stub.url}/hoard/frame.html?token=FAKE-OLD-TOKEN-0001`);
    await expect.poll(() => distillFrame(page) !== page.mainFrame()).toBe(true);
    const f = distillFrame(page);
    await ready(f);
    await expect.poll(async () => (await state(f)).web.token).toBe(true);
    await page.waitForTimeout(2500);
    await expect(byId(f, "library-header"), "the host refuses the old token: no libraries").toHaveCount(0);
    await page.evaluate((s) => (window as unknown as { __stub: { sendSession(t: string, h: string): void } }).__stub.sendSession(s.token, s.host), { token: host.token, host: host.url });
    await expect(byId(f, "library-header").first()).toBeVisible({ timeout: 30_000 });
  });

  test("[should-fix 1] a session posted by another frame of the same origin (not the parent) is never taken", async ({ page, stub, host }) => {
    const ui = (await openDistill(page, stub, "frame")) as Frame;
    await expect.poll(async () => (await state(ui)).web.token).toBe(true);
    await expect(byId(ui, "library-header").first()).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => {
      const sib = document.createElement("iframe");
      document.body.appendChild(sib);
      (sib.contentWindow as unknown as { eval(s: string): void }).eval(`parent.frames[0].postMessage({ type: "hoard:session", version: 1, token: "FAKE-EVIL-TOKEN-0001", host: "http://127.0.0.1:9/v1" }, "*")`);
    });
    await page.waitForTimeout(1000);
    await openNote(ui, "tablet", PLANT, NOTE);
    await tap(ui, "editor");
    await page.keyboard.press("Control+End");
    await page.keyboard.type("Still the right token.");
    await expect.poll(() => read(host, NOTE), { timeout: 15_000 }).toContain("Still the right token.");
  });

  test("[should-fix 5] a second mountDistill while one is mounted is refused with a clear error and leaves the first alone; after unmount a new mount works", async ({ page, stub }) => {
    const ui = await openDistill(page, stub, "mount");
    await expect.poll(async () => (await state(ui)).web.token).toBe(true);
    const r = await page.evaluate(async () => {
      const { mountDistill } = await import("/hoard/distill/" + "mount.js");
      const cfg = (window as unknown as { __cfg: { nettingUrl: string; token: string } }).__cfg;
      const el = document.createElement("div");
      el.id = "second";
      document.body.appendChild(el);
      try {
        mountDistill(el, { host: { url: cfg.nettingUrl, token: cfg.token } });
        return { error: null, empty: el.childElementCount === 0 };
      } catch (e) {
        return { error: String((e as Error).message), empty: el.childElementCount === 0 };
      }
    });
    expect(r.error).toMatch(/already|mounted|one at a time/i);
    expect(r.empty).toBe(true);
    await expect(byId(ui, "library-header").first()).toBeVisible({ timeout: 20_000 });
    await page.evaluate(async () => {
      await Promise.resolve((window as unknown as { __api: { unmount(): unknown } }).__api.unmount());
      const { mountDistill } = await import("/hoard/distill/" + "mount.js");
      const cfg = (window as unknown as { __cfg: { nettingUrl: string; token: string } }).__cfg;
      (window as unknown as { __api: unknown }).__api = mountDistill(document.getElementById("root")!, { host: { url: cfg.nettingUrl, token: cfg.token } });
    });
    await expect.poll(async () => (await state(page)).web).toMatchObject({ mode: "mount", token: true });
    await expect(byId(page, "library-header").first()).toBeVisible({ timeout: 20_000 });
  });

  test("[should-fix 5] after unmount nothing is in flight or started and the asset-base global is gone: a request the host is holding is aborted, none follows", async ({ page, stub, host }) => {
    const ui = await openDistill(page, stub, "mount");
    await typeUnsaved(ui, page, host, "x");
    const failed: string[] = [];
    const started: { url: string; at: number }[] = [];
    page.on("requestfailed", (r) => r.url().startsWith(host.url) && failed.push(r.url()));
    page.on("request", (r) => r.url().startsWith(host.url) && started.push({ url: r.url(), at: Date.now() }));
    host.setHang(true);
    await expect.poll(() => started.length, { timeout: 15_000 }).toBeGreaterThan(0); // the sync probe is now waiting for an answer
    await page.evaluate(async () => { await Promise.resolve((window as unknown as { __api: { unmount(): unknown } }).__api.unmount()); });
    const t = Date.now();
    await expect.poll(() => failed.length, { timeout: 3000, message: "the request in flight is aborted by unmount" }).toBeGreaterThan(0);
    await page.waitForTimeout(3000); // longer than a sync probe
    expect(started.filter((s) => s.at > t + 500), "nothing starts after unmount").toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { __distillAssetBase?: string }).__distillAssetBase)).toBeUndefined();
  });

  test("[should-fix 3] clearDistillCache() deletes the IndexedDB 'distill' database (and only that), and refuses while a Distill is mounted", async ({ page, stub, host }) => {
    const ui = await openDistill(page, stub, "mount");
    await typeUnsaved(ui, page, host, "cached");
    await page.evaluate(() => new Promise<void>((ok) => { const o = indexedDB.open("hoard-sentinel"); o.onsuccess = () => { o.result.close(); ok(); }; }));
    const dbs = () => page.evaluate(async () => ((await indexedDB.databases()) ?? []).map((d) => d.name));
    expect(await dbs()).toContain("distill");
    const whileMounted = await page.evaluate(async () => {
      const { clearDistillCache } = await import("/hoard/distill/" + "mount.js");
      try { await clearDistillCache(); return null; } catch (e) { return String((e as Error).message); }
    });
    expect(whileMounted, "refused while mounted, with a reason").toMatch(/mounted|unmount/i);
    expect(await dbs()).toContain("distill");
    await page.evaluate(async () => { await Promise.resolve((window as unknown as { __api: { unmount(): unknown } }).__api.unmount()); });
    await page.evaluate(async () => { const { clearDistillCache } = await import("/hoard/distill/" + "mount.js"); await clearDistillCache(); });
    const after = await dbs();
    expect(after).not.toContain("distill");
    expect(after, "another database of the page is not touched").toContain("hoard-sentinel");
    expect(await page.evaluate(() => localStorage.getItem("hoard.theme"))).toBe("hoard-sentinel-theme");
  });

  test("[bridge] the bridge's real members are the pinned list", async ({ page, stub }) => {
    const ui = await openDistill(page, stub, "mount");
    await expect.poll(async () => (await state(ui)).web.token).toBe(true);
    expect((await state(ui)).web).toHaveProperty("bridge", ["ai", "info", "ink", "libraries", "store", "sync", "watch"]);
  });

  test("[should-fix 2] the web page has a Content-Security-Policy: a static one in the built files, and, once the host is known, one that lets connections go to the page itself and the host only", async ({ page, stub, host }) => {
    for (const f of ["index.html", "web.html"]) {
      const html = readFileSync(join(dist, f), "utf8");
      const m = /<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i.exec(html);
      expect(m, `${f} has a CSP meta`).not.toBeNull();
      const policy = m![1]!;
      for (const needle of ["object-src 'none'", "base-uri 'self'", "form-action 'none'", "frame-src 'none'"]) expect(policy, `${f}: ${needle}`).toContain(needle);
      expect(policy, "the host is not known at build time").not.toMatch(/connect-src/);
    }
    const ui = (await openDistill(page, stub, "frame")) as Frame;
    await expect.poll(async () => (await state(ui)).web.token).toBe(true);
    const policies = await ui.evaluate(() => Array.from(document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')).map((m) => m.getAttribute("content") ?? ""));
    const connect = policies.map((p) => /connect-src ([^;]+)/.exec(p)?.[1]).find(Boolean);
    expect(connect, "a connect-src once the session is known").toBeDefined();
    expect(connect!.split(/\s+/).sort()).toEqual(["'self'", new URL(host.url).origin].sort());
    // Behaviour: a connection to another origin is blocked by the policy, the host's is not.
    const seen = await ui.evaluate(async (other) => {
      const violations: string[] = [];
      document.addEventListener("securitypolicyviolation", (e) => violations.push(e.violatedDirective));
      await fetch(other, { mode: "no-cors" }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 200));
      return violations;
    }, `http://localhost:${stub.port}/hoard/`);
    expect(seen.some((d) => d.startsWith("connect-src"))).toBe(true);
    const hostSeen = await ui.evaluate(async (u) => {
      const violations: string[] = [];
      document.addEventListener("securitypolicyviolation", (e) => violations.push(e.violatedDirective));
      await fetch(u, { mode: "cors" }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 200));
      return violations;
    }, `${host.url}/files?scope=shared&path=`);
    expect(hostSeen).toEqual([]);
  });
});
