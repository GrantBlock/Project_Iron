// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { treeHash } from "../test/t3-helpers";
import { LOCAL, SHARED, SHARED_ROOT, localFiles, sharedFiles } from "../test/t4-fixtures";
import { PNG_RED } from "../test/t5-fixtures";
import { launch } from "./launch";

// T4 round 2 (Lydia), review r1 should-fix 2 and 4 on a real temp Local library and the fake Netting server
// (`xvfb-run -a pnpm e2e:electron`). Contract: test/T4-CONTRACT.md "Round 2". Written before the code.

type Hooked = { __distill?: { state?: () => unknown } };
const item = (page: Page, lib: string, path: string): Locator => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`);
const noteRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("note-row");
const libHeader = (page: Page, lib: string) => page.getByTestId(`library-${lib}`).getByTestId("library-header");
const PUMP = "Projects/Pump skid notes.md";

async function withApp(body: (c: { page: Page; root: string; fake: FakeNetting }) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t4r2-e2e-")));
  const root = join(home, LOCAL.name);
  for (const [p, v] of Object.entries(localFiles())) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === "string" ? v : Buffer.from(v.base64, "base64"));
  }
  const fake = await startFakeNetting();
  for (const [p, v] of Object.entries(sharedFiles())) fake.seed(`${SHARED_ROOT}/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(
    join(home, "user-data", "libraries.json"),
    JSON.stringify({ version: 1, libraries: [{ id: LOCAL.id, name: LOCAL.name, root, scope: "local", isObsidianVault: false }, { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false }] }),
  );
  const session = await launch({ home, env: { DISTILL_NETTING_URL: fake.url, DISTILL_NETTING_TOKEN: fake.token } });
  try {
    const page = await session.app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
    await expect(noteRow(page, SHARED.id, "Specs/Drive spec.md")).toBeVisible();
    await body({ page, root, fake });
  } finally {
    await session.close();
    await fake.stop().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  }
}
const share = async (page: Page) => {
  await noteRow(page, LOCAL.id, PUMP).dragTo(libHeader(page, SHARED.id));
  await page.getByTestId("confirm-dialog").getByRole("button", { name: "Share", exact: true }).click();
};
const trashedNotes = (root: string): string[] => {
  const out: string[] = [];
  const walk = (d: string, rel: string) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!e.name.endsWith(".assets")) walk(join(d, e.name), r);
      } else if (e.name.endsWith(".md")) out.push(r);
    }
  };
  walk(join(root, ".distill", "trash"), "");
  return out;
};

test("Share leaves the Local note and its .assets/ in the Local trash, and Restore brings them back (Planner (A) a)", async () => {
  await withApp(async ({ page, root, fake }) => {
    const text0 = readFileSync(join(root, PUMP), "utf8");
    await share(page);
    await expect(item(page, SHARED.id, "Pump skid notes.md")).toBeVisible();
    expect(existsSync(join(root, PUMP))).toBe(false);
    const trashed = trashedNotes(root);
    expect(trashed).toHaveLength(1);
    expect(trashed[0]).toMatch(/^\d{4}-\d{2}-\d{2}\/Projects\/Pump skid notes\.md$/);
    const base = join(root, ".distill", "trash", trashed[0]);
    expect(readFileSync(base, "utf8")).toBe(text0);
    expect(readFileSync(base.replace(/\.md$/, ".assets/pic.png")).equals(PNG_RED)).toBe(true);
    expect(Buffer.from(fake.read(`${SHARED_ROOT}/Pump skid notes.assets/pic.png`)!).equals(PNG_RED)).toBe(true);
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Trash" });
    await dialog.getByTestId("trash-item").filter({ hasText: "Pump skid notes" }).getByRole("button", { name: "Restore" }).click();
    await page.keyboard.press("Escape");
    await expect(item(page, LOCAL.id, PUMP)).toBeVisible();
    expect(readFileSync(join(root, PUMP), "utf8")).toBe(text0);
    expect(readFileSync(join(root, "Projects", "Pump skid notes.assets", "pic.png")).equals(PNG_RED)).toBe(true);
  });
});

test("a note whose .assets/ holds a symlink is refused: a notice, nothing moves, the link stays (Planner (A) b)", async () => {
  await withApp(async ({ page, root, fake }) => {
    writeFileSync(join(root, "outside.txt"), "not part of the note");
    symlinkSync(join(root, "outside.txt"), join(root, "Projects", "Pump skid notes.assets", "link.png"));
    const disk0 = treeHash(root);
    const host0 = fake.list("");
    await share(page);
    const notice = page.getByTestId("sidebar-notice");
    await expect(notice).toContainText(/not moved/i);
    await expect(notice).toContainText(/assets|attachment/i);
    expect(treeHash(root)).toBe(disk0);
    expect(lstatSync(join(root, "Projects", "Pump skid notes.assets", "link.png")).isSymbolicLink()).toBe(true);
    expect(fake.list("")).toEqual(host0);
    await expect(item(page, LOCAL.id, PUMP)).toBeVisible();
    expect(trashedNotes(root)).toEqual([]);
  });
});

test("a stray .assets/ on the host with other bytes: the notice names the attachments folder, not the note; nothing changes", async () => {
  await withApp(async ({ page, root, fake }) => {
    fake.seed(`${SHARED_ROOT}/Pump skid notes.assets/pic.png`, "a colleague's other picture");
    const disk0 = treeHash(root);
    const host0 = fake.list("");
    await share(page);
    const notice = page.getByTestId("sidebar-notice");
    await expect(notice).toContainText(/pump skid notes\.assets|attachments/i);
    await expect(notice).not.toContainText("“Pump skid notes.md” already exists");
    expect(treeHash(root)).toBe(disk0);
    expect(fake.list("")).toEqual(host0);
    expect(Buffer.from(fake.read(`${SHARED_ROOT}/Pump skid notes.assets/pic.png`)!).toString()).toBe("a colleague's other picture");
  });
});
