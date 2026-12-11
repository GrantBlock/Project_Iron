import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";
import { launch } from "./launch";

// The Frag circle (Grant 2026-12-11): an always-on-top window; pressing it minimizes Frag, snapshots the screen,
// brings Frag back with the chat open and the snapshot attached.

test("the circle is its own small, frameless, always-on-top window showing the Frag mark", async () => {
  const run = await launch();
  try {
    await expect.poll(() => run.app.windows().length).toBe(2);
    const info = await run.app.evaluate(() => {
      const hook = (globalThis as unknown as { __fragMain: { overlay(): Electron.BrowserWindow } }).__fragMain;
      const o = hook.overlay();
      return { onTop: o.isAlwaysOnTop(), size: o.getSize(), url: o.webContents.getURL() };
    });
    expect(info.onTop).toBe(true);
    expect(info.size).toEqual([72, 72]);
    expect(info.url.endsWith("#overlay")).toBe(true);
    const circle = run.app.windows().find((w) => w.url().endsWith("#overlay"))!;
    await expect(circle.getByTestId("overlay-circle")).toBeVisible();
    await expect(circle.locator('[data-testid="frag-mark"]')).toHaveCount(1);
  } finally {
    await run.close();
  }
});

test("pressing the circle saves a snapshot in Local/captures and opens Frag's chat with it attached", async () => {
  const run = await launch();
  try {
    await expect.poll(() => run.app.windows().length).toBe(2);
    const main = await run.app.firstWindow();
    await main.getByRole("button", { name: "Collapse chat" }).click();
    const circle = run.app.windows().find((w) => w.url().endsWith("#overlay"))!;
    const shot = (await circle.evaluate(() => (window as unknown as { frag: { snap: { take(): Promise<{ path: string; minimized: boolean }> } } }).frag.snap.take())) as {
      path: string;
      minimized: boolean;
    };
    expect(shot.minimized).toBe(true);
    expect(shot.path).toMatch(/Local[\\/]captures[\\/]snap-\d{8}-\d{6}\.png$/);
    expect(existsSync(shot.path)).toBe(true);
    await expect(main.getByRole("complementary", { name: "Chat" })).toBeVisible();
    await expect(main.getByTestId("attachment")).toBeVisible();
    const state = await run.app.evaluate(() => {
      const hook = (globalThis as unknown as { __fragMain: { main(): Electron.BrowserWindow; overlay(): Electron.BrowserWindow } }).__fragMain;
      return { mainMin: hook.main().isMinimized(), overlayVisible: hook.overlay().isVisible() };
    });
    expect(state).toEqual({ mainMin: false, overlayVisible: true });
  } finally {
    await run.close();
  }
});
