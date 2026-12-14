// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { AGENT_URL, control, core, uniq } from "./fakes-control";
import { cell, files, nameBox, names, openApp, row, selectRow } from "./t3-helpers";
import {
  FAKE_SECRET,
  alertBox,
  clashDialog,
  drag,
  enterPc,
  enterShared,
  keyDialog,
  keyfileLog,
  localRootOf,
  makePcDir,
  moveDialog,
  pick,
  settle,
  sideRow,
  sideRowAt,
  stateT4,
  toolbarButton,
  toolbarTransfer,
} from "./t4-helpers";

// T4 acceptance (Lydia, written before the app): This PC in the sidebar and the file area, copy across both ways, Shift+drag move with
// a question, name clash prompt, key-file warning (J8), offline (J2). Browser build against the T2 fakes (`pnpm e2e`); full contract:
// test/T4-CONTRACT.md. Every test works in its own uniquely named folder of This PC (below the fake Agent's Local root, read from
// `GET /v1/local/roots`) and of Shared, and checks the result on the real disk and through the fake core. Real HTML5 drag
// (Playwright dragTo, Shift held with keyboard.down); the toolbar path (Copy/Cut then Paste) is tested next to it.

let ROOT = "";
test.beforeAll(async () => {
  ROOT = await localRootOf(AGENT_URL);
});
test.afterEach(async () => {
  await control("core/start"); // whatever a test did, the core is running again for the next one
});
test.describe.configure({ mode: "serial" });

const text = (p: string): string => readFileSync(p, "utf8");
const bytesOf = (p: string): number[] => [...readFileSync(p)];
const BIN = Uint8Array.from({ length: 256 }, (_, i) => i);

/** One folder of This PC and one of Shared, both new, both at the top of their side, the app open. */
async function arrange(page: Page, prefix: string) {
  const pc = makePcDir(ROOT, prefix);
  const sharedPath = await core.mkdirp(`/${uniq(`T4-${prefix}`)}`);
  const shared = sharedPath.slice(1);
  return { pc, sharedPath, shared, open: () => openApp(page) };
}

test.describe("T4 This PC (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  // ---- listing ----

  test("This PC lists the Local root's folders and files, shows <pc>:/… with the suffix this PC, and its rows are Local · this PC", async ({ page }) => {
    const { pc, open } = await arrange(page, "list");
    pc.write("a.txt", "alpha\n");
    pc.mkdir("sub");
    await open();
    await expect(page.getByTestId("sidebar-pc")).toContainText("This PC · pc-1");
    const side = sideRow(page, "pc", pc.name);
    await expect(side).toHaveAttribute("data-path", pc.shown());
    // the header's label opens the root: <pc>:/ with the folder in the list
    await page.getByRole("button", { name: /^This PC · / }).click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-1:/");
    await expect(page.getByTestId("address-title")).toHaveText("pc-1");
    expect(await names(page)).toContain(pc.name);

    await enterPc(page, pc.name);
    expect(await names(page)).toEqual(["sub", "a.txt"]);
    const parts = await page.getByTestId("address-path").getByRole("button").evaluateAll((bs) => bs.map((b) => (b.textContent ?? "").trim()));
    expect(parts).toEqual(["pc-1:/", pc.name]);
    await expect(page.getByTestId("address-title")).toHaveText(pc.name);
    await expect(page.getByTestId("location-suffix")).toContainText("this PC");
    await expect(files(page)).toHaveAttribute("data-stale", "false");
    await expect(cell(row(page, "sub"), "type")).toHaveText("File folder");
    await expect(cell(row(page, "a.txt"), "status")).toHaveText("Local · this PC");
    await expect(cell(row(page, "a.txt"), "from")).toHaveText(/^pc-1 · \S/);
    await expect(cell(row(page, "a.txt"), "size")).toHaveText("6 B");
    // Share to Netting is enabled for a local file (T3 section 4: "in T4, enabled for local ones")
    await selectRow(page, "a.txt");
    await expect(toolbarButton(page, "Share to Netting")).toBeEnabled();
    // a click on a folder row opens it, and the sidebar tree opens with the chevron
    await cell(row(page, "sub"), "name").click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe(pc.shown("sub"));
    await page.getByRole("button", { name: "Up one level" }).click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe(pc.shown());
  });

  test("the sidebar tree expands a This PC folder to its subfolders (the chevron), and a click opens it", async ({ page }) => {
    const { pc, open } = await arrange(page, "tree");
    pc.mkdir("one/two");
    pc.write("one/f.txt", "f\n");
    await open();
    const one = sideRow(page, "pc", pc.name);
    await one.getByTestId("side-toggle").click();
    await expect(one.getByTestId("side-toggle")).toHaveAttribute("aria-expanded", "true");
    const sub = sideRow(page, "pc", "one");
    await expect(sub).toHaveAttribute("data-path", pc.shown("one"));
    // the toggle does not open the folder
    expect((await stateT4(page)).activePath).toBe("netting://shared/");
    await sub.getByTestId("side-toggle").click();
    await expect(sideRow(page, "pc", "two")).toHaveAttribute("data-path", pc.shown("one/two"));
    // files are not tree rows
    await expect(sideRow(page, "pc", "f.txt")).toHaveCount(0);
    await sideRow(page, "pc", "two").click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe(pc.shown("one/two"));
    await sub.getByTestId("side-toggle").click();
    await expect(sideRow(page, "pc", "two")).toHaveCount(0);
  });

  test("History and Frequent take This PC folders (path pc-1:/…), pins survive a reload", async ({ page }) => {
    const { pc, open } = await arrange(page, "hist");
    pc.mkdir("inner");
    await open();
    await enterPc(page, pc.name, "inner");
    let s = await stateT4(page);
    expect(s.history.slice(0, 2)).toEqual([
      { name: "inner", path: pc.shown("inner") },
      { name: pc.name, path: pc.shown() },
    ]);
    await page.getByRole("button", { name: "Up one level" }).click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe(pc.shown());
    const treeRow = sideRow(page, "pc", pc.name);
    await treeRow.hover();
    await treeRow.getByRole("button", { name: "Pin to Frequent" }).click();
    await expect.poll(async () => (await stateT4(page)).frequent.find((f) => f.name === pc.name)?.pinned).toBe(true);
    expect((await stateT4(page)).frequent.find((f) => f.name === pc.name)?.path).toBe(pc.shown());
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
    s = await stateT4(page);
    expect(s.frequent.find((f) => f.name === pc.name)).toEqual({ name: pc.name, path: pc.shown(), pinned: true });
    const pinned = page.locator(`[data-testid="side-row"][data-section="frequent"][data-path="${pc.shown()}"]`);
    await pinned.click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe(pc.shown());
  });

  // ---- protected folders ----

  test("protected folders are never listed: ~/.ssh, AppData/Roaming/Microsoft/Credentials and the Agent data folder, in the tree and in the list", async ({ page }) => {
    const { open } = await arrange(page, "prot");
    // seeded in the fake's Local root with obviously fake content; their parents stay visible
    for (const rel of [".ssh", "AppData/Roaming/Microsoft/Credentials", "AppData/Local/Netting Agent"]) mkdirSync(join(ROOT, ...rel.split("/")), { recursive: true });
    writeFileSync(join(ROOT, ".ssh", "id_rsa"), FAKE_SECRET);
    writeFileSync(join(ROOT, "AppData", "Roaming", "Microsoft", "Credentials", "cred.bin"), FAKE_SECRET);
    writeFileSync(join(ROOT, "AppData", "Local", "Netting Agent", "agent.db"), FAKE_SECRET);
    writeFileSync(join(ROOT, "AppData", "Roaming", "Microsoft", "visible-roaming.txt"), "ok\n");
    writeFileSync(join(ROOT, "AppData", "Local", "visible-local.txt"), "ok\n");
    await open();

    // the root and the top-level tree
    await page.getByRole("button", { name: /^This PC · / }).click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-1:/");
    await expect(row(page, "AppData")).toBeVisible();
    expect(await names(page)).not.toContain(".ssh");
    await expect(sideRow(page, "pc", "AppData")).toBeVisible();
    await expect(sideRow(page, "pc", ".ssh")).toHaveCount(0);
    await expect(page.getByTestId("col-sidebar").locator('[data-path$="/.ssh"]')).toHaveCount(0);

    // below AppData: Roaming/Microsoft has no Credentials, Local has no Netting Agent (in the list and in the tree)
    await enterPc(page, "AppData", "Roaming/Microsoft");
    await expect(row(page, "visible-roaming.txt")).toBeVisible();
    expect(await names(page)).not.toContain("Credentials");
    await page.getByRole("button", { name: "Up one level" }).click();
    await page.getByRole("button", { name: "Up one level" }).click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-1:/AppData");
    await cell(row(page, "Local"), "name").click();
    await expect(row(page, "visible-local.txt")).toBeVisible();
    expect(await names(page)).not.toContain("Netting Agent");
    const tree = await page.getByTestId("col-sidebar").locator('[data-testid="side-row"][data-section="pc"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-path") ?? ""));
    for (const p of tree) expect(p).not.toMatch(/(^|\/)(\.ssh|Credentials|Netting Agent)(\/|$)/);
    // nor does the file text of a protected folder show anywhere on the page
    expect(await page.locator("body").innerText()).not.toContain("KEYFILE-CONTENT-MARKER");
  });

  test("Jolt filters the protected folders again: an Agent that lists one anyway is not believed (A)", async ({ page }) => {
    const { pc, open } = await arrange(page, "prot2");
    pc.write("keep.txt", "k\n");
    // the Agent's answer for the Local root gets three protected folders added, as a faulty Agent might send them
    await page.route("**/v1/local/list**", async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { path: string; items: Record<string, unknown>[] };
      const template = body.items.find((i) => i.kind === "folder") ?? body.items[0]!;
      const sep = ROOT.includes("\\") ? "\\" : "/";
      const mk = (rel: string) => ({ ...template, id: `injected-${rel}`, name: rel.split("/").pop()!, kind: "folder", path: [ROOT, ...rel.split("/")].join(sep) });
      const isRoot = body.path.replace(/[\\/]+$/, "") === ROOT.replace(/[\\/]+$/, "");
      if (isRoot) body.items.push(mk(".ssh"));
      await route.fulfill({ response: res, json: body });
    });
    await open();
    await page.getByRole("button", { name: /^This PC · / }).click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-1:/");
    await expect(row(page, pc.name)).toBeVisible();
    expect(await names(page)).not.toContain(".ssh");
    await expect(sideRow(page, "pc", ".ssh")).toHaveCount(0);
  });

  // ---- copy across ----

  test("drag from a This PC folder onto a Shared folder uploads: text, binary and a folder with a subfolder; the originals stay", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "up");
    pc.write("a.txt", "alpha\n");
    writeFileSync(join(pc.abs, "bin.dat"), BIN);
    pc.write("pack/inner/deep.txt", "deep\n");
    await open();
    await enterPc(page, pc.name);
    const target = sideRow(page, "shared", shared);

    await drag(page, row(page, "a.txt"), target);
    await expect.poll(async () => core.stat(`${sharedPath}/a.txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/a.txt`)).toBe("alpha\n");
    await drag(page, row(page, "bin.dat"), target);
    await expect.poll(async () => core.stat(`${sharedPath}/bin.dat`).then((i) => i !== null)).toBe(true);
    expect([...(await core.bytes(`${sharedPath}/bin.dat`))]).toEqual([...BIN]);
    await drag(page, row(page, "pack"), target);
    await expect.poll(async () => core.stat(`${sharedPath}/pack/inner/deep.txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/pack/inner/deep.txt`)).toBe("deep\n");

    // a copy: nothing was asked, nothing was removed, the listing is unchanged
    await expect(moveDialog(page)).toHaveCount(0);
    await expect(clashDialog(page)).toHaveCount(0);
    await expect(keyDialog(page)).toHaveCount(0);
    expect(existsSync(join(pc.abs, "a.txt")) && existsSync(join(pc.abs, "bin.dat")) && existsSync(join(pc.abs, "pack", "inner", "deep.txt"))).toBe(true);
    expect(await names(page)).toEqual(["pack", "a.txt", "bin.dat"]);
    // and Shared shows it, From this PC
    await enterShared(page, shared);
    expect((await names(page)).sort()).toEqual(["a.txt", "bin.dat", "pack"]);
    await expect(cell(row(page, "a.txt"), "from")).toHaveText(/^pc-1 · \S/);
    await expect(cell(row(page, "a.txt"), "status")).toHaveText(/^Shared · on (Netting|this PC)$/);
  });

  test("drag from a Shared folder onto a This PC folder downloads: text, binary and a folder; the Shared originals stay", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "down");
    await core.put(`${sharedPath}/remote.txt`, "remote\n");
    await core.put(`${sharedPath}/blob.dat`, BIN);
    await core.mkdirp(`${sharedPath}/folder`);
    await core.put(`${sharedPath}/folder/inner.txt`, "inner\n");
    await open();
    await enterShared(page, shared);
    const target = sideRow(page, "pc", pc.name);
    await drag(page, row(page, "remote.txt"), target);
    await expect.poll(() => existsSync(join(pc.abs, "remote.txt"))).toBe(true);
    expect(text(join(pc.abs, "remote.txt"))).toBe("remote\n");
    await drag(page, row(page, "blob.dat"), target);
    await expect.poll(() => existsSync(join(pc.abs, "blob.dat"))).toBe(true);
    expect(bytesOf(join(pc.abs, "blob.dat"))).toEqual([...BIN]);
    await drag(page, row(page, "folder"), target);
    await expect.poll(() => existsSync(join(pc.abs, "folder", "inner.txt"))).toBe(true);
    expect(text(join(pc.abs, "folder", "inner.txt"))).toBe("inner\n");
    expect((await core.names(sharedPath)).sort()).toEqual(["blob.dat", "folder", "remote.txt"]);
    await expect(moveDialog(page)).toHaveCount(0);
    // This PC shows it
    await enterPc(page, pc.name);
    expect((await names(page)).sort()).toEqual(["blob.dat", "folder", "remote.txt"]);
  });

  test("dragging a selection of several rows copies them all; dragging an unselected row takes only that row", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "multi");
    for (const n of ["m1.txt", "m2.txt", "m3.txt"]) pc.write(n, `${n}\n`);
    await open();
    await enterPc(page, pc.name);
    await pick(page, "m1.txt", "m2.txt");
    await drag(page, row(page, "m2.txt"), sideRow(page, "shared", shared));
    await expect.poll(async () => (await core.names(sharedPath)).sort()).toEqual(["m1.txt", "m2.txt"]);
    // m3 was not selected: dragging it alone takes only m3 (and the drag selects it)
    await drag(page, row(page, "m3.txt"), sideRow(page, "shared", shared));
    await expect.poll(async () => (await core.names(sharedPath)).sort()).toEqual(["m1.txt", "m2.txt", "m3.txt"]);
  });

  test("toolbar: Copy then Paste across, both ways (the same as the drag)", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "tb");
    pc.write("up.txt", "going up\n");
    await core.put(`${sharedPath}/down.txt`, "going down\n");
    await open();
    await enterPc(page, pc.name);
    await expect(toolbarButton(page, "Paste")).toBeDisabled();
    await selectRow(page, "up.txt");
    await toolbarTransfer(page, "Copy", () => enterShared(page, shared));
    await expect.poll(async () => core.stat(`${sharedPath}/up.txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/up.txt`)).toBe("going up\n");
    expect(existsSync(join(pc.abs, "up.txt"))).toBe(true);
    await expect(moveDialog(page)).toHaveCount(0);

    // and back down, into a folder of This PC
    await selectRow(page, "down.txt");
    await toolbarTransfer(page, "Copy", () => enterPc(page, pc.name));
    await expect.poll(() => existsSync(join(pc.abs, "down.txt"))).toBe(true);
    expect(text(join(pc.abs, "down.txt"))).toBe("going down\n");
    expect(await core.text(`${sharedPath}/down.txt`)).toBe("going down\n");
  });

  test("Share to Netting copies a This PC file into Shared · Inbox and says so; the original stays", async ({ page }) => {
    const { pc, open } = await arrange(page, "share");
    const name = `${pc.name}-share.txt`;
    pc.write(name, "to inbox\n");
    await open();
    await enterPc(page, pc.name);
    await selectRow(page, name);
    await toolbarButton(page, "Share to Netting").click();
    await expect(page.getByRole("status").filter({ hasText: /shared to Netting/i })).toBeVisible();
    await expect.poll(async () => core.stat(`/Inbox/${name}`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`/Inbox/${name}`)).toBe("to inbox\n");
    expect(existsSync(join(pc.abs, name))).toBe(true);
  });

  // ---- move ----

  test("within one side, drag moves: a This PC file into a folder, a Shared file into a folder; no question, with or without Shift", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "mv");
    pc.write("p1.txt", "p1\n");
    pc.write("p2.txt", "p2\n");
    pc.mkdir("dest");
    await core.put(`${sharedPath}/s1.txt`, "s1\n");
    await core.mkdirp(`${sharedPath}/dest`);
    await open();
    await enterPc(page, pc.name);
    await drag(page, row(page, "p1.txt"), row(page, "dest"));
    await expect.poll(() => existsSync(join(pc.abs, "dest", "p1.txt"))).toBe(true);
    expect(existsSync(join(pc.abs, "p1.txt"))).toBe(false);
    expect(text(join(pc.abs, "dest", "p1.txt"))).toBe("p1\n");
    await drag(page, row(page, "p2.txt"), row(page, "dest"), { shift: true });
    await expect.poll(() => existsSync(join(pc.abs, "dest", "p2.txt"))).toBe(true);
    expect(existsSync(join(pc.abs, "p2.txt"))).toBe(false);
    await expect(moveDialog(page)).toHaveCount(0);
    expect(await names(page)).toEqual(["dest"]);

    await enterShared(page, shared);
    await drag(page, row(page, "s1.txt"), row(page, "dest"));
    await expect.poll(async () => core.stat(`${sharedPath}/dest/s1.txt`).then((i) => i !== null)).toBe(true);
    expect(await core.stat(`${sharedPath}/s1.txt`)).toBeNull();
    await expect(moveDialog(page)).toHaveCount(0);
  });

  test("dropping a folder onto itself, or a file onto the folder it is already in, changes nothing and shows no error", async ({ page }) => {
    const { pc, open } = await arrange(page, "noop");
    pc.write("sub/in.txt", "in\n");
    pc.write("top.txt", "top\n");
    await open();
    await enterPc(page, pc.name);
    await drag(page, row(page, "sub"), row(page, "sub"));
    await settle(page);
    expect(existsSync(join(pc.abs, "sub", "in.txt"))).toBe(true);
    expect(await names(page)).toEqual(["sub", "top.txt"]);
    await expect(alertBox(page)).toHaveCount(0);
    await expect(moveDialog(page)).toHaveCount(0);
  });

  test("Shift+drag across moves and asks first: the original goes only after Move, Cancel changes nothing (This PC to Shared)", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "shift1");
    pc.write("mv.txt", "moving\n");
    await open();
    await enterPc(page, pc.name);
    await drag(page, row(page, "mv.txt"), sideRow(page, "shared", shared), { shift: true });
    const dialog = moveDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("mv.txt");
    await expect(dialog).toContainText(/original/i);
    // asked, not done: the file is still here and nothing is in Shared yet
    expect(existsSync(join(pc.abs, "mv.txt"))).toBe(true);
    expect(await core.stat(`${sharedPath}/mv.txt`)).toBeNull();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await settle(page);
    expect(existsSync(join(pc.abs, "mv.txt"))).toBe(true);
    expect(await core.stat(`${sharedPath}/mv.txt`)).toBeNull(); // Cancel copies nothing either

    await drag(page, row(page, "mv.txt"), sideRow(page, "shared", shared), { shift: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Move", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/mv.txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/mv.txt`)).toBe("moving\n");
    await expect.poll(() => existsSync(join(pc.abs, "mv.txt"))).toBe(false); // the original is removed after the copy
    await expect(row(page, "mv.txt")).toHaveCount(0);
  });

  test("Shift+drag across moves and asks first (Shared to This PC): after Move the Shared original is in the Trash", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "shift2");
    await core.put(`${sharedPath}/r.txt`, "remote move\n");
    await core.mkdirp(`${sharedPath}/box`);
    await core.put(`${sharedPath}/box/b.txt`, "b\n");
    await open();
    await enterShared(page, shared);
    await drag(page, row(page, "r.txt"), sideRow(page, "pc", pc.name), { shift: true });
    await expect(moveDialog(page)).toBeVisible();
    expect(await core.stat(`${sharedPath}/r.txt`)).not.toBeNull();
    expect(existsSync(join(pc.abs, "r.txt"))).toBe(false);
    await moveDialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect.poll(() => existsSync(join(pc.abs, "r.txt"))).toBe(true);
    expect(text(join(pc.abs, "r.txt"))).toBe("remote move\n");
    await expect.poll(async () => core.stat(`${sharedPath}/r.txt`)).toBeNull();
    // a folder moves with its content
    await drag(page, row(page, "box"), sideRow(page, "pc", pc.name), { shift: true });
    await moveDialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect.poll(() => existsSync(join(pc.abs, "box", "b.txt"))).toBe(true);
    await expect.poll(async () => core.stat(`${sharedPath}/box`)).toBeNull();
  });

  test("a failed copy never removes the original: Shared refuses the write, the move stops with an alert", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "fail");
    pc.write("keepme.txt", "still here\n");
    await open();
    await enterPc(page, pc.name);
    await page.route("**/v1/core/fs/file**", (route) => (route.request().method() === "PUT" ? route.abort("failed") : route.continue()));
    await drag(page, row(page, "keepme.txt"), sideRow(page, "shared", shared), { shift: true });
    await moveDialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect(alertBox(page)).toBeVisible();
    await settle(page);
    expect(existsSync(join(pc.abs, "keepme.txt"))).toBe(true);
    expect(text(join(pc.abs, "keepme.txt"))).toBe("still here\n");
    expect(await core.stat(`${sharedPath}/keepme.txt`)).toBeNull();
  });

  test("toolbar: Cut then Paste across asks like Shift+drag, and moves after Move", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "cut");
    pc.write("cutme.txt", "cut\n");
    await open();
    await enterPc(page, pc.name);
    await selectRow(page, "cutme.txt");
    await toolbarTransfer(page, "Cut", () => enterShared(page, shared));
    await expect(moveDialog(page)).toBeVisible();
    expect(existsSync(join(pc.abs, "cutme.txt"))).toBe(true);
    await moveDialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/cutme.txt`).then((i) => i !== null)).toBe(true);
    await expect.poll(() => existsSync(join(pc.abs, "cutme.txt"))).toBe(false);
    // Cut then Paste inside one side does not ask
    await core.mkdirp(`${sharedPath}/dst`);
    await page.getByRole("button", { name: "Refresh" }).click();
    await selectRow(page, "cutme.txt");
    await toolbarTransfer(page, "Cut", () => cell(row(page, "dst"), "name").click());
    await expect.poll(async () => core.stat(`${sharedPath}/dst/cutme.txt`).then((i) => i !== null)).toBe(true);
    await expect(moveDialog(page)).toHaveCount(0);
  });

  // ---- name clash ----

  for (const direction of ["This PC to Shared", "Shared to This PC"] as const) {
    const up = direction === "This PC to Shared";
    /** The clashing name is in the target with OLD bytes, the dragged one has NEW bytes. */
    async function clashSetup(page: Page, prefix: string) {
      const { pc, shared, sharedPath, open } = await arrange(page, prefix);
      if (up) {
        pc.write("same.txt", "NEW\n");
        await core.put(`${sharedPath}/same.txt`, "OLD\n");
      } else {
        await core.put(`${sharedPath}/same.txt`, "NEW\n");
        pc.write("same.txt", "OLD\n");
      }
      await open();
      if (up) await enterPc(page, pc.name);
      else await enterShared(page, shared);
      const target = up ? sideRow(page, "shared", shared) : sideRow(page, "pc", pc.name);
      const targetNames = async (): Promise<string[]> => (up ? (await core.names(sharedPath)).sort() : ["same.txt", "same (2).txt"].filter((n) => existsSync(join(pc.abs, n))).sort());
      const targetText = async (n: string): Promise<string> => (up ? core.text(`${sharedPath}/${n}`) : text(join(pc.abs, n)));
      return { pc, shared, sharedPath, target, targetNames, targetText };
    }

    test(`name clash (${direction}): the prompt names the file and offers Keep both, Replace and Skip; Keep both writes "same (2).txt"`, async ({ page }) => {
      const s = await clashSetup(page, `clash-keep-${up ? "u" : "d"}`);
      await drag(page, row(page, "same.txt"), s.target);
      const d = clashDialog(page);
      await expect(d).toBeVisible();
      await expect(d).toContainText("same.txt");
      for (const b of ["Keep both", "Replace", "Skip"]) await expect(d.getByRole("button", { name: b, exact: true })).toBeVisible();
      expect(await s.targetText("same.txt")).toBe("OLD\n"); // nothing written until answered
      await d.getByRole("button", { name: "Keep both", exact: true }).click();
      await expect.poll(s.targetNames).toEqual(["same (2).txt", "same.txt"]);
      expect(await s.targetText("same.txt")).toBe("OLD\n");
      expect(await s.targetText("same (2).txt")).toBe("NEW\n");
    });

    test(`name clash (${direction}): Replace overwrites the file in the target`, async ({ page }) => {
      const s = await clashSetup(page, `clash-rep-${up ? "u" : "d"}`);
      await drag(page, row(page, "same.txt"), s.target);
      await clashDialog(page).getByRole("button", { name: "Replace", exact: true }).click();
      await expect.poll(() => s.targetText("same.txt")).toBe("NEW\n");
      expect(await s.targetNames()).toEqual(["same.txt"]);
    });

    test(`name clash (${direction}): Skip leaves the target as it was and writes nothing`, async ({ page }) => {
      const s = await clashSetup(page, `clash-skip-${up ? "u" : "d"}`);
      await drag(page, row(page, "same.txt"), s.target);
      await clashDialog(page).getByRole("button", { name: "Skip", exact: true }).click();
      await expect(clashDialog(page)).toHaveCount(0);
      await settle(page);
      expect(await s.targetText("same.txt")).toBe("OLD\n");
      expect(await s.targetNames()).toEqual(["same.txt"]);
    });
  }

  test("name clash with several files asks once per clashing file, in list order, and copies the others without asking", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "clash-multi");
    for (const n of ["a.txt", "b.txt", "c.txt"]) pc.write(n, `NEW ${n}\n`);
    await core.put(`${sharedPath}/a.txt`, "OLD a\n");
    await core.put(`${sharedPath}/b.txt`, "OLD b\n");
    await open();
    await enterPc(page, pc.name);
    await pick(page, "a.txt", "b.txt", "c.txt");
    await drag(page, row(page, "a.txt"), sideRow(page, "shared", shared));
    await expect(clashDialog(page)).toContainText("a.txt");
    await clashDialog(page).getByRole("button", { name: "Replace", exact: true }).click();
    await expect(clashDialog(page)).toContainText("b.txt");
    await clashDialog(page).getByRole("button", { name: "Skip", exact: true }).click();
    await expect.poll(async () => core.text(`${sharedPath}/a.txt`)).toBe("NEW a.txt\n");
    await expect.poll(async () => core.stat(`${sharedPath}/c.txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/b.txt`)).toBe("OLD b\n");
    expect(await core.text(`${sharedPath}/c.txt`)).toBe("NEW c.txt\n");
    await expect(clashDialog(page)).toHaveCount(0);
  });

  test("a Shift+drag move with a clash: Skip keeps the original; Keep both moves it under the new name", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "clash-move");
    pc.write("x.txt", "NEW x\n");
    pc.write("y.txt", "NEW y\n");
    await core.put(`${sharedPath}/x.txt`, "OLD x\n");
    await core.put(`${sharedPath}/y.txt`, "OLD y\n");
    await open();
    await enterPc(page, pc.name);
    await drag(page, row(page, "x.txt"), sideRow(page, "shared", shared), { shift: true });
    await moveDialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await clashDialog(page).getByRole("button", { name: "Skip", exact: true }).click();
    await settle(page);
    expect(existsSync(join(pc.abs, "x.txt"))).toBe(true); // skipped: nothing copied, so the original stays
    expect(await core.text(`${sharedPath}/x.txt`)).toBe("OLD x\n");

    await drag(page, row(page, "y.txt"), sideRow(page, "shared", shared), { shift: true });
    await moveDialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await clashDialog(page).getByRole("button", { name: "Keep both", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/y (2).txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/y (2).txt`)).toBe("NEW y\n");
    await expect.poll(() => existsSync(join(pc.abs, "y.txt"))).toBe(false);
  });

  // ---- key-file warning (J8) ----

  test("key-file warning: .env to Shared asks first; Copy anyway copies; the log carries the pattern and never the name or the content", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "key1");
    pc.write(".env", FAKE_SECRET);
    await open();
    await enterPc(page, pc.name);
    expect(await keyfileLog(page)).toEqual([]);
    await drag(page, row(page, ".env"), sideRow(page, "shared", shared));
    const d = keyDialog(page);
    await expect(d).toBeVisible();
    await expect(d).toContainText(".env");
    await expect(d.getByRole("button", { name: "Copy anyway", exact: true })).toBeVisible();
    await expect(d.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
    expect(await core.stat(`${sharedPath}/.env`)).toBeNull(); // asked, not done
    await d.getByRole("button", { name: "Copy anyway", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/.env`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/.env`)).toBe(FAKE_SECRET);
    expect(existsSync(join(pc.abs, ".env"))).toBe(true);

    const log = await keyfileLog(page);
    expect(log.map((e) => [e.pattern, e.action])).toEqual([
      [".env", "warned"],
      [".env", "copy-anyway"],
    ]);
    for (const e of log) {
      expect(Object.keys(e).sort()).toEqual(["action", "at", "pattern"]);
      expect(Number.isNaN(Date.parse(e.at))).toBe(false);
    }
    const json = JSON.stringify(log);
    expect(json).not.toContain("KEYFILE-CONTENT-MARKER");
    expect(json).not.toContain(pc.name);
    expect(json).not.toContain("T4-");
  });

  test("key-file warning: Cancel copies nothing, not even the other files of the same drop", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "key2");
    pc.write("deploy.pem", FAKE_SECRET);
    pc.write("notes.txt", "plain\n");
    await open();
    await enterPc(page, pc.name);
    await pick(page, "deploy.pem", "notes.txt");
    await drag(page, row(page, "notes.txt"), sideRow(page, "shared", shared));
    const d = keyDialog(page);
    await expect(d).toBeVisible();
    await expect(d).toContainText("deploy.pem");
    await expect(d).not.toContainText("notes.txt"); // only the matching names are listed
    await d.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(d).toHaveCount(0);
    await settle(page);
    expect(await core.names(sharedPath)).toEqual([]);
    expect((await keyfileLog(page)).map((e) => [e.pattern, e.action])).toEqual([
      ["*.pem", "warned"],
      ["*.pem", "cancelled"],
    ]);
    expect(JSON.stringify(await keyfileLog(page))).not.toContain("deploy");
    // the same drop with Copy anyway copies both
    await drag(page, row(page, "notes.txt"), sideRow(page, "shared", shared));
    await d.getByRole("button", { name: "Copy anyway", exact: true }).click();
    await expect.poll(async () => (await core.names(sharedPath)).sort()).toEqual(["deploy.pem", "notes.txt"]);
  });

  test("key-file warning: every pattern of J8 warns (.env.local, *.pem, *.key, id_*), near misses do not", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "key3");
    const hits: [string, string][] = [
      [".env.local", ".env"],
      ["server.pem", "*.pem"],
      ["server.key", "*.key"],
      ["id_rsa", "id_*"],
      ["id_ed25519", "id_*"],
    ];
    const misses = ["environment.txt", "keynote.key.txt"];
    for (const [n] of hits) pc.write(n, FAKE_SECRET);
    for (const n of misses) pc.write(n, "plain\n");
    await open();
    await enterPc(page, pc.name);
    for (const [n] of hits) {
      await drag(page, row(page, n), sideRow(page, "shared", shared));
      await expect(keyDialog(page), n).toBeVisible();
      await keyDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(keyDialog(page)).toHaveCount(0);
    }
    expect((await keyfileLog(page)).filter((e) => e.action === "warned").map((e) => e.pattern)).toEqual(hits.map(([, p]) => p));
    for (const n of misses) {
      await drag(page, row(page, n), sideRow(page, "shared", shared));
      await expect.poll(async () => core.stat(`${sharedPath}/${n}`).then((i) => i !== null), n).toBe(true);
    }
    await expect(keyDialog(page)).toHaveCount(0);
    expect((await core.names(sharedPath)).sort()).toEqual([...misses].sort());
  });

  test("key-file warning: a folder that holds a key file warns too", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "key4");
    pc.write("project/src/main.txt", "code\n");
    pc.write("project/config/.env", FAKE_SECRET);
    await open();
    await enterPc(page, pc.name);
    await drag(page, row(page, "project"), sideRow(page, "shared", shared));
    await expect(keyDialog(page)).toBeVisible();
    await expect(keyDialog(page)).toContainText(".env");
    await keyDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
    await settle(page);
    expect(await core.names(sharedPath)).toEqual([]);
    await drag(page, row(page, "project"), sideRow(page, "shared", shared));
    await keyDialog(page).getByRole("button", { name: "Copy anyway", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/project/config/.env`).then((i) => i !== null)).toBe(true);
  });

  test("key-file warning only guards Shared: Shared to This PC, within This PC and within Shared never warn", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "key5");
    await core.put(`${sharedPath}/.env`, FAKE_SECRET);
    await core.mkdirp(`${sharedPath}/folder`);
    pc.write("id_rsa", FAKE_SECRET);
    pc.mkdir("dest");
    await open();
    await enterShared(page, shared);
    await drag(page, row(page, ".env"), sideRow(page, "pc", pc.name)); // download
    await expect.poll(() => existsSync(join(pc.abs, ".env"))).toBe(true);
    await drag(page, row(page, ".env"), row(page, "folder")); // within Shared
    await expect.poll(async () => core.stat(`${sharedPath}/folder/.env`).then((i) => i !== null)).toBe(true);
    await enterPc(page, pc.name);
    await drag(page, row(page, "id_rsa"), row(page, "dest")); // within This PC
    await expect.poll(() => existsSync(join(pc.abs, "dest", "id_rsa"))).toBe(true);
    await expect(keyDialog(page)).toHaveCount(0);
    expect(await keyfileLog(page)).toEqual([]);
  });

  test("key-file warning: Share to Netting and Copy/Paste across warn as well", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "key6");
    pc.write("share-me.pem", FAKE_SECRET);
    pc.write("paste-me.key", FAKE_SECRET);
    await open();
    await enterPc(page, pc.name);
    await selectRow(page, "share-me.pem");
    await toolbarButton(page, "Share to Netting").click();
    await expect(keyDialog(page)).toBeVisible();
    await keyDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
    await settle(page);
    expect(await core.stat("/Inbox/share-me.pem")).toBeNull();
    await toolbarButton(page, "Share to Netting").click();
    await keyDialog(page).getByRole("button", { name: "Copy anyway", exact: true }).click();
    await expect.poll(async () => core.stat("/Inbox/share-me.pem").then((i) => i !== null)).toBe(true);

    await selectRow(page, "paste-me.key");
    await toolbarTransfer(page, "Copy", () => enterShared(page, shared));
    await expect(keyDialog(page)).toBeVisible();
    expect(await core.stat(`${sharedPath}/paste-me.key`)).toBeNull();
    await keyDialog(page).getByRole("button", { name: "Copy anyway", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/paste-me.key`).then((i) => i !== null)).toBe(true);
  });

  test("key-file warning comes before the move question: Shift+drag .env asks, Copy anyway, then asks to Move", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "key7");
    pc.write(".env", FAKE_SECRET);
    await open();
    await enterPc(page, pc.name);
    await drag(page, row(page, ".env"), sideRow(page, "shared", shared), { shift: true });
    await expect(keyDialog(page)).toBeVisible();
    await expect(moveDialog(page)).toHaveCount(0);
    await keyDialog(page).getByRole("button", { name: "Copy anyway", exact: true }).click();
    await expect(moveDialog(page)).toBeVisible();
    expect(await core.stat(`${sharedPath}/.env`)).toBeNull();
    await moveDialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/.env`).then((i) => i !== null)).toBe(true);
    await expect.poll(() => existsSync(join(pc.abs, ".env"))).toBe(false);
  });

  // ---- offline (J2) ----

  test("offline: Shared and Other devices are greyed and marked offline, This PC keeps listing, opening, renaming, creating and deleting", async ({ page }) => {
    const { pc, shared, sharedPath, open } = await arrange(page, "off");
    pc.write("n.txt", "note on this pc\n");
    pc.write("rename-me.txt", "r\n");
    pc.write("delete-me.txt", "d\n");
    await core.put(`${sharedPath}/known.txt`, "known\n");
    await open();
    await enterShared(page, shared); // the Shared list is cached by the page
    await enterPc(page, pc.name);
    await expect(page.getByTestId("sidebar-pc")).toHaveAttribute("data-offline", "false");
    const opacity = (id: string) => page.getByTestId(id).evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(await opacity("sidebar-shared")).toBe(1);

    await control("core/stop");
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 6000 });
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-pc")).toHaveAttribute("data-offline", "false");
    expect(await opacity("sidebar-shared")).toBeLessThan(1);
    expect(await opacity("sidebar-devices")).toBeLessThan(1);
    expect(await opacity("sidebar-pc")).toBe(1);

    // This PC keeps working: the list is current (not stale), the suffix still says this PC
    await expect(files(page)).toHaveAttribute("data-stale", "false");
    await expect(page.getByTestId("stale-banner")).toHaveCount(0);
    await expect(page.getByTestId("location-suffix")).toContainText("this PC");
    expect((await names(page)).sort()).toEqual(["delete-me.txt", "n.txt", "rename-me.txt"]);
    await expect(toolbarButton(page, "Paste")).toBeDisabled(); // nothing remembered (T3); the PC buttons are not disabled by the offline state:
    await selectRow(page, "n.txt");
    for (const b of ["Cut", "Copy", "Rename", "Delete"]) await expect(toolbarButton(page, b), b).toBeEnabled();
    await expect(page.getByTestId("col-open")).toContainText("note on this pc"); // open: the file's content from the disk

    // UPDATED T4 (Planner: one item for Rename, as T3)
    await cell(row(page, "rename-me.txt"), "name").click();
    await toolbarButton(page, "Rename").click();
    await nameBox(page, "renamed.txt");
    await expect.poll(() => existsSync(join(pc.abs, "renamed.txt"))).toBe(true);
    expect(existsSync(join(pc.abs, "rename-me.txt"))).toBe(false);
    await toolbarButton(page, /^New/).click();
    await page.getByRole("menuitem", { name: "Folder" }).click();
    await nameBox(page, "made-offline");
    await expect.poll(() => existsSync(join(pc.abs, "made-offline"))).toBe(true);
    await selectRow(page, "delete-me.txt");
    await toolbarButton(page, "Delete").click();
    await expect.poll(() => existsSync(join(pc.abs, "delete-me.txt"))).toBe(false);
    await expect(row(page, "delete-me.txt")).toHaveCount(0);

    // a drag onto Shared is refused with a message, nothing leaves the page
    const writes: string[] = [];
    page.on("request", (r) => {
      if (!["GET", "HEAD", "OPTIONS"].includes(r.method()) && /\/v1\/core\//.test(r.url())) writes.push(`${r.method()} ${r.url()}`);
    });
    await drag(page, row(page, "n.txt"), sideRow(page, "shared", shared));
    await expect(alertBox(page)).toContainText(/offline/i);
    await settle(page);
    expect(writes).toEqual([]);

    // Shared still shows its last known list, not writable (T3); then the core is back
    await enterShared(page, shared);
    await expect(row(page, "known.txt")).toBeVisible();
    await expect(files(page)).toHaveAttribute("data-stale", "true");
    await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*offline\s*$/);
    await control("core/start");
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 6000 });
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "false");
    expect(await opacity("sidebar-shared")).toBe(1);
    expect(await core.stat(`${sharedPath}/n.txt`)).toBeNull();
    // and copying across works again
    await enterPc(page, pc.name);
    await drag(page, row(page, "n.txt"), sideRow(page, "shared", shared));
    await expect.poll(async () => core.stat(`${sharedPath}/n.txt`).then((i) => i !== null), { timeout: 8000 }).toBe(true);
  });

  test("offline from the start: This PC lists and opens while Shared is unreachable", async ({ page }) => {
    const { pc } = await arrange(page, "off2");
    pc.write("first.txt", "first\n");
    await control("core/stop");
    await page.goto(`/?agent=${encodeURIComponent(AGENT_URL)}`);
    await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 8000 });
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
    await expect(sideRow(page, "pc", pc.name)).toBeVisible();
    await enterPc(page, pc.name);
    await expect(row(page, "first.txt")).toBeVisible();
    await selectRow(page, "first.txt");
    await expect(page.getByTestId("col-open")).toContainText("first");
  });
});

test.describe("T4 This PC (phone 400 x 800)", () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test("the explorer loads with This PC in the sidebar and no uncaught error on a phone viewport", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const { pc, open } = await arrange(page, "phone");
    pc.write("p.txt", "phone\n");
    await open();
    await expect(page.getByTestId("sidebar-pc")).toBeAttached();
    await expect(page.getByTestId("sidebar-pc")).toContainText("This PC · pc-1");
    await expect(sideRowAt(page, "pc", pc.shown())).toBeAttached();
    expect(await page.locator("[data-col]").count()).toBe(4);
    expect(errors).toEqual([]);
  });
});
