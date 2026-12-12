import { expect, test, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { launch, type Launched } from "./launch";

// Take shot (Grant 2026-12-11): the Take shot button in the viewing area, or the Frag circle, an always-on-top window
// shown only while Frag is minimized. A shot minimizes Frag if it is open, captures the screen, brings Frag back and
// shows the shot in the viewing area of the session in front (the header tabs are sessions); the session keeps every shot.
// xvfb has no window manager, so BrowserWindow.minimize() does nothing here: the tests emit the window's own
// "minimize" and "restore" events instead (TESTER-NOTES: check a real minimize on Windows).

type Hook = { main(): Electron.BrowserWindow; overlay(): Electron.BrowserWindow | null };

const emit = (run: Launched, event: "minimize" | "restore") =>
  run.app.evaluate((_e, ev) => void (globalThis as unknown as { __fragMain: Hook }).__fragMain.main().emit(ev as "minimize"), event);

const state = (run: Launched) =>
  run.app.evaluate(() => {
    const h = (globalThis as unknown as { __fragMain: Hook }).__fragMain;
    const o = h.overlay();
    return { mainMin: h.main().isMinimized(), circle: !!o && o.isVisible(), onTop: !!o && o.isAlwaysOnTop(), size: o ? o.getSize() : null };
  });

async function ready(run: Launched): Promise<{ main: Page; circle: Page }> {
  await expect.poll(() => run.app.windows().length).toBe(2);
  const main = await run.app.firstWindow();
  const circle = run.app.windows().find((w) => w.url().endsWith("#overlay"))!;
  await expect(circle.getByTestId("overlay-circle")).toBeAttached();
  return { main, circle };
}

test("the circle is a small always-on-top window, hidden while Frag is open and shown while it is minimized", async () => {
  const run = await launch();
  try {
    const { circle } = await ready(run);
    expect(await state(run)).toMatchObject({ circle: false, onTop: true, size: [72, 72] });
    await expect(circle.locator('[data-testid="frag-mark"]')).toHaveCount(1);
    await emit(run, "minimize");
    await expect.poll(async () => (await state(run)).circle).toBe(true);
    await emit(run, "restore");
    await expect.poll(async () => (await state(run)).circle).toBe(false);
  } finally {
    await run.close();
  }
});

test("Take shot in the viewing area: shown in Session 1, Frag back, circle hidden; the session keeps every shot", async () => {
  const run = await launch();
  try {
    const { main } = await ready(run);
    await main.getByRole("button", { name: "Take shot" }).click();
    await expect(main.getByTestId("status-view")).toHaveText(/^Session 1 · Shot 1 · /);
    await expect(main.getByTestId("stage").locator("img")).toBeVisible();
    // T6 (UPDATED): the tab also holds the Local badge.
    await expect(main.getByRole("tab")).toHaveText([/^Session 1/]);
    await expect(main.getByTestId("sees")).toHaveText(/^Frag sees: Shot 1 · /);
    expect(await state(run)).toMatchObject({ mainMin: false, circle: false });
    await main.getByRole("button", { name: "Take shot" }).click();
    await expect(main.getByTestId("status-view")).toHaveText(/^Session 1 · Shot 2 · /);
    await expect(main.getByRole("listitem")).toHaveCount(2);
  } finally {
    await run.close();
  }
});

test("the circle while Frag is minimized: takes the shot and brings Frag back showing it", async () => {
  const run = await launch();
  try {
    const { main, circle } = await ready(run);
    await emit(run, "minimize");
    await expect.poll(async () => (await state(run)).circle).toBe(true);
    const shot = (await circle.evaluate(() => (window as unknown as { frag: { snap: { take(): Promise<{ path: string; minimized: boolean }> } } }).frag.snap.take())) as {
      path: string;
    };
    expect(shot.path).toMatch(/Local[\\/]captures[\\/]snap-\d{8}-\d{6}\.png$/);
    expect(existsSync(shot.path)).toBe(true);
    await expect(main.getByTestId("status-view")).toHaveText(/^Session 1 · Shot 1 · /);
    await expect.poll(async () => await state(run)).toMatchObject({ mainMin: false, circle: false });
  } finally {
    await run.close();
  }
});
