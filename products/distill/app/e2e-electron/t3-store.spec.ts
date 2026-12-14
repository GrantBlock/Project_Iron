// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./launch";

// T3 acceptance (Lydia, before the code): the Electron app starts with the Netting host absent, shows the Local library's
// notes and "No Netting host" for the Shared library, with no console errors (`xvfb-run -a pnpm e2e:electron`).
// What the app must provide (test/T3-CONTRACT.md): <userData>/libraries.json read at start; a library list in the left column
// with data-testid library-list, library-<id>, note-row (one per .md file of the Local library, text = file name without .md),
// library-<id>-status ("No Netting host" for a Shared library); __distill.state() with libraries and syncState.
const vault = fileURLToPath(new URL("../test/fixtures/vault", import.meta.url));

type Lib = { id: string; name: string; scope: string; isObsidianVault: boolean; reachable: boolean };
type Win = { __distill?: { state?: () => { syncState: string; libraries: Lib[] } } };

test("starts with no host: Local notes shown, Shared says No Netting host, no console errors", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t3-e2e-")));
  const root = join(home, "Local Vault");
  cpSync(vault, root, { recursive: true });
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(
    join(home, "user-data", "libraries.json"),
    JSON.stringify({
      version: 1,
      libraries: [
        { id: "lib-local", name: "Local Vault", root, scope: "local", isObsidianVault: true },
        { id: "lib-shared", name: "Plant", root: "Shared/Plant", scope: "shared", isObsidianVault: false },
      ],
    }),
  );
  const { app, close } = await launch({ home });
  const errors: string[] = [];
  try {
    const page = await app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as Win).__distill?.state === "function");
    await expect(page.getByTestId("library-list")).toBeVisible();
    await expect(page.getByTestId("library-lib-shared-status")).toHaveText(/No Netting host/);
    const rows = page.getByTestId("library-lib-local").getByTestId("note-row");
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId("library-lib-local").getByText(".obsidian")).toHaveCount(0);
    const s = await page.evaluate(() => (window as unknown as Win).__distill!.state!());
    expect(s.syncState).toBe("no-host");
    expect(s.libraries).toEqual([
      { id: "lib-local", name: "Local Vault", scope: "local", isObsidianVault: true, reachable: true },
      { id: "lib-shared", name: "Plant", scope: "shared", isObsidianVault: false, reachable: false },
    ]);
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  } finally {
    await close();
    rmSync(home, { recursive: true, force: true });
  }
});
