// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { treeHash } from "../test/t3-helpers";
import { LOCAL, ODD_NAMES, SHARED, SHARED_ROOT, localFiles, oddFiles, sharedFiles } from "../test/t4-fixtures";
import { PNG_BLUE, PNG_RED } from "../test/t5-fixtures";
import { launch } from "./launch";

// T4 acceptance (Lydia, before the code): the sidebar on a real temp Local library and a Shared library on the fake Netting server
// (`xvfb-run -a pnpm e2e:electron`). The disk and the host are the judges: bytes, `.assets/`, trash, what stays untouched on Cancel.
// The browser spec (e2e/t4-sidebar.spec.ts) covers the sidebar's behaviour on the fake bridge. Contract: test/T4-CONTRACT.md; the host
// reaches the app through DISTILL_NETTING_URL / DISTILL_NETTING_TOKEN (unpackaged, DISTILL_E2E=1 only).

interface Tab { id: string; path: string | null; title: string }
interface State { tabs: Tab[]; activeTab: string | null; sidebar: { selected: string | null; expanded: string[]; recent: string[]; pinned: string[] }; syncState: string }
type Hooked = { __distill?: { state?: () => State } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const item = (page: Page, lib: string, path: string): Locator => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`);
const noteRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("note-row");
const libHeader = (page: Page, lib: string) => page.getByTestId(`library-${lib}`).getByTestId("library-header");
const confirm = (page: Page) => page.getByTestId("confirm-dialog");
const notice = (page: Page) => page.getByTestId("sidebar-notice");

interface Ctx {
  page: Page;
  home: string;
  root: string;
  fake: FakeNetting | null;
  errors: string[];
  disk: (p: string) => string | null;
  diskBytes: (p: string) => Buffer | null;
  host: (p: string) => Buffer | null;
  /** Library-relative paths of the trash copies of notes on disk. */
  diskTrash: () => string[];
  restart: () => Promise<void>;
}

const HOST_ENV = (f: FakeNetting, token = f.token) => ({ DISTILL_NETTING_URL: f.url, DISTILL_NETTING_TOKEN: token });

async function withApp(opts: { host?: boolean | "stopped" | "badToken"; odd?: boolean }, body: (c: Ctx) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t4-e2e-")));
  const root = join(home, LOCAL.name);
  const files = { ...localFiles(), ...(opts.odd ? oddFiles() : {}) };
  for (const [p, v] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === "string" ? v : Buffer.from(v.base64, "base64"));
  }
  const fake = opts.host ? await startFakeNetting() : null;
  if (fake) for (const [p, v] of Object.entries(sharedFiles())) fake.seed(`${SHARED_ROOT}/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(
    join(home, "user-data", "libraries.json"),
    JSON.stringify({
      version: 1,
      libraries: [
        { id: LOCAL.id, name: LOCAL.name, root, scope: "local", isObsidianVault: false },
        { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false },
      ],
    }),
  );
  const errors: string[] = [];
  const env = (): Record<string, string> => (fake ? HOST_ENV(fake, opts.host === "badToken" ? "not-the-token" : fake.token) : {});
  let session = await launch({ home, env: env() });
  const ctx = {} as Ctx;
  const attach = async () => {
    const page = await session.app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
    ctx.page = page;
  };
  try {
    await attach();
    Object.assign(ctx, {
      home,
      root,
      fake,
      errors,
      disk: (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null),
      diskBytes: (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p)) : null),
      host: (p: string) => {
        const b = fake?.read(`${SHARED_ROOT}/${p}`);
        return b ? Buffer.from(b) : null;
      },
      diskTrash: () => {
        const out: string[] = [];
        const walk = (d: string, rel: string) => {
          if (!existsSync(d)) return;
          for (const e of readdirSync(d, { withFileTypes: true })) {
            const r = rel ? `${rel}/${e.name}` : e.name;
            if (e.isDirectory()) {
              if (!e.name.endsWith(".assets")) walk(join(d, e.name), r);
            } else if (e.name.endsWith(".md")) out.push(`.distill/trash/${r}`);
          }
        };
        walk(join(root, ".distill", "trash"), "");
        return out.sort();
      },
      restart: async () => {
        await session.close({ keep: true });
        session = await launch({ home, env: env() });
        await attach();
      },
    });
    await body(ctx);
    expect(errors, "console errors").toEqual([]);
  } finally {
    await session.close();
    await fake?.stop().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  }
}

async function followLink(page: Page, from: { lib: string; path: string }, label: string) {
  await noteRow(page, from.lib, from.path).click();
  const before = (await state(page)).tabs.length;
  await editor(page).getByText(label, { exact: true }).click();
  await expect.poll(async () => (await state(page)).tabs.length).toBe(before + 1);
  const s = await state(page);
  return s.tabs.find((t) => t.id === s.activeTab)!;
}

test("[T4-1] share, make local, delete and restore on real disk and the fake host: bytes and .assets/ arrive intact, links resolve after each, Cancel changes nothing", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    await expect(noteRow(page, SHARED.id, "Specs/Drive spec.md")).toBeVisible();
    const pump = "Projects/Pump skid notes.md";
    const text0 = c.disk(pump)!;

    // Cancel: nothing on disk or on the host changes.
    const hostBefore = c.fake!.list("");
    const diskBefore = treeHash(c.root);
    await noteRow(page, LOCAL.id, pump).dragTo(libHeader(page, SHARED.id));
    await expect(confirm(page)).toBeVisible();
    await expect(confirm(page)).toContainText(LOCAL.name);
    await expect(confirm(page)).toContainText(/\bPlant\b(?! Notes)/);
    await confirm(page).getByRole("button", { name: "Cancel" }).click();
    await page.waitForTimeout(800);
    expect(treeHash(c.root)).toBe(diskBefore);
    expect(c.fake!.list("")).toEqual(hostBefore);

    // Share.
    await noteRow(page, LOCAL.id, pump).dragTo(libHeader(page, SHARED.id));
    await confirm(page).getByRole("button", { name: "Share", exact: true }).click();
    await expect(item(page, SHARED.id, "Pump skid notes.md")).toBeVisible();
    expect(c.host("Pump skid notes.md")!.toString("utf8")).toBe(text0);
    expect(c.host("Pump skid notes.assets/pic.png")!.equals(PNG_RED)).toBe(true);
    expect(c.disk(pump)).toBeNull();
    expect(c.diskBytes("Projects/Pump skid notes.assets/pic.png")).toBeNull();
    expect((await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Pump skid notes")).path).toBe("Pump skid notes.md");

    // Make local, into a folder.
    await noteRow(page, SHARED.id, "Pump skid notes.md").dragTo(item(page, LOCAL.id, "Archive").getByTestId("folder-row"));
    await expect(confirm(page)).toContainText("Archive");
    await confirm(page).getByRole("button", { name: "Make local", exact: true }).click();
    await expect(item(page, LOCAL.id, "Archive/Pump skid notes.md")).toBeVisible();
    expect(c.disk("Archive/Pump skid notes.md")).toBe(text0);
    expect(c.diskBytes("Archive/Pump skid notes.assets/pic.png")!.equals(PNG_RED)).toBe(true);
    expect(c.host("Pump skid notes.md")).toBeNull();
    expect(c.host("Pump skid notes.assets/pic.png")).toBeNull();
    expect((await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Pump skid notes")).path).toBe("Archive/Pump skid notes.md");

    // Make local the other way: the host's note and its picture come down.
    await noteRow(page, SHARED.id, "Specs/Drive spec.md").dragTo(libHeader(page, LOCAL.id));
    await confirm(page).getByRole("button", { name: "Make local", exact: true }).click();
    await expect(item(page, LOCAL.id, "Drive spec.md")).toBeVisible();
    expect(c.diskBytes("Drive spec.assets/curve.png")!.equals(PNG_BLUE)).toBe(true);
    expect(c.host("Specs/Drive spec.md")).toBeNull();
    expect((await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Drive spec")).path).toBe("Drive spec.md");

    // Delete to the trash (on disk: .distill/trash/<date>/…, with .assets/), then restore.
    await item(page, LOCAL.id, "Archive/Pump skid notes.md").focus();
    await page.keyboard.press("Delete");
    await expect(item(page, LOCAL.id, "Archive/Pump skid notes.md")).toHaveCount(0);
    expect(c.disk("Archive/Pump skid notes.md")).toBeNull();
    const trashed = c.diskTrash();
    // Round 2 rule 4 (ISSUES 43): the Share step left its Local trash copy of Projects/Pump skid notes.md (with .assets/); this delete adds the Archive one.
    const day = trashed[0].split("/")[2];
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(trashed).toEqual([`.distill/trash/${day}/Archive/Pump skid notes.md`, `.distill/trash/${day}/Projects/Pump skid notes.md`]);
    expect(trashed[0]).toMatch(/^\.distill\/trash\/\d{4}-\d{2}-\d{2}\/Archive\/Pump skid notes\.md$/);
    expect(c.diskBytes(trashed[1].replace(/\.md$/, ".assets/pic.png"))!.equals(PNG_RED)).toBe(true);
    expect(c.diskBytes(trashed[0].replace(/\.md$/, ".assets/pic.png"))!.equals(PNG_RED)).toBe(true);
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    // Two trash rows now carry this name (the Share copy and this one): pick the Archive copy by its trash path.
    await page.getByRole("dialog", { name: "Trash" }).locator('[data-testid="trash-item"][data-trash-path$="/Archive/Pump skid notes.md"]').getByRole("button", { name: "Restore" }).click();
    await page.keyboard.press("Escape");
    await expect(item(page, LOCAL.id, "Archive/Pump skid notes.md")).toBeVisible();
    expect(c.disk("Archive/Pump skid notes.md")).toBe(text0);
    expect(c.diskBytes("Archive/Pump skid notes.assets/pic.png")!.equals(PNG_RED)).toBe(true);
    expect(c.diskTrash()).toEqual([`.distill/trash/${day}/Projects/Pump skid notes.md`]);
    expect((await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Pump skid notes")).path).toBe("Archive/Pump skid notes.md");
  });
});

test("rename and move on disk: the note, its .assets/ and the open tab follow; nothing is rewritten", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    const text0 = c.disk("Projects/Pump skid notes.md")!;
    await noteRow(page, LOCAL.id, "Projects/Pump skid notes.md").click();
    await expect(editor(page)).toBeVisible();
    await item(page, LOCAL.id, "Projects/Pump skid notes.md").focus();
    await page.keyboard.press("F2");
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Pump skid B");
    await page.keyboard.press("Enter");
    await expect(item(page, LOCAL.id, "Projects/Pump skid B.md")).toBeVisible();
    expect(c.disk("Projects/Pump skid notes.md")).toBeNull();
    expect(c.disk("Projects/Pump skid B.md")).toBe(text0);
    expect(c.diskBytes("Projects/Pump skid B.assets/pic.png")!.equals(PNG_RED)).toBe(true);
    expect(c.diskBytes("Projects/Pump skid notes.assets/pic.png")).toBeNull();
    expect((await state(page)).tabs.map((t) => t.path)).toEqual(["Projects/Pump skid B.md"]);
    await page.waitForTimeout(1200);
    await expect(page.getByTestId("changed-on-disk")).toHaveCount(0);
    await noteRow(page, LOCAL.id, "Projects/Pump skid B.md").dragTo(item(page, LOCAL.id, "zeta").getByTestId("folder-row"));
    await expect(item(page, LOCAL.id, "zeta/Pump skid B.md")).toBeVisible();
    expect(c.disk("zeta/Pump skid B.md")).toBe(text0);
    expect(c.diskBytes("zeta/Pump skid B.assets/pic.png")!.equals(PNG_RED)).toBe(true);
    expect(c.disk("Projects/Pump skid B.md")).toBeNull();
    await expect.poll(async () => (await state(page)).tabs.map((t) => t.path)).toEqual(["zeta/Pump skid B.md"]);
  });
});

test("[T4-2] Ctrl+N with the host makes the note on the host, in the selected folder, editor focused", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("# Plan A\n\nbody");
    await expect.poll(() => c.host("Plan A.md")?.toString("utf8") ?? "", { timeout: 5000 }).toContain("body");
    expect(c.disk("Plan A.md")).toBeNull();
    await expect(notice(page)).toHaveCount(0);
    await item(page, SHARED.id, "Specs").getByTestId("folder-row").click();
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("# Cable list\n\nbody");
    await expect.poll(() => c.host("Specs/Cable list.md")?.toString("utf8") ?? "", { timeout: 5000 }).toContain("body");
  });
});

test("[T4-2] with no host configured Ctrl+N goes to the first Local library root, with the notice", async () => {
  await withApp({ host: false }, async (c) => {
    const { page } = c;
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toHaveText(/No Netting host/);
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await expect(notice(page)).toContainText(/no netting host/i);
    await page.keyboard.type("# Plan A\n\nbody");
    await expect.poll(() => c.disk("Plan A.md") ?? "", { timeout: 5000 }).toContain("body");
    await expect(item(page, LOCAL.id, "Plan A.md").getByTestId("scope-badge")).toHaveText("Local");
    expect((await state(page)).syncState).toBe("no-host");
  });
});

test("[T4-3] every item has the right badge; Shared items go 'offline' when the fake server stops, Local ones never do", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    await expect(noteRow(page, SHARED.id, "Specs/Drive spec.md")).toBeVisible();
    for (const [lib, badge] of [[LOCAL.id, "Local"], [SHARED.id, "Shared"]]) {
      const items = page.locator(`[data-testid="tree-item"][data-library="${lib}"]`);
      expect(await items.count()).toBeGreaterThan(3);
      for (let i = 0; i < (await items.count()); i++) await expect(items.nth(i).getByTestId("scope-badge")).toHaveText(badge);
    }
    await expect(page.locator('[data-testid="offline-flag"]')).toHaveCount(0);
    await c.fake!.stop();
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toContainText(/offline/i, { timeout: 10000 });
    const shared = page.locator(`[data-testid="tree-item"][data-library="${SHARED.id}"]`);
    expect(await shared.count()).toBeGreaterThan(3);
    for (let i = 0; i < (await shared.count()); i++) await expect(shared.nth(i).getByTestId("offline-flag")).toHaveText("offline");
    await expect(page.locator(`[data-testid="tree-item"][data-library="${LOCAL.id}"] [data-testid="offline-flag"]`)).toHaveCount(0);
    expect((await state(page)).syncState).toBe("offline");
    // Local work goes on.
    await noteRow(page, LOCAL.id, "Index.md").click();
    await expect(editor(page)).toBeVisible();
  });
});

test("a device token the host rejects shows 'sign in again', not 'offline'", async () => {
  await withApp({ host: "badToken" }, async (c) => {
    await expect(c.page.getByTestId(`library-${SHARED.id}-status`)).toHaveText(/sign in again/i, { timeout: 10000 });
    await expect(c.page.getByTestId(`library-${SHARED.id}-status`)).not.toContainText(/offline/i);
  });
});

test("names Distill refuses (colon, trailing space, trailing dot) are shown as unsupported on a real disk, and opening them does nothing", async () => {
  await withApp({ host: false, odd: true }, async (c) => {
    const { page } = c;
    for (const n of [ODD_NAMES.colon, ODD_NAMES.space, ODD_NAMES.folder]) {
      await expect(item(page, LOCAL.id, n), n).toBeVisible();
      await expect(item(page, LOCAL.id, n).getByTestId("unsupported-flag")).toHaveText("unsupported");
    }
    await item(page, LOCAL.id, ODD_NAMES.colon).click();
    await expect(notice(page)).toBeVisible();
    expect((await state(page)).tabs).toEqual([]);
    expect(c.disk(ODD_NAMES.colon)).toBe("# Spec draft\n");
    await noteRow(page, LOCAL.id, "Index.md").click();
    await expect(editor(page)).toBeVisible();
  });
});

test("deleting a re-created note of the same name twice the same day works: two numbered copies in the trash, both restorable", async () => {
  await withApp({ host: false }, async (c) => {
    const { page } = c;
    await item(page, LOCAL.id, "apple.md").focus();
    await page.keyboard.press("Delete");
    await expect(item(page, LOCAL.id, "apple.md")).toHaveCount(0);
    writeFileSync(join(c.root, "apple.md"), "# apple v2\n");
    await expect(noteRow(page, LOCAL.id, "apple.md")).toBeVisible({ timeout: 5000 });
    await item(page, LOCAL.id, "apple.md").focus();
    await page.keyboard.press("Delete");
    await expect(item(page, LOCAL.id, "apple.md")).toHaveCount(0);
    expect(c.diskTrash()).toHaveLength(2);
    expect(c.errors).toEqual([]);
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Trash" });
    await expect(dialog.getByTestId("trash-item").filter({ hasText: "apple" })).toHaveCount(2);
    await dialog.getByTestId("trash-item").filter({ hasText: "apple" }).first().getByRole("button", { name: "Restore" }).click();
    await expect(dialog.getByTestId("trash-item").filter({ hasText: "apple" })).toHaveCount(1);
    expect(c.disk("apple.md")).toMatch(/^# apple/);
    await page.keyboard.press("Escape");
    expect(c.errors).toEqual([]);
  });
});

test("Delete forever (Local trash) asks first; Cancel keeps the files, the confirmation removes the note and its .assets/ from the disk", async () => {
  await withApp({ host: false }, async (c) => {
    const { page } = c;
    await item(page, LOCAL.id, "Projects/Pump skid notes.md").focus();
    await page.keyboard.press("Delete");
    await expect(item(page, LOCAL.id, "Projects/Pump skid notes.md")).toHaveCount(0);
    const trashed = c.diskTrash()[0];
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    const row = page.getByRole("dialog", { name: "Trash" }).getByTestId("trash-item").filter({ hasText: "Pump skid notes" });
    await row.getByRole("button", { name: "Delete forever" }).click();
    await confirm(page).getByRole("button", { name: "Cancel" }).click();
    expect(c.disk(trashed)).not.toBeNull();
    await row.getByRole("button", { name: "Delete forever" }).click();
    await confirm(page).getByRole("button", { name: "Delete forever" }).click();
    await expect(row).toHaveCount(0);
    expect(c.disk(trashed)).toBeNull();
    expect(c.diskBytes(trashed.replace(/\.md$/, ".assets/pic.png"))).toBeNull();
  });
});

test("changes made by other programs show up in the tree; collapse state, Pinned and Recent survive a restart", async () => {
  await withApp({ host: false }, async (c) => {
    const { page } = c;
    writeFileSync(join(c.root, "Fresh note.md"), "# Fresh note\n");
    await expect(noteRow(page, LOCAL.id, "Fresh note.md")).toBeVisible({ timeout: 5000 });
    rmSync(join(c.root, "Fresh note.md"));
    await expect(item(page, LOCAL.id, "Fresh note.md")).toHaveCount(0, { timeout: 5000 });

    await noteRow(page, LOCAL.id, "Index.md").click();
    await noteRow(page, LOCAL.id, "Line 3 guides.md").click();
    await item(page, LOCAL.id, "apple.md").click({ button: "right" });
    await page.getByRole("menu", { name: "Actions" }).getByRole("menuitem", { name: "Pin", exact: true }).click();
    await item(page, LOCAL.id, "Projects").getByTestId("folder-row").click();
    await page.getByTestId("group-toggle-shared").click();
    const before = (await state(page)).sidebar;
    expect(before.recent.slice(0, 2)).toEqual(["lib-local:Line 3 guides.md", "lib-local:Index.md"]);
    expect(before.pinned).toEqual(["lib-local:apple.md"]);
    expect(before.expanded).not.toContain("lib-local:Projects");
    expect(before.expanded).not.toContain("group:shared");
    await c.restart();
    const after = (await state(c.page)).sidebar;
    expect(after.recent).toEqual(before.recent);
    expect(after.pinned).toEqual(before.pinned);
    expect(after.expanded.slice().sort()).toEqual(before.expanded.slice().sort());
    await expect(c.page.getByTestId("recent-item").first()).toHaveText("Line 3 guides");
    await expect(c.page.getByTestId("pinned-item")).toHaveText("apple");
    await expect(item(c.page, LOCAL.id, "Projects/Pump skid notes.md")).toHaveCount(0);
  });
});

// T7 round 2 (Lydia, review r1 should-fix 5): T4 rule 6, "selected" persists per device across a real restart (a guard: nothing enforced it).
test("the selected note and the selected folder are remembered across a restart", async () => {
  await withApp({ host: false }, async (c) => {
    await noteRow(c.page, LOCAL.id, "Index.md").click();
    expect((await state(c.page)).sidebar.selected).toBe("lib-local:Index.md");
    await c.restart();
    await expect(noteRow(c.page, LOCAL.id, "Index.md")).toBeVisible();
    expect((await state(c.page)).sidebar.selected).toBe("lib-local:Index.md");
    await expect(item(c.page, LOCAL.id, "Index.md")).toHaveAttribute("aria-selected", "true");

    await item(c.page, LOCAL.id, "Projects").getByTestId("folder-row").click();
    expect((await state(c.page)).sidebar.selected).toBe("lib-local:Projects");
    await c.restart();
    await expect(item(c.page, LOCAL.id, "Projects")).toBeVisible();
    expect((await state(c.page)).sidebar.selected).toBe("lib-local:Projects");
    await expect(item(c.page, LOCAL.id, "Projects")).toHaveAttribute("aria-selected", "true");
  });
});
