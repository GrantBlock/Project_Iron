// SPDX-License-Identifier: AGPL-3.0-only
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { control, core } from "./fakes-control";
import { SCHEME, button, cell, dialog, enter, files, moreItem, nameBox, names, openApp, row, selectRow, stateOf, testDir, toolbar } from "./t3-helpers";

// T3 acceptance (Lydia, written before the app): the shared explorer in the browser build against the T2 fakes (`pnpm e2e`).
// Full contract: test/T3-CONTRACT.md. The browser build talks to the fake Agent (?agent=), which relays to the fake core; every
// test works in its own uniquely named Shared folder and checks the result through the fake core (e2e/fakes-control.ts `core`).

test.describe.configure({ mode: "serial" });
test.afterEach(async () => {
  await control("core/start"); // whatever a test did, the core is running again for the next one
});

test.describe("T3 shared explorer (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("every row shows From as PC · app, also on the seeded folders", async ({ page }) => {
    await openApp(page);
    await enter(page, "/Projects/Jolt");
    // seed: jolt-plan.md from pc-1 made by Claude Code (the app labels: Collide, Shatter, Frag, Jolt, Hoard, Claude, ChatGPT, Claude Code, Other app)
    await expect(cell(row(page, "jolt-plan.md"), "from")).toHaveText("pc-1 · Claude Code");
    await page.getByRole("button", { name: "Up one level" }).click();
    await page.getByRole("button", { name: "Up one level" }).click();
    await enter(page, "/Photos");
    await expect(cell(row(page, "conveyor-guard-photo.jpg"), "from")).toHaveText("pc-2 · Frag");
    // every file row of every folder we pass has a From of the form "<pc> · <app>", never a raw id or an empty cell
    for (const path of ["/Snips/Line 3", "/Screenshots/pc-1", "/Projects/Frag"]) {
      await page.getByTestId("address-path").getByRole("button").first().click();
      await expect.poll(async () => (await stateOf(page)).activePath).toBe(SCHEME);
      await enter(page, path);
      const froms = await files(page).locator("tbody tr").evaluateAll((trs) => trs.map((tr) => (tr.querySelectorAll("td")[4]?.textContent ?? "").trim()));
      expect(froms.length).toBeGreaterThan(0);
      for (const f of froms) expect(f).toMatch(/^pc-[1-3] · \S/);
    }
  });

  test("upload: Add files opens a file chooser and the files appear in the list and in Shared", async ({ page }) => {
    const dir = await testDir("up");
    await openApp(page);
    await enter(page, dir);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, "Add files").click()]);
    expect(chooser.isMultiple()).toBe(true);
    await chooser.setFiles([
      { name: "hello-up.txt", mimeType: "text/plain", buffer: Buffer.from("hello upload\n") },
      { name: "second-up.md", mimeType: "text/markdown", buffer: Buffer.from("# second\n") },
    ]);
    await expect(row(page, "hello-up.txt")).toBeVisible();
    await expect(row(page, "second-up.md")).toBeVisible();
    await expect(dialog(page, "Conflict")).toHaveCount(0); // new names are no conflict
    await expect(cell(row(page, "hello-up.txt"), "from")).toHaveText("pc-1 · Jolt");
    expect(await core.text(`${dir}/hello-up.txt`)).toBe("hello upload\n");
    expect(await core.text(`${dir}/second-up.md`)).toBe("# second\n");
    expect((await core.stat(`${dir}/hello-up.txt`))?.sourceApp).toBe("jolt");
  });

  test("download: ••• > Download saves the selected file", async ({ page }) => {
    const dir = await testDir("down");
    await core.put(`${dir}/report.txt`, "download me\n");
    await openApp(page);
    await enter(page, dir);
    await selectRow(page, "report.txt");
    const [download] = await Promise.all([page.waitForEvent("download"), moreItem(page, "Download")]);
    expect(download.suggestedFilename()).toBe("report.txt");
    expect(await readFile((await download.path())!, "utf8")).toBe("download me\n");
  });

  test("rename: Rename > a new name in the name box; a name that is taken is refused", async ({ page }) => {
    const dir = await testDir("ren");
    await core.put(`${dir}/old-name.txt`, "same content\n");
    await core.put(`${dir}/taken.txt`, "other content\n");
    await openApp(page);
    await enter(page, dir);
    await selectRow(page, "old-name.txt");
    await button(page, "Rename").click();
    await nameBox(page, "new-name.txt");
    await expect(row(page, "new-name.txt")).toBeVisible();
    await expect(row(page, "old-name.txt")).toHaveCount(0);
    expect(await core.stat(`${dir}/old-name.txt`)).toBeNull();
    expect(await core.text(`${dir}/new-name.txt`)).toBe("same content\n");

    // onto a name that exists: refused with a visible message, nothing is overwritten
    await selectRow(page, "new-name.txt");
    await button(page, "Rename").click();
    await nameBox(page, "taken.txt");
    await expect(page.getByRole("alert")).toContainText(/already exists/i);
    expect(await core.text(`${dir}/taken.txt`)).toBe("other content\n");
    expect(await core.text(`${dir}/new-name.txt`)).toBe("same content\n");
  });

  test("move: ••• > Move to… and a destination folder", async ({ page }) => {
    const dir = await testDir("move");
    await core.mkdirp(`${dir}/dest`);
    await core.put(`${dir}/mover.txt`, "moving\n");
    await openApp(page);
    await enter(page, dir);
    await selectRow(page, "mover.txt");
    await moreItem(page, /^Move to/);
    const d = dialog(page, /^Move to/);
    await expect(d).toBeVisible();
    await d.getByRole("textbox", { name: "Destination folder" }).fill(`${dir}/dest`);
    await d.getByRole("button", { name: "Move here" }).click();
    await expect(d).toHaveCount(0);
    await expect(row(page, "mover.txt")).toHaveCount(0);
    expect(await core.stat(`${dir}/mover.txt`)).toBeNull();
    expect(await core.text(`${dir}/dest/mover.txt`)).toBe("moving\n");
  });

  test("New ▾ offers Folder, Markdown file and Snip; Folder makes a folder, listed before the files", async ({ page }) => {
    const dir = await testDir("new");
    await core.put(`${dir}/a-file.txt`, "x");
    await openApp(page);
    await enter(page, dir);
    await button(page, /^New/).click();
    await expect(page.getByRole("menuitem")).toHaveText([/^Folder$/, /^Markdown file$/, /^Snip/]);
    await page.getByRole("menuitem", { name: "Folder" }).click();
    await nameBox(page, "made-here");
    await expect(row(page, "made-here")).toBeVisible();
    expect((await names(page))[0]).toBe("made-here"); // folders first
    await expect(cell(row(page, "made-here"), "type")).toHaveText("File folder");
    expect((await core.stat(`${dir}/made-here`))?.kind).toBe("folder");
  });

  test("Delete moves a file to Trash, ••• > Restore from Trash brings it back", async ({ page }) => {
    const dir = await testDir("trash");
    await core.put(`${dir}/doomed.txt`, "bye\n");
    await core.put(`${dir}/keeper.txt`, "stay\n");
    await openApp(page);
    await enter(page, dir);
    await selectRow(page, "doomed.txt");
    await button(page, "Delete").click();
    await expect(row(page, "doomed.txt")).toHaveCount(0);
    await expect(row(page, "keeper.txt")).toBeVisible();
    expect(await core.stat(`${dir}/doomed.txt`)).toBeNull(); // trashed, not listed in Shared any more

    await moreItem(page, "Restore from Trash");
    const d = dialog(page, "Trash");
    await expect(d).toBeVisible();
    const entry = d.locator("[data-trash-id]").filter({ hasText: "doomed.txt" });
    await expect(entry).toHaveCount(1);
    await entry.getByRole("button", { name: "Restore" }).click();
    await page.keyboard.press("Escape"); // closes the dialog if Restore left it open
    await expect(row(page, "doomed.txt")).toBeVisible();
    expect(await core.text(`${dir}/doomed.txt`)).toBe("bye\n");
  });

  test("Cut and Paste move a file, Copy and Paste copy it (A)", async ({ page }) => {
    const dir = await testDir("cp");
    await core.mkdirp(`${dir}/target`);
    await core.put(`${dir}/cut-me.txt`, "cut\n");
    await core.put(`${dir}/copy-me.txt`, "copy\n");
    await openApp(page);
    await enter(page, dir);
    await selectRow(page, "cut-me.txt");
    await button(page, "Cut").click();
    await cell(row(page, "target"), "name").click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(`${SCHEME}${dir.slice(1)}/target`);
    await button(page, "Paste").click();
    await expect(row(page, "cut-me.txt")).toBeVisible();
    expect(await core.stat(`${dir}/cut-me.txt`)).toBeNull();
    expect(await core.text(`${dir}/target/cut-me.txt`)).toBe("cut\n");

    await page.getByRole("button", { name: "Up one level" }).click();
    await selectRow(page, "copy-me.txt");
    await button(page, "Copy").click();
    await cell(row(page, "target"), "name").click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(`${SCHEME}${dir.slice(1)}/target`);
    await button(page, "Paste").click();
    await expect(row(page, "copy-me.txt")).toBeVisible();
    expect(await core.text(`${dir}/target/copy-me.txt`)).toBe("copy\n");
    expect(await core.text(`${dir}/copy-me.txt`)).toBe("copy\n"); // the original stays
  });

  test("search finds a file by name through the search box", async ({ page }) => {
    const dir = await testDir("find");
    const needle = `needle${Date.now().toString(36)}`;
    await core.put(`${dir}/${needle}-report.md`, "# found\n");
    await core.put(`${dir}/decoy.md`, "# decoy\n");
    await openApp(page);
    await enter(page, dir);
    const box = page.getByRole("textbox", { name: "Search" });
    await box.fill(needle);
    await expect(row(page, `${needle}-report.md`)).toBeVisible({ timeout: 5000 });
    await expect(row(page, "decoy.md")).toHaveCount(0);
    expect(await names(page)).toEqual([`${needle}-report.md`]);
    expect(await core.search(needle)).toEqual([`${dir}/${needle}-report.md`]);
    await expect(cell(row(page, `${needle}-report.md`), "from")).toHaveText(/^pc-1 · \S/);
    // clearing the box brings the folder back
    await box.fill("");
    await expect(row(page, "decoy.md")).toBeVisible();
    expect((await stateOf(page)).activePath).toBe(`${SCHEME}${dir.slice(1)}`);
  });

  test("selection with Ctrl and Shift, Open column, Share to Netting disabled for Shared items, status bar (A)", async ({ page }) => {
    const dir = await testDir("sel");
    await core.put(`${dir}/a.md`, "# alpha text\n");
    await core.put(`${dir}/b.md`, "# beta text\n");
    await core.put(`${dir}/c.md`, "# gamma text\n");
    await openApp(page);
    await enter(page, dir);
    await expect(page.getByTestId("statusbar")).toContainText(/3 items/);

    await selectRow(page, "a.md");
    expect((await stateOf(page)).selection).toEqual(["a.md"]);
    // Open: the selected file's last save, read-only, on the canvas
    await expect(page.getByTestId("col-open")).toContainText("alpha text");
    await expect(button(page, "Share to Netting")).toBeDisabled(); // it is in Shared already
    await expect(button(page, "Rename")).toBeEnabled();
    await page.getByTestId("col-open").getByRole("button", { name: "Open in Collide to edit" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Collide hookup comes in Collide's next run" })).toBeVisible();

    await cell(row(page, "c.md"), "name").click({ modifiers: ["Control"] });
    expect((await stateOf(page)).selection).toEqual(["a.md", "c.md"]);
    await expect(button(page, "Rename")).toBeDisabled(); // one item at a time (A)
    await expect(page.getByTestId("statusbar")).toContainText(/2 items selected/);

    await selectRow(page, "a.md");
    await cell(row(page, "c.md"), "name").click({ modifiers: ["Shift"] });
    expect((await stateOf(page)).selection).toEqual(["a.md", "b.md", "c.md"]);
  });

  test("with nothing selected, Cut, Copy, Rename, Share to Netting and Delete are disabled; Add files is not", async ({ page }) => {
    const dir = await testDir("none");
    await core.put(`${dir}/only.txt`, "x");
    await openApp(page);
    await enter(page, dir);
    for (const name of ["Cut", "Copy", "Rename", "Share to Netting", "Delete"]) await expect(button(page, name)).toBeDisabled();
    await expect(button(page, "Add files")).toBeEnabled();
  });

  test("Frequent adds up to 3 automatic folders, the most opened first; pins stay on top", async ({ page }) => {
    const dir = await testDir("freq");
    for (const f of ["f1", "f2", "f3", "f4"]) await core.mkdirp(`${dir}/${f}`);
    await openApp(page);
    await enter(page, dir);
    const dirName = dir.slice(1);
    const opens: Record<string, number> = { f1: 4, f2: 3, f3: 2, f4: 1 };
    for (const [f, n] of Object.entries(opens)) {
      for (let i = 0; i < n; i++) {
        await cell(row(page, f), "name").click();
        await expect.poll(async () => (await stateOf(page)).activePath).toBe(`${SCHEME}${dirName}/${f}`);
        await page.getByRole("button", { name: "Back", exact: true }).click(); // Back does not count as opening
        await expect.poll(async () => (await stateOf(page)).activePath).toBe(`${SCHEME}${dirName}`);
      }
    }
    const s = await stateOf(page);
    const auto = s.frequent.filter((f) => !f.pinned);
    expect(auto.map((f) => f.name)).toEqual(["f1", "f2", "f3"]); // not f4 (once) and not the parent (once)
    expect(s.frequent).toHaveLength(3);
    const rowsInFrequent = page.getByTestId("col-sidebar").locator('[data-testid="side-row"][data-section="frequent"]');
    await expect(rowsInFrequent).toHaveText([/f1/, /f2/, /f3/]);
    for (const f of s.frequent) expect(f.path).toBe(`${SCHEME}${dirName}/${f.name}`);
  });

  test("History keeps the last 12 opened folders, newest first, and shows them when expanded", async ({ page }) => {
    const dir = await testDir("hist");
    const subs = Array.from({ length: 14 }, (_, i) => `f${String(i + 1).padStart(2, "0")}`);
    for (const f of subs) await core.mkdirp(`${dir}/${f}`);
    await openApp(page);
    await enter(page, dir);
    const dirName = dir.slice(1);
    for (const [i, f] of subs.entries()) {
      await cell(row(page, f), "name").click();
      await expect.poll(async () => (await stateOf(page)).activePath).toBe(`${SCHEME}${dirName}/${f}`);
      if (i < subs.length - 1) {
        await page.getByRole("button", { name: "Up one level" }).click();
        await expect.poll(async () => (await stateOf(page)).activePath).toBe(`${SCHEME}${dirName}`);
      }
    }
    const h = (await stateOf(page)).history;
    expect(h).toHaveLength(12);
    expect(h[0]!.name).toBe("f14");
    expect(h.map((x) => x.name)).not.toContain("f01");
    expect(h.map((x) => x.name)).not.toContain("f02");
    expect(h.map((x) => x.name)).not.toContain("f03");
    expect(new Set(h.map((x) => x.path)).size).toBe(12); // no folder twice
    // collapsed by default; expanding shows the same 12, in the same order
    await expect(page.getByRole("button", { name: "Expand History" })).toBeVisible();
    await page.getByRole("button", { name: "Expand History" }).click();
    const rowsInHistory = page.getByTestId("col-sidebar").locator('[data-testid="side-row"][data-section="history"]');
    await expect(rowsInHistory).toHaveCount(12);
    await expect(rowsInHistory.first()).toHaveAttribute("data-name", "f14");
    expect(await rowsInHistory.evaluateAll((els) => els.map((e) => e.getAttribute("data-path")))).toEqual(h.map((x) => x.path));
  });

  test("pins and history are remembered when the page is reloaded", async ({ page }) => {
    const dir = await testDir("mem");
    await core.mkdirp(`${dir}/inner`);
    await openApp(page);
    const dirName = dir.slice(1);
    await enter(page, dir);
    const side = page.getByTestId("col-sidebar");
    const treeRow = side.locator(`[data-testid="side-row"][data-section="shared"][data-name="${dirName}"]`);
    await treeRow.hover();
    await treeRow.getByRole("button", { name: "Pin to Frequent" }).click();
    await expect.poll(async () => (await stateOf(page)).frequent.map((f) => [f.name, f.pinned])).toContainEqual([dirName, true]);
    await cell(row(page, "inner"), "name").click();
    await expect.poll(async () => (await stateOf(page)).history[0]?.name).toBe("inner");

    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
    const s = await stateOf(page);
    expect(s.frequent.find((f) => f.name === dirName)).toEqual({ name: dirName, path: `${SCHEME}${dirName}`, pinned: true });
    expect(s.history.map((h) => h.name).slice(0, 2)).toEqual(["inner", dirName]);
  });

  test("offline: Shared is greyed, the last-known list stays and is marked not current, no write is attempted", async ({ page }) => {
    const dir = await testDir("off");
    await core.put(`${dir}/known-a.txt`, "a");
    await core.put(`${dir}/known-b.txt`, "b");
    await openApp(page);
    await enter(page, dir);
    await selectRow(page, "known-a.txt");
    await expect(files(page)).toHaveAttribute("data-stale", "false");
    await expect(page.getByTestId("stale-banner")).toHaveCount(0);
    const before = await names(page);
    expect(before).toEqual(["known-a.txt", "known-b.txt"]);

    const writes: string[] = [];
    page.on("request", (r) => {
      if (!["GET", "HEAD", "OPTIONS"].includes(r.method())) writes.push(`${r.method()} ${r.url()}`);
    });

    await control("core/stop");
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 5000 });
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*offline\s*$/);
    // the last-known list is still there, marked as not current
    await expect(files(page)).toHaveAttribute("data-stale", "true");
    await expect(page.getByTestId("stale-banner")).toContainText(/last known/i);
    expect(await names(page)).toEqual(before);
    expect((await stateOf(page)).activePath).toBe(`${SCHEME}${dir.slice(1)}`);

    // write buttons are disabled, and so are the writing items of •••
    for (const name of [/^New/, "Add files", "Cut", "Paste", "Rename", "Share to Netting", "Delete"]) await expect(button(page, name)).toBeDisabled();
    await button(page, "See more").click();
    for (const name of ["Download", /^Move to/, "Restore from Trash"]) await expect(page.getByRole("menuitem", { name })).toBeDisabled();
    await page.keyboard.press("Escape");
    // trying anyway (forced clicks, the Delete key) sends nothing
    await button(page, "Delete").click({ force: true });
    await button(page, "Rename").click({ force: true });
    await selectRow(page, "known-b.txt").catch(() => undefined);
    await page.keyboard.press("Delete");
    await page.keyboard.press("F2");
    await page.waitForTimeout(500);
    expect(writes).toEqual([]);
    expect(await names(page)).toEqual(before);

    // the core is back: the list is current again and writing works
    await control("core/start");
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 5000 });
    await expect(files(page)).toHaveAttribute("data-stale", "false", { timeout: 5000 });
    await expect(page.getByTestId("stale-banner")).toHaveCount(0);
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
    await expect(button(page, "Add files")).toBeEnabled();
    await expect(toolbar(page)).toBeVisible();
  });
});

test.describe("T3 shared explorer (phone 400 x 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("the explorer loads Shared on a phone viewport: path in the hook, a list, no uncaught error", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const dir = await testDir("phone");
    await core.put(`${dir}/p.txt`, "phone\n");
    await openApp(page);
    expect((await stateOf(page)).activePath).toBe(SCHEME);
    await expect(page.getByTestId("col-files")).toBeAttached();
    expect(await page.locator("[data-col]").count()).toBe(4);
    expect(errors).toEqual([]);
  });
});
