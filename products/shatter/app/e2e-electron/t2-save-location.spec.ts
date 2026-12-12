import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { launch } from "./launch";

// T2 acceptance (Lydia, written before the app): in the desktop app the save location setting decides where
// session.json is written (`xvfb-run -a pnpm e2e:electron`).
//
// What the app must provide:
//   - settings.json in the user-data folder (src/native/settings.ts) gains `saveLocation: string`
//     ("" = the default <home>/Shatter/sessions (A), home = app.getPath("home"): %USERPROFILE% on Windows); read on
//     start. launch({ settings }) pre-writes the file before the app starts.
//   - In the desktop app (Shatter host mode) the Sessions list goes through the main process: "New session" in the
//     left panel (<aside aria-label="Sessions">) creates <saveLocation>/<slug>/session.json (+ shortcuts.json,
//     summaries/, clips/) through src/native/host/storage.ts; session.json's id and name are the hook's
//     activeSession and its name (reference/HOOK.md: sessions, activeSession).
//   - Whatever the main process starts for the host (the server on settings.port) must not stop the window when no
//     access password is set yet; the tests give a free high port.

type Sess = { id: string; name: string };
type Hooked = { __shatter?: { state?: () => { sessions: Sess[]; activeSession: string | null } } };

const freePort = () => 40000 + Math.floor(Math.random() * 20000);

async function newSessionIn(page: Page): Promise<Sess> {
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__shatter?.state === "function");
  await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
  await page.waitForFunction(() => (window as unknown as Hooked).__shatter!.state!().activeSession !== null, undefined, { timeout: 5000 });
  return page.evaluate(() => {
    const st = (window as unknown as Hooked).__shatter!.state!();
    return st.sessions.find((s) => s.id === st.activeSession)!;
  });
}

/** The one folder under `root` whose session.json has this id (waits up to 5 s for the write). */
async function folderWith(root: string, id: string): Promise<string> {
  let found: string[] = [];
  await expect
    .poll(
      () => {
        if (!existsSync(root)) return 0;
        found = readdirSync(root).filter((d) => {
          const f = join(root, d, "session.json");
          if (!existsSync(f)) return false;
          try {
            return (JSON.parse(readFileSync(f, "utf8")) as { id?: unknown }).id === id;
          } catch {
            return false;
          }
        });
        return found.length;
      },
      { timeout: 5000, message: `one <slug>/session.json with id ${id} under ${root}` },
    )
    .toBe(1);
  return found[0];
}

test("New session writes <saveLocation>/<slug>/session.json where the save location setting says", async () => {
  const { app, home, userHome, close } = await launch({
    isolateHome: true,
    settings: (h) => ({ mode: "host", port: freePort(), host: "", saveLocation: join(h, "chosen location") }),
  });
  try {
    const s = await newSessionIn(await app.firstWindow());
    const root = join(home, "chosen location");
    const slug = await folderWith(root, s.id);
    const dir = join(root, slug);
    expect(JSON.parse(readFileSync(join(dir, "session.json"), "utf8"))).toMatchObject({ id: s.id, name: s.name, slug });
    expect(readdirSync(dir).sort()).toEqual(["clips", "session.json", "shortcuts.json", "summaries"]);
    // Nothing went to the default location.
    expect(existsSync(join(userHome, "Shatter", "sessions"))).toBe(false);
  } finally {
    await close();
  }
});

test("with no save location set, sessions go to <home>/Shatter/sessions (A)", async () => {
  const { app, home, userHome, close } = await launch({ isolateHome: true, settings: { mode: "host", port: freePort(), host: "" } });
  try {
    const s = await newSessionIn(await app.firstWindow());
    const root = join(userHome, "Shatter", "sessions");
    const slug = await folderWith(root, s.id);
    expect(JSON.parse(readFileSync(join(root, slug, "session.json"), "utf8"))).toMatchObject({ id: s.id, name: s.name });
    expect(existsSync(join(home, "chosen location"))).toBe(false);
  } finally {
    await close();
  }
});
