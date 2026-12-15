// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bodyOf } from "../test/t5-fixtures";
import { LOCAL, localFiles } from "../test/t4-fixtures";
import { COMPRESSED_FILE, COMPRESSED_NAME, COMPRESSED_NOTE, DRAW_NOTE, PLAIN_FILE, SKETCH_NAME, SKETCH_NOTE, assetsOf, sceneOf, t12Local } from "../test/t12-fixtures";
import { launch, type Launched } from "./launch";

// T12 acceptance (Lydia, before the code): handwriting in the real app (`xvfb-run -a pnpm e2e:electron`) on a real temp Local library: the pen, the files on disk, the
// preview after a restart, the plugin's files opened unchanged, and no request to any Excalidraw CDN. The disk is the judge. Contract: test/T12-CONTRACT.md. The browser spec
// (e2e/t12-ink.spec.ts) covers the tools in depth.
test.describe.configure({ timeout: 150_000 });

interface InkState { open: boolean; elements: number; selected: number; saved: boolean; path: string | null }
interface State { tabs: { id: string; path: string | null }[]; activeTab: string | null; ink: InkState }
type Hooked = { __distill?: { state?: () => State } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const pen = (page: Page) => page.getByTestId("editor-toolbar").getByRole("button", { name: "Draw with pen", exact: true });
const dialog = (page: Page) => page.getByTestId("ink-dialog");
const preview = (page: Page) => editor(page).getByTestId("ink-preview");
const item = (page: Page, path: string) => page.locator(`[data-testid="tree-item"][data-library="${LOCAL.id}"][data-path="${path}"]`);

interface App { page: Page; root: string; home: string; disk: (p: string) => string | null; list: (prefix: string) => string[]; restart: () => Promise<void>; requests: string[] }

async function withApp(body: (a: App) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t12-e2e-")));
  const root = join(home, LOCAL.name);
  for (const [p, v] of Object.entries({ ...localFiles(), ...t12Local() })) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === "string" ? v : Buffer.from(v.base64, "base64"));
  }
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(join(home, "user-data", "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: LOCAL.id, name: LOCAL.name, root, scope: "local", isObsidianVault: false }] }));
  const requests: string[] = [];
  let session: Launched = await launch({ home });
  const errors: string[] = [];
  const a: App = {
    page: undefined as unknown as Page,
    root,
    home,
    requests,
    disk: (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null),
    list: (prefix) => {
      const out: string[] = [];
      const walk = (d: string, rel: string) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) walk(join(d, e.name), r);
          else out.push(r);
        }
      };
      walk(root, "");
      return out.filter((p) => p.startsWith(prefix)).sort();
    },
    restart: async () => {
      await session.close({ keep: true });
      session = await launch({ home });
      await attach();
    },
  };
  const attach = async () => {
    a.page = await session.app.firstWindow();
    a.page.on("console", (m) => m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text()) && errors.push(m.text()));
    a.page.on("pageerror", (e) => errors.push(String(e)));
    a.page.on("request", (r) => {
      const u = new URL(r.url());
      if (/^https?:$/.test(u.protocol) && !/(^|\.)(googleapis|gstatic)\.com$/.test(u.hostname)) requests.push(r.url());
    });
    await a.page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(item(a.page, "Index.md")).toBeVisible();
  };
  try {
    await attach();
    await body(a);
    expect(errors, "console errors").toEqual([]);
  } finally {
    await session.close();
    rmSync(home, { recursive: true, force: true });
  }
}
async function openNote(page: Page, path: string) {
  const parts = path.split("/").slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const f = parts.slice(0, i).join("/");
    if ((await item(page, f).getAttribute("aria-expanded")) === "false") await item(page, f).getByTestId("folder-row").click();
  }
  await item(page, path).getByTestId("note-row").click();
  await expect.poll(async () => {
    const s = await state(page);
    return s.tabs.find((t) => t.id === s.activeTab)?.path;
  }).toBe(path);
  await expect(editor(page)).toBeVisible();
}
async function stroke(page: Page, y: number) {
  const b = (await page.getByTestId("ink-canvas").boundingBox())!;
  const at = (fx: number, fy: number) => ({ x: b.x + b.width * fx, y: b.y + b.height * (0.45 + 0.5 * fy) });
  await page.mouse.move(at(0.2, y).x, at(0.2, y).y);
  await page.mouse.down();
  await page.mouse.move(at(0.4, y + 0.02).x, at(0.4, y + 0.02).y, { steps: 8 });
  await page.mouse.move(at(0.6, y).x, at(0.6, y).y, { steps: 8 });
  await page.mouse.up();
}
const until = async <T>(fn: () => T | null | undefined | false, ms = 10000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
};

test("[T12-1][T12-3] the pen on real files: embed at the cursor, the drawing and its SVG preview in .assets/, the note changed by the embed line only, the preview survives a restart and the drawing reopens with the same ids", async () => {
  await withApp(async (a) => {
    const { page } = a;
    await openNote(page, DRAW_NOTE);
    const before = a.disk(DRAW_NOTE)!;
    await expect(pen(page)).toBeEnabled();
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await pen(page).click();
    await expect(dialog(page)).toBeVisible();
    const file = await until(() => a.list(`${assetsOf(DRAW_NOTE)}/`).find((p) => p.endsWith(".excalidraw.md")));
    const name = file.split("/").pop()!;
    expect(name).toMatch(/^ink-[0-9A-HJKMNP-TV-Z]{26}\.excalidraw\.md$/);
    await page.getByTestId("ink-tool-pen").click();
    await stroke(page, 0.1);
    await stroke(page, 0.4);
    await expect.poll(async () => (await state(page)).ink.elements).toBe(2);
    await page.getByTestId("ink-close").click();
    await expect(dialog(page)).toHaveCount(0);
    await until(() => (a.disk(file) ? sceneOf(a.disk(file)!).elements.length === 2 : false));
    const t = a.disk(file)!;
    expect(t).toMatch(/^---\n+excalidraw-plugin: parsed\n/);
    expect(t).toContain("## Drawing");
    const ids = sceneOf(t).elements.map((e) => e.id);
    expect(new Set(ids).size).toBe(2);
    const svg = a.disk(file.replace(/\.md$/, ".svg"));
    expect(svg).toMatch(/<svg[\s>]/);
    // The note's text differs from the original by the embed, at the end of the text where the cursor was (the first save adds T5's front matter stamp).
    await until(() => bodyOf(a.disk(DRAW_NOTE)!) !== bodyOf(before));
    expect(bodyOf(a.disk(DRAW_NOTE)!)).toBe(`${bodyOf(before)}![[${name}]]`);
    await expect(preview(page)).toBeVisible();
    // After a restart the preview comes from the files.
    await a.restart();
    await openNote(a.page, DRAW_NOTE);
    await expect(preview(a.page)).toBeVisible();
    expect(await preview(a.page).locator("img").evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await preview(a.page).click();
    await expect.poll(async () => (await state(a.page)).ink).toMatchObject({ open: true, elements: 2 });
    await a.page.getByTestId("ink-tool-pen").click();
    await stroke(a.page, 0.7);
    await a.page.getByTestId("ink-close").click();
    await until(() => sceneOf(a.disk(file)!).elements.length === 3);
    expect(sceneOf(a.disk(file)!).elements.slice(0, 2).map((e) => e.id)).toEqual(ids);
    expect(bodyOf(a.disk(DRAW_NOTE)!)).toBe(`${bodyOf(before)}![[${name}]]`);
  });
});

test("[T12] the plugin's own files (plain and compressed) open from the real disk and are not rewritten when nothing changed", async () => {
  await withApp(async (a) => {
    const { page } = a;
    await openNote(page, SKETCH_NOTE);
    await preview(page).click();
    await expect.poll(async () => (await state(page)).ink).toMatchObject({ open: true, elements: 3 });
    await page.waitForTimeout(1500);
    await page.getByTestId("ink-close").click();
    await expect(dialog(page)).toHaveCount(0);
    expect(a.disk(`${assetsOf(SKETCH_NOTE)}/${SKETCH_NAME}`)).toBe(PLAIN_FILE);
    await openNote(page, COMPRESSED_NOTE);
    await preview(page).click();
    await expect.poll(async () => (await state(page)).ink).toMatchObject({ open: true, elements: 3 });
    await page.waitForTimeout(1500);
    await page.getByTestId("ink-close").click();
    expect(a.disk(`${assetsOf(COMPRESSED_NOTE)}/${COMPRESSED_NAME}`)).toBe(COMPRESSED_FILE);
  });
});

test("[T12] no request leaves the app for Excalidraw while drawing: no CDN for fonts, scripts or libraries", async () => {
  await withApp(async (a) => {
    const { page } = a;
    await openNote(page, DRAW_NOTE);
    await editor(page).click();
    await pen(page).click();
    await expect(dialog(page)).toBeVisible();
    await page.getByTestId("ink-tool-pen").click();
    await stroke(page, 0.2);
    await page.getByTestId("ink-tool-type").click();
    const b = (await page.getByTestId("ink-canvas").boundingBox())!;
    await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.8);
    await page.keyboard.type("text");
    await page.keyboard.press("Escape");
    await page.getByTestId("ink-close").click();
    await page.waitForTimeout(800);
    expect(a.requests).toEqual([]);
  });
});
