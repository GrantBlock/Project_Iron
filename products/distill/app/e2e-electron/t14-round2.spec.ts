// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeNetting } from "../test/fake-netting";
import { SHARED, SHARED_ROOT, hostPath, sharedFiles } from "../test/t8-fixtures";
import { launch } from "./launch";

// T14 round 2 (Lydia, before the code), review r1, in the real app (`xvfb-run -a pnpm e2e:electron`): must-fix 2 (start-up does not wait for a slow
// Shared host) and should-fix 5 (a relative DISTILL_FAKE_CREDENTIALS_FILE is refused loudly). Contract: test/T14-CONTRACT.md "Round 2".
test.describe.configure({ timeout: 120_000 });

type LibState = { id: string; name: string; scope: string; status: string; reachable: boolean };
type Hooked = { __distill?: { state?: () => { libraries: LibState[]; settings: unknown; sync: { state: string } } } };
const appDir = fileURLToPath(new URL("..", import.meta.url));

async function startWith(opts: { host: Awaited<ReturnType<typeof startFakeNetting>> | null; shared: boolean }) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t14r2-")));
  const creds = realpathSync(mkdtempSync(join(tmpdir(), "distill-t14r2-creds-")));
  const userData = join(home, "user-data");
  const localRoot = join(home, "Plant Notes");
  mkdirSync(userData, { recursive: true });
  mkdirSync(localRoot, { recursive: true });
  writeFileSync(join(localRoot, "Alpha.md"), "# Alpha\n\nFirst note text here.\n");
  const libs: unknown[] = [{ id: "lib-local", name: "Plant Notes", root: localRoot, scope: "local", isObsidianVault: false }];
  if (opts.shared) libs.push({ id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false });
  writeFileSync(join(userData, "libraries.json"), JSON.stringify({ version: 1, libraries: libs }));
  const env: Record<string, string> = { DISTILL_PC_NAME: "pc-1", DISTILL_FAKE_CREDENTIALS_FILE: join(creds, "fake-credentials.json") };
  if (opts.host) Object.assign(env, { DISTILL_NETTING_URL: opts.host.url, DISTILL_NETTING_TOKEN: opts.host.token });
  const session = await launch({ home, env });
  const t0 = Date.now(); // the window exists; how long until the page has drawn and the hook answers
  const page = await session.app.firstWindow();
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function", undefined, { timeout: 30_000 });
  const readyMs = Date.now() - t0;
  const state = () => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
  const close = async () => {
    await session.close();
    rmSync(creds, { recursive: true, force: true });
  };
  return { page, state, readyMs, close };
}

test("[T14r2-1] start-up does not wait for the Shared host: with the host answering 6 s late the app is ready within 1.5 s (A), Local libraries are listed, and the Shared library arrives when the probe answers", async () => {
  const host = await startFakeNetting();
  for (const [p, text] of Object.entries(sharedFiles())) host.seed(hostPath(p), text, { pc: "pc-3" });
  try {
    // The baseline on this machine: the same app with no Shared library at all.
    const base = await startWith({ host: null, shared: false });
    const baseMs = base.readyMs;
    await base.close();
    host.setDelay(6000);
    const a = await startWith({ host, shared: true });
    try {
      const s = await a.state();
      expect(s.libraries.map((l) => l.id), "Local libraries are listed in the first state()").toContain("lib-local");
      expect(s.settings, "state().settings is there").toBeTruthy();
      expect(a.readyMs, `ready (hook answers) in ${a.readyMs} ms; the no-Shared baseline here was ${baseMs} ms`).toBeLessThanOrEqual(1500);
      expect(a.readyMs, "no more than 1 s above the no-Shared start on this machine").toBeLessThanOrEqual(baseMs + 1000);
      await expect(a.page.getByTestId("status-bar"), "the shell is drawn").toBeVisible();
      await expect(a.page.locator(`[data-testid="tree-item"][data-library="lib-local"][data-path="Alpha.md"]`), "the Local note is listed in the tree").toBeVisible({ timeout: 5000 });
      // The Shared library: not reachable at first (no answer yet), then online once the probe answers; it never blocked the start.
      await expect
        .poll(async () => (await a.state()).libraries.find((l) => l.id === SHARED.id)?.status, { timeout: 40_000, message: "the Shared library is updated when the probe answers" })
        .toBe("online");
      await expect(a.page.getByTestId("sync-pill")).toHaveText("Synced", { timeout: 40_000 });
    } finally {
      await a.close();
    }
  } finally {
    await host.stop().catch(() => undefined);
  }
});

test("[T14r2-2] a relative DISTILL_FAKE_CREDENTIALS_FILE is refused loudly: the app exits with an error, or logs an error that names the variable; it never quietly uses the real store", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t14r2-rel-")));
  const userData = join(home, "user-data");
  mkdirSync(userData, { recursive: true });
  const electronBin = createRequire(import.meta.url)("electron") as string;
  const run = async (fileValue: string) => {
    const out: string[] = [];
    let exit: number | null | undefined;
    const child = spawn(electronBin, [appDir, `--user-data-dir=${userData}`, "--no-sandbox"], {
      env: { ...process.env, DISTILL_E2E: "1", DISTILL_FAKE_CREDENTIALS_FILE: fileValue, DISTILL_DEV_URL: "" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (d: Buffer) => out.push(String(d)));
    child.stderr.on("data", (d: Buffer) => out.push(String(d)));
    child.on("exit", (code) => (exit = code));
    const started = Date.now();
    while (exit === undefined && Date.now() - started < 12_000) await new Promise((r) => setTimeout(r, 200));
    const stillRunning = exit === undefined;
    if (stillRunning) child.kill();
    await new Promise((r) => setTimeout(r, 500));
    return { text: out.join(""), exit, stillRunning };
  };
  try {
    const bad = await run("relative/fake-credentials.json");
    const refused = !bad.stillRunning && bad.exit !== 0;
    const logged = /DISTILL_FAKE_CREDENTIALS_FILE/.test(bad.text) && /absolute|relative|refus|invalid|must/i.test(bad.text);
    expect(refused || logged, `exit ${String(bad.exit)}; the output did not name DISTILL_FAKE_CREDENTIALS_FILE with a reason:\n${bad.text.slice(0, 500)}`).toBe(true);
    expect(existsSync(join(process.cwd(), "relative")), "nothing was created at the relative path").toBe(false);
    // Control: an absolute path is accepted silently (no such complaint, and the app runs).
    const good = await run(join(home, "fake-credentials.json"));
    expect(good.text).not.toMatch(/DISTILL_FAKE_CREDENTIALS_FILE/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
