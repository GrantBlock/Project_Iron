import { expect, test } from "@playwright/test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T9 acceptance (Lydia, written before the code): retention in the real Electron app (D6). Before the app starts, the user-data
// folder gets four PNGs in Local/captures, 10 days old (old.png, pinned.png), 1 day old (recent.png), and a 10-day-old notes.txt, plus
// a saved thread whose shot pinned.png has `pinned: true` and whose shot old.png is not pinned. Start (default retentionDays = 7):
// on start main deletes old.png only; pinned.png, recent.png and notes.txt stay; the thread still loads and old.png shows the
// "removed after 7 days" placeholder while pinned.png shows its picture and a pressed Pin. No real `claude` runs (a missing one).
// What the app must provide: src/native/retention.test.ts, threads-t9.test.ts, src/shell/t9-threads-retention.test.tsx; main.cjs runs
// pruneCaptures on start with pinnedPaths = threads.pinnedPaths() and every 24 h (scheduleRetention).

const SAMPLE = fileURLToPath(new URL("./fixtures/sample-screen.png", import.meta.url));
const DAY = 86_400_000;

test("on start, old unpinned captures are deleted; pinned and recent ones, and other files, stay; the thread still loads", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "frag-t9-")));
  const caps = join(home, "user-data", "Local", "captures");
  mkdirSync(caps, { recursive: true });
  const age = (name: string, days: number) => {
    const p = join(caps, name);
    if (name.endsWith(".png")) copyFileSync(SAMPLE, p);
    else writeFileSync(p, "notes");
    const t = new Date(Date.now() - days * DAY);
    utimesSync(p, t, t);
    return p;
  };
  const old = age("old.png", 10);
  const pinned = age("pinned.png", 10);
  const recent = age("recent.png", 1);
  const notes = age("notes.txt", 10);
  const dir = join(home, "user-data", "Local", "threads", "session-1");
  mkdirSync(dir, { recursive: true });
  const shot = (id: string, name: string, path: string, extra: object = {}) => ({ id, name, path, takenAt: "2026-12-10T10:00:00.000Z", ...extra });
  writeFileSync(
    join(dir, "thread.json"),
    `${JSON.stringify({
      id: "session-1",
      title: "Session 1",
      scope: "local",
      ownerPc: "PC",
      updatedAt: "2026-12-10T10:00:00.000Z",
      current: "s2",
      shots: [shot("s1", "Shot 1 · 10:00:00 AM", old), shot("s2", "Shot 2 · 10:01:00 AM", pinned, { pinned: true })],
      messages: [{ id: "m1", role: "grant", text: "What was on screen?", at: 1, imagePath: old, imageName: "Shot 1 · 10:00:00 AM" }, { id: "m2", role: "frag", text: "A test window.", at: 2, characterId: "frag", subjectId: "general" }],
    }, null, 2)}\n`,
  );
  const run = await launch({ home });
  try {
    await expect.poll(() => run.app.windows().length).toBe(2);
    const main = await run.app.firstWindow();
    await expect(main.getByTestId("shell")).toBeVisible();
    await expect.poll(() => existsSync(old), { timeout: 10_000 }).toBe(false);
    expect(existsSync(pinned)).toBe(true);
    expect(existsSync(recent)).toBe(true);
    expect(existsSync(notes)).toBe(true);
    // the thread loads; the pruned shot is a placeholder, the pinned one still has its picture and a pressed Pin
    await expect(main.getByText("A test window.")).toBeVisible();
    await expect(main.getByTestId("stage").locator("img")).toBeVisible(); // current = pinned shot
    await main.getByRole("button", { name: /^Show Shot 1/ }).click();
    await expect(main.getByTestId("stage").getByTestId("shot-removed")).toContainText(/removed after 7 days/i);
    await expect(main.getByRole("button", { name: /^Pin Shot 2/ })).toHaveAttribute("aria-pressed", "true");
  } finally {
    await run.close({ keep: true }).catch(() => undefined);
    const { rmSync } = await import("node:fs");
    rmSync(home, { recursive: true, force: true });
  }
});
