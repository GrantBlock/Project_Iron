// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { CONVEYOR, CONVEYOR_BODY, PUMP, SHARED, SHARED_ROOT, UPDATED_PC2, bodyOf, copyNameRe, frontMatterOf, hostPath, sharedFiles, todayCandidates, until, withLine } from "../test/t8-fixtures";
import { launch } from "./launch";

// T8 acceptance (Lydia, before the code): sync, offline queue and the Jolt conflict window in the real app, with a fake Netting host and two
// app instances `pc-1` and `pc-2`, each with its own userData (`xvfb-run -a pnpm e2e:electron`). The host and the disk are the judges: bytes on the
// host, the files in `<userData>/queue/` and `<userData>/cache/`, the host's write log. Contract: test/T8-CONTRACT.md. The Jolt window is the in-app
// one (the fake Jolt, ISSUES 8): its test ids are in the contract. A copy name has no brackets around the device name (A, contract).
test.describe.configure({ timeout: 120_000 });

type SyncState = { state: string; queued: number; conflicts: { library: string; path: string; mineRev: string; theirsRev: string; theirsPC: string }[] };
interface Tab { id: string; path: string | null; title: string; dirty: boolean; view: string; conflict?: boolean }
interface State { tabs: Tab[]; activeTab: string | null; lastSavedAt: string | null; syncState: string; sync: SyncState }
type Hooked = { __distill?: { state?: () => State } };
type Armed = { sync: { killDrain(o: { after: number; phase: "before-send" | "after-accept" }): void } };

const A = "Conveyor retrofit.md";
const B = "Pump skid notes.md";
const C = "Line 3 guides.md";
const ORDER = "Order UHMW wear strip, 30 ft.";
const RESET = "Reset the side guide to 11-1/4 in.";
const TARGET = "Target speed 38 ft/min at the infeed.";

interface PC {
  name: string;
  home: string;
  userData: string;
  app: ElectronApplication;
  page: Page;
  errors: string[];
  state: () => Promise<State>;
  sync: () => Promise<SyncState>;
  open: (rel: string) => Promise<void>;
  /** Click the end of the first line containing `needle` and type `text` there. */
  typeAt: (needle: string, text: string) => Promise<void>;
  queue: () => { id: string; path: string; baseRev: string; body: string; queuedAt: string; attempts: number }[];
  cached: (rel: string) => string | null;
  restart: () => Promise<void>;
  close: () => Promise<void>;
}

const editor = (page: Page) => page.getByTestId("editor");
const pill = (page: Page) => page.getByTestId("sync-pill");
const tabOf = (page: Page, title: string) => page.getByRole("tab").filter({ hasText: title });
const row = (page: Page, rel: string) => page.locator(`[data-testid="tree-item"][data-library="${SHARED.id}"][data-path="${rel}"]`).getByTestId("note-row");
const win = (page: Page) => page.getByTestId("conflict-window");

const hostEnv = (f: FakeNetting, name: string) => ({ DISTILL_NETTING_URL: f.url, DISTILL_NETTING_TOKEN: f.token, DISTILL_PC_NAME: name });

async function startPC(name: string, host: FakeNetting, opts: { env?: Record<string, string> } = {}): Promise<PC> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), `distill-t8-${name}-`)));
  const userData = join(home, "user-data");
  mkdirSync(userData, { recursive: true });
  writeFileSync(join(userData, "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false }] }));
  const env = { ...hostEnv(host, name), ...opts.env };
  const errors: string[] = [];
  const pc = { name, home, userData, errors } as PC;
  let session = await launch({ home, env });
  const attach = async () => {
    pc.app = session.app;
    const page = await session.app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    pc.page = page;
  };
  await attach();
  Object.assign(pc, {
    state: () => pc.page.evaluate(() => (window as unknown as Hooked).__distill!.state!()),
    sync: async () => (await pc.state()).sync,
    open: async (rel: string) => {
      await expect(row(pc.page, rel)).toBeVisible({ timeout: 20000 });
      await row(pc.page, rel).click();
      await expect(tabOf(pc.page, rel.replace(/\.md$/, "")).and(pc.page.locator('[aria-selected="true"]'))).toHaveCount(1);
      await expect(editor(pc.page)).toBeVisible();
    },
    typeAt: async (needle: string, text: string) => {
      await editor(pc.page).getByText(needle).first().click();
      await pc.page.keyboard.press("End");
      await pc.page.keyboard.type(text);
    },
    queue: () => {
      const dir = join(userData, "queue");
      return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(dir, f), "utf8"))) : [];
    },
    cached: (rel: string) => {
      const f = join(userData, "cache", SHARED.id, rel);
      return existsSync(f) ? readFileSync(f, "utf8") : null;
    },
    restart: async () => {
      await session.close({ keep: true });
      session = await launch({ home, env });
      await attach();
    },
    close: async () => {
      await session.close();
    },
  });
  return pc;
}

async function withHost(body: (host: FakeNetting) => Promise<void>) {
  const host = await startFakeNetting();
  for (const [p, text] of Object.entries(sharedFiles())) host.seed(hostPath(p), text, { pc: "pc-3" });
  try {
    await body(host);
    // The ticket's last bullet, seen from the host in every e2e: no PUT without If-Match (or a create's If-None-Match: *).
    for (const w of host.writes().filter((x) => x.method === "PUT")) expect(w.ifMatch !== null || w.ifNoneMatch === "*", `PUT ${w.path} without If-Match`).toBe(true);
  } finally {
    await host.stop().catch(() => undefined);
  }
}

async function withPCs(names: string[], body: (host: FakeNetting, pcs: PC[]) => Promise<void>) {
  await withHost(async (host) => {
    const pcs: PC[] = [];
    try {
      for (const n of names) pcs.push(await startPC(n, host));
      await body(host, pcs);
      for (const pc of pcs) expect(pc.errors, `${pc.name} console errors`).toEqual([]);
    } finally {
      for (const pc of pcs) {
        await pc.close().catch(() => undefined);
        rmSync(pc.home, { recursive: true, force: true });
      }
    }
  });
}

const pollSync = (pc: PC, state: string, timeout = 20000) => expect.poll(async () => (await pc.sync()).state, { timeout, message: `${pc.name} sync state` }).toBe(state);
const hostText = (h: FakeNetting, rel: string) => Buffer.from(h.read(hostPath(rel)) ?? new Uint8Array()).toString("utf8");
const waitDirtyFalse = (pc: PC, rel: string) => expect.poll(async () => (await pc.state()).tabs.find((t) => t.path === rel)?.dirty, { timeout: 10000 }).toBe(false);
const stays = async (check: () => Promise<boolean> | boolean, ms = 1500) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    expect(await check()).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
  }
};

/** The first successful PUT of `rel` that the host has logged (waits for it). */
const firstPut = (h: FakeNetting, rel: string) => until(() => h.writes().find((w) => w.method === "PUT" && w.path === hostPath(rel) && w.status === 200), `a PUT of ${rel} on the host`, 8000, 20);
/** The library-relative path of the copy of A that the host holds (waits for it). */
const copyOfA = (h: FakeNetting) => until(() => h.list(`${SHARED_ROOT}/`).map((p) => p.slice(SHARED_ROOT.length + 1)).find((p) => copyNameRe("Conveyor retrofit", "pc-1").test(p)), "the copy on the host", 15000, 50);
/** Poll `fn` every 40 ms until true; resolves with Date.now() when it was first seen (or throws after `ms`). */
const seenAt = async (fn: () => Promise<boolean> | boolean, what: string, ms: number): Promise<number> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return Date.now();
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`never seen within ${ms} ms: ${what}`);
};

/** pc-1 has A open and edited offline; pc-2's save of A is on the host; the host is back and the conflict window is open on pc-1. */
async function openConflict(host: FakeNetting, pc1: PC, edits: { mine: [string, string][]; theirs: string }) {
  await pc1.open(A);
  await expect.poll(() => pc1.cached(A), { timeout: 15000 }).toBe(CONVEYOR);
  const baseRev = host.rev(hostPath(A))!;
  host.setOffline(true);
  for (const [needle, text] of edits.mine) await pc1.typeAt(needle, text);
  await waitDirtyFalse(pc1, A);
  await expect(pill(pc1.page)).toHaveText("Offline, 1 queued", { timeout: 20000 });
  const mine = pc1.queue()[0].body;
  const theirs = edits.theirs;
  const theirsRev = host.externalWrite(hostPath(A), theirs, { pc: "pc-2" });
  host.clearWrites();
  host.setOffline(false);
  await expect(win(pc1.page)).toBeVisible({ timeout: 25000 });
  return { mine, theirs, theirsRev, baseRev };
}
const theirsReset = () => withLine(CONVEYOR, "Reset the side guide", "Reset the side guide to 11-1/2 in.", UPDATED_PC2);
const theirsTarget = () => withLine(CONVEYOR, "Target speed", "Target speed 36 ft/min at the infeed.", UPDATED_PC2);

test("[T8-0] with no host, state().sync is { state: 'no-host', queued: 0, conflicts: [] } and the pill says No Netting host", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t8-nohost-")));
  const root = join(home, "Plant Notes");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "Index.md"), "# Index\n");
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(
    join(home, "user-data", "libraries.json"),
    JSON.stringify({ version: 1, libraries: [{ id: "lib-local", name: "Plant Notes", root, scope: "local", isObsidianVault: false }, { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false }] }),
  );
  const s = await launch({ home });
  try {
    const page = await s.app.firstWindow();
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(pill(page)).toHaveText("No Netting host");
    const st = await page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
    expect(st.sync).toEqual({ state: "no-host", queued: 0, conflicts: [] });
    expect(st.syncState).toBe("no-host");
    expect(existsSync(join(home, "user-data", "queue")) ? readdirSync(join(home, "user-data", "queue")) : []).toEqual([]);
  } finally {
    await s.close();
  }
});

test("[T8-1] a save on pc-1 shows on pc-2 within 5 s of reaching the host (measured), in the open tab and in the cache of a closed note; pc-2 writes nothing and has no conflict", async () => {
  await withPCs(["pc-1", "pc-2"], async (host, [pc1, pc2]) => {
    for (const pc of [pc1, pc2]) await pollSync(pc, "online");
    await pc1.open(A);
    await pc2.open(A);
    await expect.poll(() => pc2.cached(B), { timeout: 15000, message: "pc-2 cached the note it never opened" }).toBe(PUMP);
    const rev0 = host.rev(hostPath(A))!;

    // An open clean tab on pc-2.
    await pc1.typeAt("Order UHMW", " Due Dec 18.");
    const put = await firstPut(host, A);
    expect(put.pc).toBe("pc-1");
    expect(put.ifMatch).toBe(rev0);
    const [shownAt, cachedAt] = await Promise.all([
      seenAt(async () => (await editor(pc2.page).innerText()).includes("Due Dec 18."), "pc-2's tab shows pc-1's edit", 20000),
      seenAt(() => pc2.cached(A)?.includes("Due Dec 18.") === true, "pc-2's cache has pc-1's edit", 20000),
    ]);
    expect(shownAt - put.at, "ms from the host accepting the save to pc-2's tab showing it").toBeLessThanOrEqual(5000);
    expect(cachedAt - put.at, "ms until pc-2's cache has it").toBeLessThanOrEqual(5000);
    expect(pc2.cached(A)).toBe(hostText(host, A));

    // A note pc-2 has no tab for: its cache follows too.
    await pc1.open(B);
    await pc1.typeAt("Panel B", " Checked.");
    const putB = await firstPut(host, B);
    const cachedB = await seenAt(() => pc2.cached(B)?.includes("Checked.") === true, "pc-2's cache of the note it has no tab for", 20000);
    expect(cachedB - putB.at, "ms until pc-2's cache of B has it").toBeLessThanOrEqual(5000);

    // pc-2 only looked: clean tab, no banner, no conflict, nothing written, state online.
    const st2 = await pc2.state();
    expect(st2.tabs.find((t) => t.path === A)).toMatchObject({ dirty: false });
    await expect(pc2.page.getByTestId("changed-on-disk")).toHaveCount(0);
    await expect(pc2.page.getByTestId("tab-conflict")).toHaveCount(0);
    await expect(win(pc2.page)).toHaveCount(0);
    expect(host.writes().filter((w) => w.pc === "pc-2")).toEqual([]);
    for (const pc of [pc1, pc2]) expect(await pc.sync()).toEqual({ state: "online", queued: 0, conflicts: [] });
    await expect(pill(pc2.page)).toHaveText("Synced");
  });
});

test("[T8-2] offline: stop the host, edit two notes on pc-1 -> 'Offline, 2 queued' (queued durably before they count as saved); host back -> the queue drains in order, both land, the queue is empty", async () => {
  await withPCs(["pc-1"], async (host, [pc]) => {
    await pollSync(pc, "online");
    await pc.open(A);
    await pc.open(B);
    await expect.poll(() => pc.cached(A) !== null && pc.cached(B) !== null, { timeout: 15000 }).toBe(true);
    const revA = host.rev(hostPath(A))!;
    const revB = host.rev(hostPath(B))!;
    host.setOffline(true);

    await tabOf(pc.page, "Conveyor retrofit").click();
    await pc.typeAt("Order UHMW", " Due Dec 18.");
    await waitDirtyFalse(pc, A);
    // "Saved" means durable: the entry is on disk by the time the tab is clean.
    expect(pc.queue().map((q) => q.path)).toEqual([hostPath(A)]);
    expect(pc.queue()[0]).toMatchObject({ baseRev: revA, attempts: expect.any(Number) });
    expect(pc.queue()[0].body).toContain("Order UHMW wear strip, 30 ft. Due Dec 18.");
    expect(bodyOf(pc.queue()[0].body)).toBe(CONVEYOR_BODY.replace(ORDER, `${ORDER} Due Dec 18.`));
    expect(frontMatterOf(pc.queue()[0].body)).toMatchObject({ id: frontMatterOf(CONVEYOR).id, created: frontMatterOf(CONVEYOR).created });

    await tabOf(pc.page, "Pump skid notes").click();
    await pc.typeAt("Panel B", " Checked.");
    await waitDirtyFalse(pc, B);
    expect(pc.queue().map((q) => q.path)).toEqual([hostPath(A), hostPath(B)]);

    await expect(pill(pc.page)).toHaveText("Offline, 2 queued", { timeout: 20000 });
    const off = await pc.state();
    expect(off.sync).toEqual({ state: "offline", queued: 2, conflicts: [] });
    expect(Object.keys(off.sync).sort()).toEqual(["conflicts", "queued", "state"]);
    expect(off.syncState).toBe("offline");
    expect(off.tabs.map((t) => t.dirty)).toEqual([false, false]);
    expect(off.lastSavedAt).not.toBeNull();
    expect(hostText(host, A)).toBe(CONVEYOR);
    expect(hostText(host, B)).toBe(PUMP);
    const queuedBodies = Object.fromEntries(pc.queue().map((q) => [q.path, q.body]));

    host.clearWrites();
    host.setOffline(false);
    await expect.poll(() => hostText(host, A) === queuedBodies[hostPath(A)] && hostText(host, B) === queuedBodies[hostPath(B)], { timeout: 25000, message: "both queued writes landed" }).toBe(true);
    await expect(pill(pc.page)).toHaveText("Synced", { timeout: 20000 });
    expect(await pc.sync()).toEqual({ state: "online", queued: 0, conflicts: [] });
    expect(pc.queue()).toEqual([]);
    const puts = host.writes().filter((w) => w.method === "PUT" && w.status === 200);
    expect(puts.map((w) => [w.path, w.ifMatch])).toEqual([[hostPath(A), revA], [hostPath(B), revB]]);
    expect(host.writes().filter((w) => w.status === 409)).toEqual([]);

    // The edit went on being possible after the drain: the next save is not a conflict.
    await tabOf(pc.page, "Conveyor retrofit").click();
    await pc.typeAt("Book the install window", " Dec 28.");
    await expect.poll(() => hostText(host, A), { timeout: 10000 }).toContain("Book the install window. Dec 28.");
    expect(await pc.sync()).toMatchObject({ state: "online", conflicts: [] });
    expect(host.writes().filter((w) => w.status === 409)).toEqual([]);
  });
});

test("[T8-3] Shared notes are read from the per-PC cache while offline, also after a restart; edits made then stay queued across restarts and land when the host is back", async () => {
  await withPCs(["pc-1"], async (host, [pc]) => {
    await pollSync(pc, "online");
    await expect.poll(() => [A, B, C].every((p) => pc.cached(p) === sharedFiles()[p]), { timeout: 20000, message: "all three notes cached" }).toBe(true);
    host.setOffline(true);
    await pc.restart();
    await expect(pc.page.getByTestId(`library-${SHARED.id}-status`)).toContainText(/offline/i, { timeout: 20000 });
    for (const p of [A, B, C]) await expect(row(pc.page, p)).toBeVisible();
    await pc.open(A);
    await expect(editor(pc.page)).toContainText("Order UHMW wear strip, 30 ft.");
    await expect(editor(pc.page)).toContainText("Target speed 38 ft/min at the infeed.");
    expect((await pc.sync()).state).toBe("offline");

    await pc.typeAt("Order UHMW", " Due Dec 18.");
    await waitDirtyFalse(pc, A);
    await expect(pill(pc.page)).toHaveText("Offline, 1 queued", { timeout: 20000 });
    await pc.restart();
    await pc.open(A);
    await expect(editor(pc.page)).toContainText("Order UHMW wear strip, 30 ft. Due Dec 18.");
    await expect(pill(pc.page)).toHaveText("Offline, 1 queued", { timeout: 20000 });
    const body = pc.queue()[0].body;
    host.setOffline(false);
    await expect.poll(() => hostText(host, A), { timeout: 25000 }).toBe(body);
    await expect(pill(pc.page)).toHaveText("Synced", { timeout: 20000 });
    expect(pc.queue()).toEqual([]);
  });
});

test.describe("[T8-4] Merge", () => {
  test("non-overlapping edits: the merge view is pre-filled with both, asks nothing, and Save writes the merged text with their revision", async () => {
    await withPCs(["pc-1"], async (host, [pc]) => {
      const { mine, theirsRev, theirs, baseRev } = await openConflict(host, pc, { mine: [["Order UHMW", " Due Dec 18."]], theirs: theirsReset() });
      // The tab shows the conflict until it is resolved, and the state says so.
      await expect(pill(pc.page)).toHaveText(/^Conflict/);
      await expect(tabOf(pc.page, "Conveyor retrofit").getByTestId("tab-conflict")).toBeVisible();
      const st = await pc.state();
      expect(st.sync.state).toBe("conflict");
      expect(st.sync.conflicts).toEqual([expect.objectContaining({ path: A, theirsRev, theirsPC: "pc-2", mineRev: baseRev })]);
      expect(st.tabs.find((t) => t.path === A)).toMatchObject({ conflict: true });
      expect(hostText(host, A)).toBe(theirs);

      // The window: both versions side by side, the way design screen 7 shows them.
      const w = win(pc.page);
      await expect(w).toHaveAttribute("role", "dialog");
      await expect(w.getByTestId("conflict-path")).toContainText(`${SHARED.name}/${A}`);
      await expect(w.getByTestId("conflict-revs")).toContainText(baseRev);
      await expect(w.getByTestId("conflict-revs")).toContainText(theirsRev);
      await expect(w.getByTestId("conflict-mine")).toContainText("pc-1");
      await expect(w.getByTestId("conflict-theirs")).toContainText("pc-2");
      await expect(w.getByTestId("conflict-mine-text")).toContainText("Order UHMW wear strip, 30 ft. Due Dec 18.");
      await expect(w.getByTestId("conflict-mine-text")).toContainText(RESET);
      await expect(w.getByTestId("conflict-theirs-text")).toContainText("Reset the side guide to 11-1/2 in.");
      await expect(w.getByTestId("conflict-theirs-text")).toContainText(ORDER);
      await expect(w.getByTestId("conflict-summary")).toContainText(/2 changes don.t overlap/i);
      await expect(w.getByRole("button", { name: "Save as a copy" })).toBeVisible();
      await expect(w.getByRole("button", { name: "Merge…" })).toBeVisible();
      await expect(w.getByRole("button", { name: "Overwrite" })).toBeVisible();

      await w.getByTestId("conflict-merge").click();
      await expect(w.getByTestId("conflict-merge-view")).toBeVisible();
      await expect(w.getByTestId("merge-overlap")).toHaveCount(0);
      await expect(w.getByTestId("conflict-merged-text")).toContainText("Order UHMW wear strip, 30 ft. Due Dec 18.");
      await expect(w.getByTestId("conflict-merged-text")).toContainText("Reset the side guide to 11-1/2 in.");
      await w.getByTestId("conflict-back").click();
      await expect(w.getByTestId("conflict-mine-text")).toBeVisible();
      await w.getByTestId("conflict-merge").click();
      await w.getByTestId("conflict-save-merged").click();
      await expect(w).toHaveCount(0);

      const merged = CONVEYOR_BODY.replace(ORDER, `${ORDER} Due Dec 18.`).replace(RESET, "Reset the side guide to 11-1/2 in.");
      await expect.poll(() => bodyOf(hostText(host, A)), { timeout: 15000 }).toBe(merged);
      expect(frontMatterOf(hostText(host, A))).toMatchObject({ id: frontMatterOf(CONVEYOR).id, created: frontMatterOf(CONVEYOR).created, updated: UPDATED_PC2 });
      expect(mine).not.toBe(hostText(host, A));
      const puts = host.writes().filter((x) => x.method === "PUT" && x.status === 200);
      expect(puts).toEqual([expect.objectContaining({ path: hostPath(A), ifMatch: theirsRev, pc: "pc-1" })]);
      await expect(pill(pc.page)).toHaveText("Synced", { timeout: 20000 });
      expect(await pc.sync()).toEqual({ state: "online", queued: 0, conflicts: [] });
      await expect(pc.page.getByTestId("tab-conflict")).toHaveCount(0);
      expect(pc.queue()).toEqual([]);
      expect(host.list(`${SHARED_ROOT}/`)).toEqual(Object.keys(sharedFiles()).map(hostPath).sort());
      await expect(editor(pc.page)).toContainText("Reset the side guide to 11-1/2 in.");
      await expect(editor(pc.page)).toContainText("Order UHMW wear strip, 30 ft. Due Dec 18.");
      expect((await pc.state()).tabs.find((t) => t.path === A)).toMatchObject({ dirty: false });
    });
  });

  for (const pick of ["keep-mine", "keep-theirs", "keep-both"] as const) {
    test(`an overlap is asked and the user's pick is used: ${pick}`, async () => {
      await withPCs(["pc-1"], async (host, [pc]) => {
        // Both PCs also changed other lines (no overlap): those are in the result whichever way the overlap goes.
        const theirs = withLine(theirsTarget(), "Reset the side guide", "Reset the side guide to 11-1/2 in.");
        const { theirsRev } = await openConflict(host, pc, { mine: [["Order UHMW", " Due Dec 18."], ["Target speed", " (42 per pc-1)"]], theirs });
        const w = win(pc.page);
        await expect(w.getByTestId("conflict-summary")).toContainText(/2 changes don.t overlap/i);
        await expect(w.getByTestId("conflict-summary")).toContainText(/\b1 does\b/i);
        await w.getByTestId("conflict-merge").click();
        const o = w.getByTestId("merge-overlap");
        await expect(o).toHaveCount(1);
        for (const id of ["keep-mine", "keep-theirs", "keep-both"]) await expect(o.getByTestId(id)).toBeVisible();
        await expect(o.getByTestId("keep-theirs")).toHaveAttribute("aria-pressed", "true");
        await expect(o.getByTestId("keep-mine")).toHaveAttribute("aria-pressed", "false");
        await expect(o.getByTestId("keep-mine")).toContainText("pc-1");
        await expect(o.getByTestId("keep-theirs")).toContainText("pc-2");
        await expect(w.getByTestId("conflict-merged-text")).toContainText("Order UHMW wear strip, 30 ft. Due Dec 18.");
        await expect(w.getByTestId("conflict-merged-text")).toContainText("Reset the side guide to 11-1/2 in.");

        const mineLine = `${TARGET} (42 per pc-1)`;
        const theirLine = "Target speed 36 ft/min at the infeed.";
        const preview = o.getByTestId("merge-overlap-preview");
        await o.getByTestId("keep-mine").click();
        await expect(preview).toContainText(mineLine);
        await expect(preview).not.toContainText(theirLine);
        await o.getByTestId("keep-both").click();
        await expect(preview).toContainText(mineLine);
        await expect(preview).toContainText(theirLine);
        await o.getByTestId(pick).click();
        await expect(o.getByTestId(pick)).toHaveAttribute("aria-pressed", "true");
        await w.getByTestId("conflict-save-merged").click();
        await expect(w).toHaveCount(0);

        const expectedTarget = pick === "keep-mine" ? [mineLine] : pick === "keep-theirs" ? [theirLine] : [mineLine, theirLine];
        const expected = CONVEYOR_BODY.replace(ORDER, `${ORDER} Due Dec 18.`).replace(RESET, "Reset the side guide to 11-1/2 in.").replace(TARGET, expectedTarget.join("\n"));
        await expect.poll(() => bodyOf(hostText(host, A)), { timeout: 15000 }).toBe(expected);
        expect(host.writes().filter((x) => x.method === "PUT" && x.status === 200)).toEqual([expect.objectContaining({ path: hostPath(A), ifMatch: theirsRev })]);
        await expect(pill(pc.page)).toHaveText("Synced", { timeout: 20000 });
      });
    });
  }

  test("an overlap nobody picked for takes the pressed default, theirs", async () => {
    await withPCs(["pc-1"], async (host, [pc]) => {
      await openConflict(host, pc, { mine: [["Target speed", " (42 per pc-1)"]], theirs: theirsTarget() });
      const w = win(pc.page);
      await w.getByTestId("conflict-merge").click();
      await expect(w.getByTestId("merge-overlap")).toHaveCount(1);
      await w.getByTestId("conflict-save-merged").click();
      await expect(w).toHaveCount(0);
      await expect.poll(() => bodyOf(hostText(host, A)), { timeout: 15000 }).toBe(CONVEYOR_BODY.replace(TARGET, "Target speed 36 ft/min at the infeed."));
    });
  });
});

test("[T8-5] Save as a copy: their version stays, this PC's version is saved beside it as `Note (copy from pc-1 YYYY-MM-DD).md`; both byte-identical to what each PC wrote", async () => {
  await withPCs(["pc-1"], async (host, [pc]) => {
    const { mine, theirs, theirsRev } = await openConflict(host, pc, { mine: [["Order UHMW", " Due Dec 18."]], theirs: theirsReset() });
    const theirsBytes = Buffer.from(host.read(hostPath(A))!);
    await win(pc.page).getByTestId("conflict-copy").click();
    await expect(win(pc.page)).toHaveCount(0);

    const re = copyNameRe("Conveyor retrofit", "pc-1");
    const copy = await copyOfA(host);
    expect(re.test(copy)).toBe(true);
    expect(todayCandidates().some((d) => copy.includes(` ${d})`))).toBe(true);
    expect(Buffer.from(host.read(hostPath(copy))!).equals(Buffer.from(mine, "utf8")), "the copy is byte-identical to what pc-1 wrote").toBe(true);
    expect(Buffer.from(host.read(hostPath(A))!).equals(theirsBytes), "their version is byte-identical").toBe(true);
    expect(hostText(host, A)).toBe(theirs);
    expect(host.rev(hostPath(A))).toBe(theirsRev);
    expect(host.writes().filter((w) => w.path === hostPath(A) && w.status === 200)).toEqual([]);
    await expect(pc.page.getByTestId("conflict-notice")).toContainText(copy.replace(/\.md$/, ""));
    await expect(row(pc.page, copy)).toBeVisible({ timeout: 15000 });
    await expect(pill(pc.page)).toHaveText("Synced", { timeout: 20000 });
    expect(await pc.sync()).toEqual({ state: "online", queued: 0, conflicts: [] });
    expect(pc.queue()).toEqual([]);
    await expect(pc.page.getByTestId("tab-conflict")).toHaveCount(0);
    await expect(editor(pc.page)).toContainText("Reset the side guide to 11-1/2 in.");
    expect((await pc.state()).tabs.find((t) => t.path === A)).toMatchObject({ dirty: false });
  });
});

test("[T8-6] Overwrite: this PC's version is on the host; the replaced version is in .distill/trash/, byte-identical, and was put there before the overwrite", async () => {
  await withPCs(["pc-1"], async (host, [pc]) => {
    const { mine, theirs, theirsRev } = await openConflict(host, pc, { mine: [["Order UHMW", " Due Dec 18."]], theirs: theirsReset() });
    const theirsBytes = Buffer.from(host.read(hostPath(A))!);
    await win(pc.page).getByTestId("conflict-overwrite").click();
    await expect(win(pc.page)).toHaveCount(0);

    await expect.poll(() => hostText(host, A), { timeout: 15000 }).toBe(mine);
    expect(Buffer.from(host.read(hostPath(A))!).equals(Buffer.from(mine, "utf8"))).toBe(true);
    const trash = host.list(`${SHARED_ROOT}/.distill/trash/`);
    expect(trash).toHaveLength(1);
    expect(trash[0]).toMatch(new RegExp(`^${SHARED_ROOT}/\\.distill/trash/\\d{4}-\\d\\d-\\d\\d/Conveyor retrofit\\.md$`));
    expect(Buffer.from(host.read(trash[0])!).equals(theirsBytes), "the replaced version is byte-identical in trash").toBe(true);
    expect(theirs).toBe(theirsBytes.toString("utf8"));
    const puts = host.writes().filter((w) => w.method === "PUT" && w.status === 200);
    expect(puts.map((w) => w.path)).toEqual([trash[0], hostPath(A)]);
    expect(puts[1].ifMatch).toBe(theirsRev);
    await expect(pc.page.getByTestId("conflict-notice")).toContainText(/trash/i);
    await expect(pill(pc.page)).toHaveText("Synced", { timeout: 20000 });
    expect(await pc.sync()).toEqual({ state: "online", queued: 0, conflicts: [] });
    expect(pc.queue()).toEqual([]);
    await expect(editor(pc.page)).toContainText("Order UHMW wear strip, 30 ft. Due Dec 18.");
    expect(host.list(`${SHARED_ROOT}/`).filter((p) => !p.includes("/.distill/"))).toEqual(Object.keys(sharedFiles()).map(hostPath).sort());
  });
});

test("[T8-7] closing the conflict window writes nothing and leaves the conflict open: the tab keeps its Conflict badge, which reopens the window, until it is resolved", async () => {
  await withPCs(["pc-1"], async (host, [pc]) => {
    const { mine, theirs, theirsRev } = await openConflict(host, pc, { mine: [["Order UHMW", " Due Dec 18."]], theirs: theirsReset() });
    const before = { text: hostText(host, A), rev: host.rev(hostPath(A)), writes: host.writes().length, files: host.list(`${SHARED_ROOT}/`), queue: pc.queue() };
    const unchanged = async () =>
      hostText(host, A) === before.text && host.rev(hostPath(A)) === before.rev && host.writes().length === before.writes && host.list(`${SHARED_ROOT}/`).join("|") === before.files.join("|") && JSON.stringify(pc.queue()) === JSON.stringify(before.queue);
    expect(before.text).toBe(theirs);

    await win(pc.page).getByTestId("conflict-close").click();
    await expect(win(pc.page)).toHaveCount(0);
    await stays(unchanged);
    await expect(tabOf(pc.page, "Conveyor retrofit").getByTestId("tab-conflict")).toBeVisible();
    await expect(pill(pc.page)).toHaveText(/^Conflict/);
    expect((await pc.sync()).conflicts).toEqual([expect.objectContaining({ path: A, theirsRev })]);
    expect((await pc.state()).tabs.find((t) => t.path === A)).toMatchObject({ conflict: true });
    await expect(editor(pc.page)).toContainText("Order UHMW wear strip, 30 ft. Due Dec 18.");
    expect(pc.queue()[0].body).toBe(mine);

    // The badge brings the window back; Escape closes it the same way.
    await tabOf(pc.page, "Conveyor retrofit").getByTestId("tab-conflict").click();
    await expect(win(pc.page)).toBeVisible();
    await expect(win(pc.page).getByTestId("conflict-mine-text")).toContainText("Due Dec 18.");
    await pc.page.keyboard.press("Escape");
    await expect(win(pc.page)).toHaveCount(0);
    await stays(unchanged, 1000);
    expect((await pc.sync()).state).toBe("conflict");

    // And it can still be resolved afterwards.
    await tabOf(pc.page, "Conveyor retrofit").getByTestId("tab-conflict").click();
    await win(pc.page).getByTestId("conflict-copy").click();
    await expect(pill(pc.page)).toHaveText("Synced", { timeout: 20000 });
    expect(hostText(host, A)).toBe(theirs);
  });
});

test("[T8-8] another PC's change under a tab with unsaved edits is a conflict (the window and badge), not a silent reload and not an overwrite", async () => {
  await withPCs(["pc-1"], async (host, [pc]) => {
    await pc.open(A);
    await pollSync(pc, "online");
    await pc.typeAt("Order UHMW", " Due Dec 18."); // dirty, autosave not yet fired
    const theirs = theirsReset();
    host.externalWrite(hostPath(A), theirs, { pc: "pc-2" });
    await expect(win(pc.page)).toBeVisible({ timeout: 15000 });
    await expect(pc.page.getByTestId("changed-on-disk")).toHaveCount(0);
    await expect(tabOf(pc.page, "Conveyor retrofit").getByTestId("tab-conflict")).toBeVisible();
    await expect(win(pc.page).getByTestId("conflict-mine-text")).toContainText("Order UHMW wear strip, 30 ft. Due Dec 18.");
    await expect(win(pc.page).getByTestId("conflict-theirs-text")).toContainText("Reset the side guide to 11-1/2 in.");
    expect(hostText(host, A)).toBe(theirs);
    expect((await pc.sync()).conflicts).toEqual([expect.objectContaining({ path: A, theirsPC: "pc-2" })]);
    expect(host.writes().filter((w) => w.path === hostPath(A) && w.status === 200)).toEqual([]);
    await win(pc.page).getByTestId("conflict-copy").click();
    const copy = await copyOfA(host);
    expect(hostText(host, copy)).toContain("Order UHMW wear strip, 30 ft. Due Dec 18.");
    expect(hostText(host, A)).toBe(theirs);
  });
});

test.describe("[T8-9] killing the app in the middle of a drain loses nothing and duplicates nothing", () => {
  for (const [phase, after] of [["after-accept", 1], ["before-send", 2]] as const) {
    test(`killed at ${phase} of write ${after}`, async () => {
      await withPCs(["pc-1"], async (host, [pc]) => {
        await pollSync(pc, "online");
        await pc.open(A);
        await pc.open(B);
        await expect.poll(() => pc.cached(A) !== null && pc.cached(B) !== null, { timeout: 15000 }).toBe(true);
        const revA = host.rev(hostPath(A))!;
        const revB = host.rev(hostPath(B))!;
        host.setOffline(true);
        await tabOf(pc.page, "Conveyor retrofit").click();
        await pc.typeAt("Order UHMW", " Due Dec 18.");
        await waitDirtyFalse(pc, A);
        await tabOf(pc.page, "Pump skid notes").click();
        await pc.typeAt("Panel B", " Checked.");
        await waitDirtyFalse(pc, B);
        await expect(pill(pc.page)).toHaveText("Offline, 2 queued", { timeout: 20000 });
        const bodies = Object.fromEntries(pc.queue().map((q) => [q.path, q.body]));
        expect(Object.keys(bodies).sort()).toEqual([hostPath(A), hostPath(B)]);

        // The test hook: the main process kills itself (SIGKILL, no cleanup) at that step of the drain.
        await pc.app.evaluate((_electron, o) => (globalThis as unknown as { __distillMain: Armed }).__distillMain.sync.killDrain(o), { after, phase });
        const exited = new Promise<void>((r) => pc.app.process().once("exit", () => r()));
        host.clearWrites();
        host.setOffline(false);
        await Promise.race([exited, new Promise((_r, rej) => setTimeout(() => rej(new Error("the app was not killed mid-drain")), 30000))]);
        const accepted = () => host.writes().filter((w) => w.method === "PUT" && w.status === 200).map((w) => w.path);
        expect(accepted(), "the first write was accepted before the kill, the second never reached the host").toEqual([hostPath(A)]);
        expect(pc.queue().length, "an entry is still queued after the kill").toBeGreaterThanOrEqual(1);

        await pc.restart();
        await expect.poll(() => hostText(host, A) === bodies[hostPath(A)] && hostText(host, B) === bodies[hostPath(B)], { timeout: 30000, message: "both queued writes on the host after the restart" }).toBe(true);
        await expect(pill(pc.page)).toHaveText("Synced", { timeout: 30000 });
        expect(await pc.sync()).toEqual({ state: "online", queued: 0, conflicts: [] });
        expect(pc.queue()).toEqual([]);
        const ok = host.writes().filter((w) => w.method === "PUT" && w.status === 200);
        expect(ok.filter((w) => w.path === hostPath(A)), "pc-1's write of A is on the host once").toHaveLength(1);
        expect(ok.filter((w) => w.path === hostPath(B)), "pc-1's write of B is on the host once").toHaveLength(1);
        expect(ok.find((w) => w.path === hostPath(A))!.ifMatch).toBe(revA);
        expect(ok.find((w) => w.path === hostPath(B))!.ifMatch).toBe(revB);
        expect(host.list(`${SHARED_ROOT}/`), "no copy, no trash, nothing extra").toEqual(Object.keys(sharedFiles()).map(hostPath).sort());
        await expect(pc.page.getByTestId("tab-conflict")).toHaveCount(0);
        expect(existsSync(join(pc.userData, "queue")) ? readdirSync(join(pc.userData, "queue")).filter((f) => f.endsWith(".json")) : []).toEqual([]);
      });
    });
  }
});
