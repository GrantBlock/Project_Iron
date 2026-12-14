// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fake4, installFakeBridge4 } from "../test/t4-fake-bridge";
import { CONVEYOR, INDEX, LOCAL, SHARED, SHOP, t4Seed, type SeedOptions } from "../test/t4-fixtures";
import { PNG_RED } from "../test/t5-fixtures";

// T4 acceptance (Lydia, before the code): the left sidebar in the browser build (`pnpm e2e`), on the in-memory multi-library
// bridge of test/t4-fake-bridge.ts (Local "Plant Notes" and "Shop notes", Shared "Plant"). The contract (bridge members, test ids,
// keys, `state().sidebar`) is test/T4-CONTRACT.md. Real disk and the fake Netting server: e2e-electron/t4-sidebar.spec.ts.
// Waits are polls; the only timed waits prove an absence, capped at 1.5 s. Ticket T4 Acceptance bullets are marked [T4-n].

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 } });

interface Tab { id: string; path: string | null; title: string; dirty: boolean; view: string }
interface Sidebar { selected: string | null; expanded: string[]; recent: string[]; pinned: string[] }
interface State { tabs: Tab[]; activeTab: string | null; sidebar: Sidebar; libraries: { id: string; scope: string; reachable: boolean }[]; syncState: string }
type Hooked = { __distill?: { state?: () => State } };

const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const sb = async (page: Page) => (await state(page)).sidebar;
const left = (page: Page) => page.locator('[data-col="left"]');
const editor = (page: Page) => page.getByTestId("editor");
const item = (page: Page, lib: string, path: string): Locator => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`);
const noteRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("note-row");
const folderRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("folder-row");
const libHeader = (page: Page, lib: string) => page.getByTestId(`library-${lib}`).getByTestId("library-header");
const notice = (page: Page) => page.getByTestId("sidebar-notice");
const menu = (page: Page) => page.getByRole("menu", { name: "Actions" });
const confirm = (page: Page) => page.getByTestId("confirm-dialog");

async function boot(page: Page, opts: SeedOptions = {}) {
  await page.addInitScript(installFakeBridge4, t4Seed(opts));
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
  return fake4(page);
}
async function openNote(page: Page, lib: string, path: string) {
  await noteRow(page, lib, path).click();
  await expect
    .poll(async () => {
      const s = await state(page);
      return s.tabs.find((t) => t.id === s.activeTab)?.path;
    })
    .toBe(path);
  await expect(editor(page)).toBeVisible();
}
async function actions(page: Page, target: Locator, name: string) {
  await target.click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  await menu(page).getByRole("menuitem", { name, exact: true }).click();
}
/** Open `from`, click the [[link]] labelled `label`, and say which tab is now active. */
async function followLink(page: Page, from: { lib: string; path: string }, label: string) {
  await openNote(page, from.lib, from.path);
  const before = (await state(page)).tabs.length;
  await editor(page).getByText(label, { exact: true }).click();
  await expect.poll(async () => (await state(page)).tabs.length).toBe(before + 1);
  const s = await state(page);
  const tab = s.tabs.find((t) => t.id === s.activeTab)!;
  return tab;
}
async function stays(page: Page, check: () => Promise<boolean>, ms = 1500) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    expect(await check()).toBe(true);
    await page.waitForTimeout(100);
  }
}
const visiblePaths = (page: Page, lib: string) => page.locator(`[data-testid="tree-item"][data-library="${lib}"]`).evaluateAll((els) => els.map((e) => e.getAttribute("data-path")));

test.describe("layout and tree", () => {
  test("top to bottom: header row, New note, Quick open, Search, Recent, Pinned, LOCAL, SHARED, Tags, Appearance", async ({ page }) => {
    await boot(page);
    const ys = [
      page.getByTestId("app-header"),
      page.getByTestId("new-note"),
      page.getByTestId("quick-open"),
      left(page).getByRole("button", { name: "Search" }),
      page.getByTestId("sidebar-recent"),
      page.getByTestId("sidebar-pinned"),
      left(page).getByRole("heading", { name: "LOCAL", exact: true }),
      left(page).getByRole("heading", { name: "SHARED", exact: true }),
      left(page).getByRole("heading", { name: "Tags", exact: true }),
      left(page).getByRole("button", { name: "Appearance" }),
    ];
    let last = -1;
    for (const l of ys) {
      await expect(l).toBeVisible();
      const b = (await l.boundingBox())!;
      expect(b.y, "below the one before").toBeGreaterThanOrEqual(last - 1);
      last = b.y;
      expect(b.x + b.width).toBeLessThanOrEqual(282);
    }
    await expect(page.getByTestId("sidebar-recent").getByRole("heading", { name: "Recent" })).toBeVisible();
    await expect(page.getByTestId("sidebar-pinned").getByRole("heading", { name: "Pinned" })).toBeVisible();
    await expect(page.getByTestId("empty-recent")).toBeVisible();
    await expect(page.getByTestId("empty-pinned")).toBeVisible();
    await expect(page.getByTestId("quick-open")).toContainText(/Ctrl K/);
    await expect(page.getByRole("button", { name: "Quick open" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "New note", exact: true })).toBeEnabled();
  });

  test("LOCAL holds the two Local libraries and SHARED the Shared one, each header with its badge", async ({ page }) => {
    await boot(page);
    const order = await page.locator('[data-testid="library-list"] [data-testid^="library-lib-"]:not([data-testid$="-status"])').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(order).toEqual(["library-lib-local", "library-lib-shop", "library-lib-shared"]);
    const ys = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    const hy = async (name: string) => (await left(page).getByRole("heading", { name, exact: true }).boundingBox())!.y;
    expect(await hy("LOCAL")).toBeLessThan(await ys("library-lib-local"));
    expect(await ys("library-lib-shop")).toBeLessThan(await hy("SHARED"));
    expect(await hy("SHARED")).toBeLessThan(await ys("library-lib-shared"));
    for (const [id, name, scope, badge] of [[LOCAL.id, LOCAL.name, "local", "Local"], [SHOP.id, SHOP.name, "local", "Local"], [SHARED.id, SHARED.name, "shared", "Shared"]]) {
      const h = libHeader(page, id);
      await expect(h).toHaveAttribute("data-scope", scope);
      await expect(h).toContainText(name);
      await expect(h.getByTestId("scope-badge")).toHaveText(badge);
    }
    await expect(page.getByTestId("empty-local")).toHaveCount(0);
    await expect(page.getByTestId("empty-shared")).toHaveCount(0);
  });

  test("[T4-3] every note and folder shows the right badge, Local or Shared", async ({ page }) => {
    await boot(page);
    for (const [lib, badge] of [[LOCAL.id, "Local"], [SHOP.id, "Local"], [SHARED.id, "Shared"]]) {
      const items = page.locator(`[data-testid="tree-item"][data-library="${lib}"]`);
      expect(await items.count(), lib).toBeGreaterThan(2);
      for (let i = 0; i < (await items.count()); i++) await expect(items.nth(i).getByTestId("scope-badge"), `${lib} item ${i}`).toHaveText(badge);
      expect(await items.evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")))).toEqual(expect.arrayContaining(["note", "folder"]));
    }
    // A note's label is exactly its file name without .md (the T3 / T5 id), the badge is not part of it.
    await expect(noteRow(page, LOCAL.id, "Index.md")).toHaveText("Index");
    await expect(folderRow(page, LOCAL.id, "Projects")).toHaveText("Projects");
    await expect(page.getByTestId("note-row").filter({ hasText: /^Handbook$/ })).toHaveCount(1);
  });

  test("folders first, then notes, each by name ignoring case; .assets folders and other files are not listed", async ({ page }) => {
    await boot(page);
    const paths = await visiblePaths(page, LOCAL.id);
    expect(paths.filter((p) => !p!.includes("/"))).toEqual(["Archive", "Projects", "zeta", "apple.md", "Index.md", "Line 3 guides.md"]);
    expect(paths.filter((p) => p!.startsWith("Projects/"))).toEqual(["Projects/Deep", "Projects/Conveyor retrofit.md", "Projects/Pump skid notes.md"]);
    expect(paths.some((p) => /\.assets$|\.png$/.test(p!))).toBe(false);
    // DOM order is visual order: the folder's children sit right under it.
    const order = await page.locator(`[data-testid="tree-item"][data-library="${LOCAL.id}"]`).evaluateAll((els) => els.map((e) => [e.getAttribute("data-path"), e.getBoundingClientRect().y] as const));
    for (let i = 1; i < order.length; i++) expect(order[i][1]).toBeGreaterThanOrEqual(order[i - 1][1]);
    expect(paths.indexOf("Archive/Old plan.md")).toBe(paths.indexOf("Archive") + 1);
  });

  test("folders are listed lazily: the top level is open at first, a deeper folder is listed only when opened", async ({ page }) => {
    const f = await boot(page);
    const calls = (await f.listCalls()).map((c) => `${c.library}:${c.folder}`);
    expect(calls).toContain("lib-local:");
    expect(calls).toContain("lib-local:Projects");
    expect(calls).not.toContain("lib-local:Projects/Deep");
    await expect(item(page, LOCAL.id, "Projects/Deep/Wiring.md")).toHaveCount(0);
    await expect(folderRow(page, LOCAL.id, "Projects/Deep")).toBeVisible();
    await folderRow(page, LOCAL.id, "Projects/Deep").click();
    await expect(noteRow(page, LOCAL.id, "Projects/Deep/Wiring.md")).toBeVisible();
    expect((await f.listCalls()).map((c) => `${c.library}:${c.folder}`)).toContain("lib-local:Projects/Deep");
    await expect(item(page, LOCAL.id, "Projects/Deep")).toHaveAttribute("aria-expanded", "true");
    await folderRow(page, LOCAL.id, "Projects/Deep").click();
    await expect(item(page, LOCAL.id, "Projects/Deep/Wiring.md")).toHaveCount(0);
    await expect(item(page, LOCAL.id, "Projects/Deep")).toHaveAttribute("aria-expanded", "false");
  });

  test("groups, libraries and folders collapse; the state is in state().sidebar and is remembered per device", async ({ page }) => {
    await boot(page);
    const s0 = await sb(page);
    expect(s0).toMatchObject({ selected: null, recent: [], pinned: [] });
    for (const k of ["group:local", "group:shared", "lib-local:", "lib-shop:", "lib-shared:", "lib-local:Projects", "lib-shared:Specs"]) expect(s0.expanded, k).toContain(k);
    expect(s0.expanded).not.toContain("lib-local:Projects/Deep");
    await folderRow(page, LOCAL.id, "Projects").click();
    await folderRow(page, LOCAL.id, "Projects/Deep").waitFor({ state: "detached" });
    await page.getByTestId("group-toggle-shared").click();
    await expect(page.getByTestId(`library-${SHARED.id}`)).toHaveCount(0);
    await libHeader(page, SHOP.id).click();
    await expect(item(page, SHOP.id, "Printers")).toHaveCount(0);
    const s1 = await sb(page);
    expect(s1.expanded).not.toContain("lib-local:Projects");
    expect(s1.expanded).not.toContain("group:shared");
    expect(s1.expanded).not.toContain("lib-shop:");
    expect(s1.expanded).toContain("lib-local:Archive");
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
    expect((await sb(page)).expanded.slice().sort()).toEqual(s1.expanded.slice().sort());
    await expect(item(page, LOCAL.id, "Projects/Pump skid notes.md")).toHaveCount(0);
    await expect(page.getByTestId("group-toggle-shared")).toHaveAttribute("aria-expanded", "false");
    await expect(item(page, SHOP.id, "Printers")).toHaveCount(0);
    await page.getByTestId("group-toggle-shared").click();
    await expect(page.getByTestId(`library-${SHARED.id}`)).toBeVisible();
  });

  test("the sidebar follows other programs: a file created or deleted outside appears and disappears", async ({ page }) => {
    const f = await boot(page);
    await f.external(LOCAL.id, "Fresh note.md", "# Fresh note\n");
    await expect(noteRow(page, LOCAL.id, "Fresh note.md")).toBeVisible({ timeout: 4000 });
    await f.externalDelete(LOCAL.id, "Fresh note.md");
    await expect(item(page, LOCAL.id, "Fresh note.md")).toHaveCount(0, { timeout: 4000 });
    await f.external(SHARED.id, "Specs/Cable list.md", "# Cable list\n");
    await expect(noteRow(page, SHARED.id, "Specs/Cable list.md")).toBeVisible({ timeout: 4000 });
  });

  test("names Distill refuses are shown as unsupported, not hidden, and cannot be opened", async ({ page }) => {
    await boot(page, { odd: true });
    for (const [path, kind] of [["Spec: draft.md", "note"], ["Trailing.md ", "note"], ["Old stuff.", "folder"]]) {
      const it = item(page, LOCAL.id, path);
      await expect(it, path).toBeVisible();
      await expect(it).toHaveAttribute("data-unsupported", "true");
      await expect(it).toHaveAttribute("data-kind", kind);
      await expect(it.getByTestId("unsupported-flag")).toHaveText("unsupported");
      await expect(it.getByTestId("note-row")).toHaveCount(0);
      await expect(it.getByTestId("folder-row")).toHaveCount(0);
    }
    await expect(item(page, LOCAL.id, "Index.md").getByTestId("unsupported-flag")).toHaveCount(0);
    await item(page, LOCAL.id, "Spec: draft.md").click();
    await expect(notice(page)).toBeVisible();
    expect((await state(page)).tabs).toEqual([]);
    await item(page, LOCAL.id, "Old stuff.").click();
    await expect(item(page, LOCAL.id, "Old stuff./Inner.md")).toHaveCount(0);
    // The supported notes still work.
    await openNote(page, LOCAL.id, "Index.md");
  });
});

test.describe("New note", () => {
  test("[T4-2] Ctrl+N makes a Shared note, editor focused, saved in the Shared library root", async ({ page }) => {
    const f = await boot(page);
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("# Plan A\n\nbody");
    await expect.poll(() => f.notes(SHARED.id), { timeout: 5000 }).toContain("Plan A.md");
    expect(await f.notes(LOCAL.id)).not.toContain("Plan A.md");
    await expect(noteRow(page, SHARED.id, "Plan A.md")).toBeVisible();
    await expect(item(page, SHARED.id, "Plan A.md").getByTestId("scope-badge")).toHaveText("Shared");
    await expect(notice(page)).toHaveCount(0);
    expect((await sb(page)).recent[0]).toBe("lib-shared:Plan A.md");
  });

  test("[T4-2] the New note button does the same as Ctrl+N", async ({ page }) => {
    const f = await boot(page);
    await page.getByTestId("new-note").click();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("# Plan B\n\nbody");
    await expect.poll(() => f.notes(SHARED.id), { timeout: 5000 }).toContain("Plan B.md");
  });

  test("[T4-2] with a folder selected, Ctrl+N makes the note in that folder (Shared or Local)", async ({ page }) => {
    const f = await boot(page);
    await folderRow(page, SHARED.id, "Meetings").click();
    expect((await sb(page)).selected).toBe("lib-shared:Meetings");
    await expect(item(page, SHARED.id, "Meetings")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("# Agenda\n\nbody");
    await expect.poll(() => f.notes(SHARED.id), { timeout: 5000 }).toContain("Meetings/Agenda.md");
    // Selecting a folder of a Local library: the note goes there, Local (A: the selected folder wins over the default scope).
    await folderRow(page, LOCAL.id, "Archive").click();
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("# Closed job\n\nbody");
    await expect.poll(() => f.notes(LOCAL.id), { timeout: 5000 }).toContain("Archive/Closed job.md");
    await expect(item(page, LOCAL.id, "Archive/Closed job.md").getByTestId("scope-badge")).toHaveText("Local");
  });

  test("[T4-2] with a note selected the new note goes in that note's folder", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, SHARED.id, "Specs/Drive spec.md");
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("# Cable list\n\nbody");
    await expect.poll(() => f.notes(SHARED.id), { timeout: 5000 }).toContain("Specs/Cable list.md");
  });

  test("[T4-2] with no Netting host Ctrl+N goes to the first Local library root and a one-line notice says why", async ({ page }) => {
    const f = await boot(page, { host: "no-host" });
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toHaveText(/No Netting host/);
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await expect(notice(page)).toContainText(/no netting host/i);
    await expect(notice(page)).toContainText(LOCAL.name);
    expect((await notice(page).innerText()).trim().split("\n")).toHaveLength(1);
    await page.keyboard.type("# Plan A\n\nbody");
    await expect.poll(() => f.notes(LOCAL.id), { timeout: 5000 }).toContain("Plan A.md");
    expect(await f.notes(SHOP.id)).not.toContain("Plan A.md");
    await expect(item(page, LOCAL.id, "Plan A.md").getByTestId("scope-badge")).toHaveText("Local");
  });

  test("New note in the context menu of a folder puts the editor in focus and the note in that folder", async ({ page }) => {
    const f = await boot(page);
    await actions(page, item(page, LOCAL.id, "Projects"), "New note");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("# Valve list\n\nbody");
    await expect.poll(() => f.notes(LOCAL.id), { timeout: 5000 }).toContain("Projects/Valve list.md");
  });

  test("New folder in the menu: a textbox, Enter creates it (listed first, with its badge), Escape cancels", async ({ page }) => {
    const f = await boot(page);
    await actions(page, item(page, SHARED.id, "Specs"), "New folder");
    await expect(page.getByTestId("inline-input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("inline-input")).toHaveCount(0);
    expect((await f.ops()).filter((o) => o.op === "mkdir")).toEqual([]);
    await actions(page, item(page, SHARED.id, "Specs"), "New folder");
    await page.keyboard.type("Drawings");
    await page.keyboard.press("Enter");
    await expect(item(page, SHARED.id, "Specs/Drawings")).toBeVisible();
    await expect(item(page, SHARED.id, "Specs/Drawings").getByTestId("scope-badge")).toHaveText("Shared");
    expect((await f.ops()).filter((o) => o.op === "mkdir").map((o) => [o.library, o.path])).toEqual([[SHARED.id, "Specs/Drawings"]]);
    const paths = await visiblePaths(page, SHARED.id);
    expect(paths.indexOf("Specs/Drawings")).toBeLessThan(paths.indexOf("Specs/Drive spec.md"));
  });

  test("Quick open (button and Ctrl+K) opens the palette", async ({ page }) => {
    const f = await boot(page);
    const palette = page.getByTestId("quick-palette");
    await page.getByTestId("quick-open").click();
    await expect(palette).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    await page.locator('[data-col="view"]').click();
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    await expect(notice(page)).toBeHidden(); // no stub notice
    expect((await f.ops())).toEqual([]);
  });
});

test.describe("rename, delete, trash", () => {
  test("[T4-1] F2 renames in place: file, .assets/, tree and open tab follow, no stale write", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL.id, "Projects/Pump skid notes.md");
    await f.clearOps();
    const row = item(page, LOCAL.id, "Projects/Pump skid notes.md");
    await row.focus();
    await page.keyboard.press("F2");
    const input = page.getByTestId("inline-input");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Pump skid notes");
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Pump skid notes B");
    await page.keyboard.press("Enter");
    await expect(noteRow(page, LOCAL.id, "Projects/Pump skid notes B.md")).toHaveText("Pump skid notes B");
    await expect(item(page, LOCAL.id, "Projects/Pump skid notes.md")).toHaveCount(0);
    expect(await f.notes(LOCAL.id)).toContain("Projects/Pump skid notes B.md");
    expect(await f.notes(LOCAL.id)).not.toContain("Projects/Pump skid notes.md");
    expect(await f.assets(LOCAL.id, "Projects/Pump skid notes.md")).toEqual([]);
    expect(await f.assets(LOCAL.id, "Projects/Pump skid notes B.md")).toEqual(["Projects/Pump skid notes B.assets/pic.png"]);
    expect(await f.base64(LOCAL.id, "Projects/Pump skid notes B.assets/pic.png")).toBe(PNG_RED.toString("base64"));
    expect((await state(page)).tabs.map((t) => t.path)).toEqual(["Projects/Pump skid notes B.md"]);
    // T6: the linking notes are rewritten (link text only); no write may reach the renamed note's old or new path.
    const own = new Set(["Projects/Pump skid notes.md", "Projects/Pump skid notes B.md"]);
    await stays(page, async () => (await page.getByTestId("changed-on-disk").count()) === 0 && (await f.ops()).filter((o) => o.op === "write" && own.has(o.path)).length === 0, 1000);
    for (const p of ["Index.md", "Projects/Conveyor retrofit.md"]) {
      const was = (await f.text(LOCAL.id, p))!;
      expect(was, p).toContain("[[Pump skid notes B]]");
      expect(was.replace("[[Pump skid notes B]]", "[[Pump skid notes]]"), p).toBe(p === "Index.md" ? INDEX : CONVEYOR);
    }
    // ISSUES 48 tightening: every write of the rename went to one of the two linking notes, nothing else.
    for (const o of (await f.ops()).filter((x) => x.op === "write")) expect([LOCAL.id + ":Index.md", LOCAL.id + ":Projects/Conveyor retrofit.md"]).toContain(`${o.library}:${o.path}`);
    expect((await sb(page)).selected).toBe("lib-local:Projects/Pump skid notes B.md");
  });

  test("Rename in the context menu; Escape cancels and changes nothing; a taken name is refused with a notice", async ({ page }) => {
    const f = await boot(page);
    await actions(page, item(page, LOCAL.id, "Line 3 guides.md"), "Rename");
    await expect(page.getByTestId("inline-input")).toBeFocused();
    await page.keyboard.type("zz");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("inline-input")).toHaveCount(0);
    await expect(noteRow(page, LOCAL.id, "Line 3 guides.md")).toBeVisible();
    expect((await f.ops()).filter((o) => o.op === "rename")).toEqual([]);
    await actions(page, item(page, LOCAL.id, "Line 3 guides.md"), "Rename");
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Index");
    await page.keyboard.press("Enter");
    await expect(notice(page)).toContainText(/exists|already/i);
    expect(await f.notes(LOCAL.id)).toEqual(expect.arrayContaining(["Index.md", "Line 3 guides.md"]));
    expect(await f.text(LOCAL.id, "Index.md")).toContain("# Index");
  });

  test("[T4-1] Delete moves the note and its .assets/ to the trash; restoring from Trash brings both back and the links resolve again", async ({ page }) => {
    const f = await boot(page);
    await item(page, LOCAL.id, "Projects/Pump skid notes.md").focus();
    await page.keyboard.press("Delete");
    await expect(item(page, LOCAL.id, "Projects/Pump skid notes.md")).toHaveCount(0);
    expect(await f.notes(LOCAL.id)).not.toContain("Projects/Pump skid notes.md");
    const trashed = await f.trash(LOCAL.id);
    expect(trashed).toHaveLength(1);
    expect(trashed[0]).toMatch(/^\.distill\/trash\/\d{4}-\d{2}-\d{2}\//);
    expect(await f.assets(LOCAL.id, trashed[0])).toHaveLength(1);
    expect(await f.assets(LOCAL.id, "Projects/Pump skid notes.md")).toEqual([]);
    // A link to a deleted note does not open it.
    await openNote(page, LOCAL.id, "Index.md");
    const tabsBefore = (await state(page)).tabs.length;
    await editor(page).getByText("Pump skid notes", { exact: true }).click();
    await stays(page, async () => (await state(page)).tabs.length === tabsBefore, 800);

    await page.getByRole("button", { name: "Trash", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Trash" });
    const row = dialog.getByTestId("trash-item").filter({ hasText: "Pump skid notes" });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(LOCAL.name);
    await row.getByRole("button", { name: "Restore" }).click();
    await expect(dialog.getByTestId("trash-item").filter({ hasText: "Pump skid notes" })).toHaveCount(0);
    expect(await f.notes(LOCAL.id)).toContain("Projects/Pump skid notes.md");
    expect(await f.base64(LOCAL.id, "Projects/Pump skid notes.assets/pic.png")).toBe(PNG_RED.toString("base64"));
    expect(await f.trash(LOCAL.id)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(noteRow(page, LOCAL.id, "Projects/Pump skid notes.md")).toBeVisible();
    const tab = await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Pump skid notes");
    expect(tab.path).toBe("Projects/Pump skid notes.md");
  });

  test("Delete in the menu closes the note's open tab without writing; the tree and Recent drop it", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL.id, "Line 3 guides.md");
    await f.clearOps();
    await actions(page, item(page, LOCAL.id, "Line 3 guides.md"), "Delete");
    await expect(item(page, LOCAL.id, "Line 3 guides.md")).toHaveCount(0);
    await expect.poll(async () => (await state(page)).tabs).toEqual([]);
    expect((await f.ops()).filter((o) => o.op === "write" || o.op === "create")).toEqual([]);
    expect((await f.trash(LOCAL.id)).length).toBe(1);
    expect((await sb(page)).recent).not.toContain("lib-local:Line 3 guides.md");
  });

  test("a restore onto a taken path says so and loses nothing; Delete forever asks first and Cancel changes nothing", async ({ page }) => {
    const f = await boot(page);
    await actions(page, item(page, LOCAL.id, "apple.md"), "Delete");
    await expect(item(page, LOCAL.id, "apple.md")).toHaveCount(0);
    await f.external(LOCAL.id, "apple.md", "# apple again\n");
    await expect(noteRow(page, LOCAL.id, "apple.md")).toBeVisible({ timeout: 4000 });
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Trash" });
    await dialog.getByTestId("trash-item").filter({ hasText: "apple" }).getByRole("button", { name: "Restore" }).click();
    await expect(page.getByTestId("sidebar-notice").or(dialog.getByRole("status"))).toContainText(/exists|already|taken/i);
    expect(await f.text(LOCAL.id, "apple.md")).toBe("# apple again\n");
    expect(await f.trash(LOCAL.id)).toHaveLength(1);
    // Permanent delete: asks, Cancel keeps it, the confirmation removes it for good.
    const trashRow = dialog.getByTestId("trash-item").filter({ hasText: "apple" });
    await trashRow.getByRole("button", { name: "Delete forever" }).click();
    await expect(confirm(page)).toBeVisible();
    await expect(confirm(page)).toContainText(/delete/i);
    await confirm(page).getByRole("button", { name: "Cancel" }).click();
    await expect(confirm(page)).toHaveCount(0);
    expect(await f.trash(LOCAL.id)).toHaveLength(1);
    await trashRow.getByRole("button", { name: "Delete forever" }).click();
    await confirm(page).getByRole("button", { name: "Delete forever" }).click();
    await expect(trashRow).toHaveCount(0);
    expect(await f.trash(LOCAL.id)).toEqual([]);
    expect((await f.ops()).filter((o) => o.op === "purge")).toHaveLength(1);
  });
});

test.describe("the context menu", () => {
  test("a note offers New note, Rename, Delete, Pin, Share (Local) or Make local (Shared), Reveal in Jolt; Escape closes", async ({ page }) => {
    await boot(page);
    const names = () => menu(page).getByRole("menuitem").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    await item(page, LOCAL.id, "Index.md").click({ button: "right" });
    expect((await names()).sort()).toEqual(["Delete", "New note", "Pin", "Rename", "Reveal in Jolt", "Share"]);
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await item(page, SHARED.id, "Handbook.md").click({ button: "right" });
    expect((await names()).sort()).toEqual(["Delete", "Make local", "New note", "Pin", "Rename", "Reveal in Jolt"]);
    await page.keyboard.press("Escape");
    await item(page, LOCAL.id, "Projects").click({ button: "right" });
    expect((await names()).sort()).toEqual(["New folder", "New note", "Pin"]);
    await page.keyboard.press("Escape");
    await libHeader(page, SHARED.id).click({ button: "right" });
    expect((await names()).sort()).toEqual(["New folder", "New note"]);
  });

  test("Reveal in Jolt is a stub until T9: a notice that names Jolt, nothing changes", async ({ page }) => {
    const f = await boot(page);
    await actions(page, item(page, LOCAL.id, "Index.md"), "Reveal in Jolt");
    await expect(notice(page)).toContainText(/jolt/i);
    expect(await f.ops()).toEqual([]);
  });
});

test.describe("move, Share and Make local", () => {
  test("[T4-1] dragging a note onto a folder of its library moves it with its .assets/, with no question; links still resolve", async ({ page }) => {
    const f = await boot(page);
    await noteRow(page, LOCAL.id, "Projects/Pump skid notes.md").dragTo(folderRow(page, LOCAL.id, "zeta"));
    await expect(item(page, LOCAL.id, "zeta/Pump skid notes.md")).toBeVisible();
    await expect(item(page, LOCAL.id, "Projects/Pump skid notes.md")).toHaveCount(0);
    await expect(confirm(page)).toHaveCount(0);
    expect(await f.notes(LOCAL.id)).toContain("zeta/Pump skid notes.md");
    expect(await f.assets(LOCAL.id, "zeta/Pump skid notes.md")).toEqual(["zeta/Pump skid notes.assets/pic.png"]);
    expect(await f.base64(LOCAL.id, "zeta/Pump skid notes.assets/pic.png")).toBe(PNG_RED.toString("base64"));
    expect(await f.assets(LOCAL.id, "Projects/Pump skid notes.md")).toEqual([]);
    expect((await f.ops()).filter((o) => o.op === "move").map((o) => [o.path, o.to])).toEqual([["Projects/Pump skid notes.md", "zeta/Pump skid notes.md"]]);
    expect((await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Pump skid notes")).path).toBe("zeta/Pump skid notes.md");
    expect((await followLink(page, { lib: LOCAL.id, path: "Projects/Conveyor retrofit.md" }, "Pump skid notes")).path).toBe("zeta/Pump skid notes.md");
  });

  test("dragging onto the library name moves the note to its root; a name taken there refuses with a notice and moves nothing", async ({ page }) => {
    const f = await boot(page);
    await noteRow(page, LOCAL.id, "Archive/Old plan.md").dragTo(libHeader(page, LOCAL.id));
    await expect(item(page, LOCAL.id, "Old plan.md")).toBeVisible();
    expect(await f.notes(LOCAL.id)).toContain("Old plan.md");
    await f.external(LOCAL.id, "Archive/Index.md", "# other\n");
    await expect(noteRow(page, LOCAL.id, "Archive/Index.md")).toBeVisible({ timeout: 4000 });
    await noteRow(page, LOCAL.id, "Index.md").dragTo(folderRow(page, LOCAL.id, "Archive"));
    await expect(notice(page)).toContainText(/exists|already/i);
    expect(await f.text(LOCAL.id, "Index.md")).toContain("# Index");
    expect(await f.text(LOCAL.id, "Archive/Index.md")).toBe("# other\n");
  });

  test("[T4-1][T4-4] Share by drag: asks first naming both places; Cancel changes nothing; confirm moves the note and its .assets/; links resolve", async ({ page }) => {
    const f = await boot(page);
    const note = "Projects/Pump skid notes.md";
    const localBefore = await f.paths(LOCAL.id);
    const sharedBefore = await f.paths(SHARED.id);
    const treeBefore = await visiblePaths(page, SHARED.id);
    await noteRow(page, LOCAL.id, note).dragTo(libHeader(page, SHARED.id));
    const dialog = confirm(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName(/share/i);
    await expect(dialog).toContainText(LOCAL.name);
    await expect(dialog).toContainText(/\bPlant\b(?! Notes)/);
    await expect(dialog).toContainText("Pump skid notes");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await stays(page, async () => JSON.stringify(await f.paths(LOCAL.id)) === JSON.stringify(localBefore) && JSON.stringify(await f.paths(SHARED.id)) === JSON.stringify(sharedBefore) && (await f.ops()).length === 0, 800);
    expect(await visiblePaths(page, SHARED.id)).toEqual(treeBefore);
    await expect(noteRow(page, LOCAL.id, note)).toBeVisible();

    await noteRow(page, LOCAL.id, note).dragTo(libHeader(page, SHARED.id));
    await confirm(page).getByRole("button", { name: "Share", exact: true }).click();
    await expect(item(page, SHARED.id, "Pump skid notes.md")).toBeVisible();
    await expect(item(page, SHARED.id, "Pump skid notes.md").getByTestId("scope-badge")).toHaveText("Shared");
    await expect(item(page, LOCAL.id, note)).toHaveCount(0);
    expect(await f.notes(SHARED.id)).toContain("Pump skid notes.md");
    expect(await f.notes(LOCAL.id)).not.toContain(note);
    expect(await f.assets(SHARED.id, "Pump skid notes.md")).toEqual(["Pump skid notes.assets/pic.png"]);
    expect(await f.base64(SHARED.id, "Pump skid notes.assets/pic.png")).toBe(PNG_RED.toString("base64"));
    expect(await f.assets(LOCAL.id, note)).toEqual([]);
    expect(await f.text(SHARED.id, "Pump skid notes.md")).toContain("![[Pump skid notes.assets/pic.png]]");
    // Links from notes that stayed in the first library, and from the Shared one, still open it.
    expect((await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Pump skid notes")).path).toBe("Pump skid notes.md");
    expect((await followLink(page, { lib: LOCAL.id, path: "Projects/Conveyor retrofit.md" }, "Pump skid notes")).path).toBe("Pump skid notes.md");
    expect((await sb(page)).expanded).toContain("lib-shared:");
  });

  test("[T4-1][T4-4] Make local by drag onto a Local folder: confirm names both places incl. the folder; the note lands there with its .assets/; links resolve", async ({ page }) => {
    const f = await boot(page);
    const note = "Specs/Drive spec.md";
    await noteRow(page, SHARED.id, note).dragTo(folderRow(page, LOCAL.id, "Archive"));
    const dialog = confirm(page);
    await expect(dialog).toHaveAccessibleName(/make local/i);
    await expect(dialog).toContainText(/\bPlant\b(?! Notes)/);
    await expect(dialog).toContainText(LOCAL.name);
    await expect(dialog).toContainText("Archive");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(await f.notes(SHARED.id)).toContain(note);
    expect(await f.notes(LOCAL.id)).not.toContain("Archive/Drive spec.md");
    await noteRow(page, SHARED.id, note).dragTo(folderRow(page, LOCAL.id, "Archive"));
    await confirm(page).getByRole("button", { name: "Make local", exact: true }).click();
    await expect(item(page, LOCAL.id, "Archive/Drive spec.md").getByTestId("scope-badge")).toHaveText("Local");
    await expect(item(page, SHARED.id, note)).toHaveCount(0);
    expect(await f.notes(SHARED.id)).not.toContain(note);
    expect(await f.assets(SHARED.id, note)).toEqual([]);
    expect(await f.assets(LOCAL.id, "Archive/Drive spec.md")).toEqual(["Archive/Drive spec.assets/curve.png"]);
    expect((await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Drive spec")).path).toBe("Archive/Drive spec.md");
    // The moved note's own link back to Index still resolves.
    expect((await followLink(page, { lib: LOCAL.id, path: "Archive/Drive spec.md" }, "Index")).path).toBe("Index.md");
  });

  test("Share and Make local from the menu ask the same question; the target is the first library of the other scope, at its root", async ({ page }) => {
    const f = await boot(page);
    await actions(page, item(page, LOCAL.id, "Line 3 guides.md"), "Share");
    await expect(confirm(page)).toHaveAccessibleName(/share/i);
    await confirm(page).getByRole("button", { name: "Cancel" }).click();
    expect(await f.ops()).toEqual([]);
    await actions(page, item(page, LOCAL.id, "Line 3 guides.md"), "Share");
    await confirm(page).getByRole("button", { name: "Share", exact: true }).click();
    await expect(item(page, SHARED.id, "Line 3 guides.md")).toBeVisible();
    await actions(page, item(page, SHARED.id, "Handbook.md"), "Make local");
    await confirm(page).getByRole("button", { name: "Make local", exact: true }).click();
    await expect(item(page, LOCAL.id, "Handbook.md")).toBeVisible();
    expect(await f.notes(SHARED.id)).not.toContain("Handbook.md");
    expect(await f.notes(LOCAL.id)).not.toContain("Line 3 guides.md");
  });

  test("sharing a note whose name is taken in the target says so and moves nothing", async ({ page }) => {
    const f = await boot(page);
    await f.external(SHARED.id, "Line 3 guides.md", "# Someone else's\n");
    await expect(noteRow(page, SHARED.id, "Line 3 guides.md")).toBeVisible({ timeout: 4000 });
    await noteRow(page, LOCAL.id, "Line 3 guides.md").dragTo(libHeader(page, SHARED.id));
    await confirm(page).getByRole("button", { name: "Share", exact: true }).click();
    await expect(notice(page)).toContainText(/exists|already/i);
    expect(await f.text(SHARED.id, "Line 3 guides.md")).toBe("# Someone else's\n");
    expect(await f.notes(LOCAL.id)).toContain("Line 3 guides.md");
  });

  test("[T4-1] a full round: create, rename, move, share, make local, delete, restore; the text, the picture's bytes and the links never change", async ({ page }) => {
    const f = await boot(page);
    const pump = "Projects/Pump skid notes.md";
    const text0 = (await f.text(LOCAL.id, pump))!;
    const png0 = await f.base64(LOCAL.id, "Projects/Pump skid notes.assets/pic.png");
    // rename
    await item(page, LOCAL.id, pump).focus();
    await page.keyboard.press("F2");
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Pump skid");
    await page.keyboard.press("Enter");
    await expect(item(page, LOCAL.id, "Projects/Pump skid.md")).toBeVisible();
    // move
    await noteRow(page, LOCAL.id, "Projects/Pump skid.md").dragTo(folderRow(page, LOCAL.id, "zeta"));
    await expect(item(page, LOCAL.id, "zeta/Pump skid.md")).toBeVisible();
    // share
    await noteRow(page, LOCAL.id, "zeta/Pump skid.md").dragTo(libHeader(page, SHARED.id));
    await confirm(page).getByRole("button", { name: "Share", exact: true }).click();
    await expect(item(page, SHARED.id, "Pump skid.md")).toBeVisible();
    // make local
    await noteRow(page, SHARED.id, "Pump skid.md").dragTo(libHeader(page, LOCAL.id));
    await confirm(page).getByRole("button", { name: "Make local", exact: true }).click();
    await expect(item(page, LOCAL.id, "Pump skid.md")).toBeVisible();
    // delete and restore
    await item(page, LOCAL.id, "Pump skid.md").focus();
    await page.keyboard.press("Delete");
    await expect(item(page, LOCAL.id, "Pump skid.md")).toHaveCount(0);
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    await page.getByRole("dialog", { name: "Trash" }).getByTestId("trash-item").filter({ hasText: "Pump skid" }).getByRole("button", { name: "Restore" }).click();
    await page.keyboard.press("Escape");
    await expect(item(page, LOCAL.id, "Pump skid.md")).toBeVisible();
    expect(await f.text(LOCAL.id, "Pump skid.md")).toBe(text0);
    expect(await f.base64(LOCAL.id, "Pump skid.assets/pic.png")).toBe(png0);
    expect(await f.assets(LOCAL.id, "Pump skid.md")).toHaveLength(1);
    for (const lib of [LOCAL.id, SHOP.id, SHARED.id]) for (const p of await f.paths(lib)) expect(p, `${lib}: leftovers`).not.toMatch(/Pump skid notes/);
    // Index links to [[Pump skid notes]] by name: T6 rewrites on rename; here only that nothing was lost.
    // T6 rewrites the link on rename (ISSUES 48).
    expect(await f.text(LOCAL.id, "Index.md")).toContain("[[Pump skid]]");
    expect(await f.text(LOCAL.id, "Index.md")).not.toContain("[[Pump skid notes]]");
  });
});

test.describe("Recent and Pinned", () => {
  test("Recent lists the last 20 opened notes, newest first, no repeats, per device", async ({ page }) => {
    await boot(page, { daily: 24 });
    for (let i = 1; i <= 22; i++) await noteRow(page, SHOP.id, `Daily/2026-12-${String(i).padStart(2, "0")}.md`).click();
    await expect(page.getByTestId("recent-item")).toHaveCount(20);
    const texts = await page.getByTestId("recent-item").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    expect(texts[0]).toBe("2026-12-22");
    expect(texts[19]).toBe("2026-12-03");
    const s = await sb(page);
    expect(s.recent).toHaveLength(20);
    expect(s.recent[0]).toBe("lib-shop:Daily/2026-12-22.md");
    await noteRow(page, SHOP.id, "Daily/2026-12-10.md").click();
    expect((await sb(page)).recent.slice(0, 2)).toEqual(["lib-shop:Daily/2026-12-10.md", "lib-shop:Daily/2026-12-22.md"]);
    expect(new Set((await sb(page)).recent).size).toBe(20);
    await expect(page.getByTestId("empty-recent")).toHaveCount(0);
    const keep = (await sb(page)).recent;
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(page.getByTestId("recent-item")).toHaveCount(20);
    expect((await sb(page)).recent).toEqual(keep);
    await page.getByTestId("recent-item").first().click();
    await expect.poll(async () => (await state(page)).tabs.map((t) => t.path)).toContain("Daily/2026-12-10.md");
  });

  // T7 round 2 (Lydia, review r1 should-fix 5): T4 rule 6 says "selected" persists per device, and nothing enforced it (T7 moved the line that restores it).
  test("the selected note is remembered per device: after a reload sidebar.selected is the same note and its row is selected", async ({ page }) => {
    await boot(page);
    await noteRow(page, LOCAL.id, "Index.md").click();
    expect((await sb(page)).selected).toBe("lib-local:Index.md");
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
    expect((await sb(page)).selected).toBe("lib-local:Index.md");
    await expect(item(page, LOCAL.id, "Index.md")).toHaveAttribute("aria-selected", "true");
  });

  test("the selected folder is remembered per device: after a reload sidebar.selected is the same folder", async ({ page }) => {
    await boot(page);
    await folderRow(page, SHARED.id, "Specs").click();
    expect((await sb(page)).selected).toBe("lib-shared:Specs");
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(item(page, SHARED.id, "Specs")).toBeVisible();
    expect((await sb(page)).selected).toBe("lib-shared:Specs");
    await expect(item(page, SHARED.id, "Specs")).toHaveAttribute("aria-selected", "true");
  });

  test("a note opened by a link or created from the sidebar is in Recent", async ({ page }) => {
    await boot(page);
    await followLink(page, { lib: LOCAL.id, path: "Index.md" }, "Line 3 guides");
    expect((await sb(page)).recent).toEqual(["lib-local:Line 3 guides.md", "lib-local:Index.md"]);
  });

  test("Pin and Unpin from the menu: notes and folders, in pin order, remembered per device, click opens", async ({ page }) => {
    await boot(page);
    await actions(page, item(page, LOCAL.id, "Index.md"), "Pin");
    await actions(page, item(page, SHARED.id, "Specs"), "Pin");
    await actions(page, item(page, SHARED.id, "Handbook.md"), "Pin");
    await expect(page.getByTestId("pinned-item")).toHaveCount(3);
    expect(await page.getByTestId("pinned-item").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()))).toEqual(["Index", "Specs", "Handbook"]);
    expect((await sb(page)).pinned).toEqual(["lib-local:Index.md", "lib-shared:Specs", "lib-shared:Handbook.md"]);
    await expect(page.getByTestId("empty-pinned")).toHaveCount(0);
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(page.getByTestId("pinned-item")).toHaveCount(3);
    await page.getByTestId("pinned-item").filter({ hasText: /^Handbook$/ }).click();
    await expect.poll(async () => (await state(page)).tabs.map((t) => t.path)).toEqual(["Handbook.md"]);
    await actions(page, item(page, LOCAL.id, "Index.md"), "Unpin");
    await expect(page.getByTestId("pinned-item")).toHaveCount(2);
    expect((await sb(page)).pinned).toEqual(["lib-shared:Specs", "lib-shared:Handbook.md"]);
  });
});

test.describe("the host", () => {
  test("[T4-3] Shared items are greyed with 'offline' when the host is unreachable, and normal again when it is back", async ({ page }) => {
    const f = await boot(page);
    await expect(page.locator('[data-testid="offline-flag"]')).toHaveCount(0);
    await f.setHost("offline");
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toContainText(/offline/i, { timeout: 10000 });
    const shared = page.locator(`[data-testid="tree-item"][data-library="${SHARED.id}"]`);
    expect(await shared.count()).toBeGreaterThan(2);
    for (let i = 0; i < (await shared.count()); i++) {
      await expect(shared.nth(i)).toHaveAttribute("data-offline", "true");
      await expect(shared.nth(i).getByTestId("offline-flag")).toHaveText("offline");
      await expect(shared.nth(i).getByTestId("scope-badge")).toHaveText("Shared");
    }
    await expect(page.locator(`[data-testid="tree-item"][data-library="${LOCAL.id}"] [data-testid="offline-flag"]`)).toHaveCount(0);
    await expect(page.locator(`[data-testid="tree-item"][data-library="${SHOP.id}"][data-offline]`)).toHaveCount(0);
    expect((await state(page)).syncState).toBe("offline");
    await f.setHost("online");
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toHaveCount(0, { timeout: 10000 });
    await expect(page.locator('[data-testid="offline-flag"]')).toHaveCount(0);
  });

  test("[T4-3] a Shared note can't be deleted while the host is offline; a notice says so and nothing changes", async ({ page }) => {
    const f = await boot(page);
    await f.setHost("offline");
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toContainText(/offline/i, { timeout: 10000 });
    await item(page, SHARED.id, "Handbook.md").focus();
    await page.keyboard.press("Delete");
    await expect(notice(page)).toContainText(/offline/i);
    await expect(item(page, SHARED.id, "Handbook.md")).toBeVisible();
    await f.setHost("online");
    expect(await f.notes(SHARED.id)).toContain("Handbook.md");
  });

  test("a rejected device token shows 'sign in again' on the Shared library, not 'offline'", async ({ page }) => {
    const f = await boot(page, { host: "unauthorized" });
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toHaveText(/sign in again/i);
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).not.toContainText(/offline/i);
    await f.setHost("online");
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toHaveCount(0, { timeout: 10000 });
  });

  test("with no Netting host the Shared library says so and its notes are not listed", async ({ page }) => {
    await boot(page, { host: "no-host" });
    await expect(page.getByTestId(`library-${SHARED.id}-status`)).toHaveText(/No Netting host/);
    await expect(page.locator(`[data-testid="tree-item"][data-library="${SHARED.id}"]`)).toHaveCount(0);
    expect((await state(page)).syncState).toBe("no-host");
  });

  test("a device with Local libraries only shows the empty line under SHARED and no error", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await boot(page, { noShared: true });
    await expect(page.getByTestId("empty-shared")).toBeVisible();
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await expect(notice(page)).toContainText(/no netting host|no shared/i);
    expect(errors).toEqual([]);
  });
});

test.describe("state().sidebar and Jolt links", () => {
  test("state().sidebar = { selected, expanded, recent, pinned } and follows the clicks", async ({ page }) => {
    await boot(page);
    const s0 = await sb(page);
    expect(Object.keys(s0).sort()).toEqual(["expanded", "pinned", "recent", "selected"]);
    expect(s0.selected).toBeNull();
    await noteRow(page, LOCAL.id, "Index.md").click();
    expect(await sb(page)).toMatchObject({ selected: "lib-local:Index.md", recent: ["lib-local:Index.md"], pinned: [] });
    await folderRow(page, SHARED.id, "Specs").click();
    expect((await sb(page)).selected).toBe("lib-shared:Specs");
    expect((await sb(page)).recent).toEqual(["lib-local:Index.md"]);
    const copy = await page.evaluate(() => {
      const hook = (window as unknown as Hooked).__distill!;
      const a = hook.state!();
      a.sidebar.expanded.push("x");
      a.sidebar.recent.length = 0;
      const b = hook.state!();
      return { expandedHasX: b.sidebar.expanded.includes("x"), recent: b.sidebar.recent.length };
    });
    expect(copy).toEqual({ expandedHasX: false, recent: 1 });
  });

  const link = (target: string, label = "Drawing") => `[${label}](${target})`;
  async function typeInto(page: Page, text: string) {
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText(text);
  }

  test("[O4] a Local Jolt link in a Shared note: a warning once at link time, a marker on the link; a Got it closes it", async ({ page }) => {
    await boot(page);
    await openNote(page, SHARED.id, "Handbook.md");
    await typeInto(page, `\n\nSee ${link("jolt://local/C/Specs/drawing.pdf")}`);
    const warning = page.getByTestId("jolt-warning");
    await expect(warning).toBeVisible();
    await expect(warning).toHaveAttribute("role", "alert");
    await expect(warning).toContainText(/only on this (pc|device)|other (pcs|devices)/i);
    await expect(editor(page).getByTestId("jolt-link-marker")).toHaveCount(1);
    await warning.getByRole("button", { name: "Got it" }).click();
    await expect(warning).toHaveCount(0);
    // Not again: more typing, the same link again, and a reload of the note.
    await page.keyboard.insertText(" and more words");
    await page.keyboard.insertText(` ${link("jolt://local/C/Specs/drawing.pdf", "again")}`);
    await stays(page, async () => (await page.getByTestId("jolt-warning").count()) === 0, 1000);
    // A different Local file is a new link: it warns.
    await page.keyboard.insertText(` ${link("jolt://local/C/Specs/other.pdf", "other")}`);
    await expect(warning).toBeVisible();
    await warning.getByRole("button", { name: "Got it" }).click();
    await expect(editor(page).getByTestId("jolt-link-marker")).toHaveCount(3);
  });

  test("[O4] the marker stays when the Shared note is reopened, and reopening does not warn again", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, SHARED.id, "Handbook.md");
    await typeInto(page, `\n\nSee ${link("jolt://local/C/Specs/drawing.pdf")}`);
    await page.getByTestId("jolt-warning").getByRole("button", { name: "Got it" }).click();
    await expect.poll(async () => (await f.text(SHARED.id, "Handbook.md")) ?? "", { timeout: 5000 }).toContain("jolt://local/C/Specs/drawing.pdf");
    await page.getByTestId("tab").first().getByTestId("tab-close").click();
    await expect.poll(async () => (await state(page)).tabs).toEqual([]);
    await openNote(page, SHARED.id, "Handbook.md");
    await expect(editor(page).getByTestId("jolt-link-marker")).toHaveCount(1);
    await stays(page, async () => (await page.getByTestId("jolt-warning").count()) === 0, 1000);
  });

  test("[O4] no warning and no marker for a Local note, or for a Shared Jolt file", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL.id, "Index.md");
    await typeInto(page, `\n\nSee ${link("jolt://local/C/Specs/drawing.pdf")}`);
    await stays(page, async () => (await page.getByTestId("jolt-warning").count()) === 0 && (await editor(page).getByTestId("jolt-link-marker").count()) === 0, 1000);
    await openNote(page, SHARED.id, "Handbook.md");
    await typeInto(page, `\n\nSee ${link("jolt://shared/Plant/sheet.xlsx", "sheet")} and ${link("https://example.com/x", "web")}`);
    await stays(page, async () => (await page.getByTestId("jolt-warning").count()) === 0 && (await editor(page).getByTestId("jolt-link-marker").count()) === 0, 1000);
  });
});
