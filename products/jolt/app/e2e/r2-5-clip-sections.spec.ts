// SPDX-License-Identifier: AGPL-3.0-only
import { test, expect, type Page } from "@playwright/test";
import { AGENT_URL, agentClips, control, setDeviceOnline } from "./fakes-control";
import { agentApi, fill, openSettings, saveOk, settingsView, MIB } from "./t9-helpers";
import { blockedStub, clipRow, clipRows, deviceFilter, maskedStub, mkClip, openPanel, panel, resetClips, rowIds, sectionHeader, seed, selectClip, typeButton, watchRequests } from "./t6-helpers";
import { corePins, peerRows, peersHeader, pinnedRows } from "./t7-helpers";

// R2-5 acceptance (Lydia, written before the app): the Clipboard sections of prototype v2 in the browser build against the fake
// Agent and core (`pnpm e2e`). Contract: test/R2-5-CONTRACT.md. Synthetic data only; the repo is public.

const agent = agentApi(AGENT_URL);
const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  await resetClips();
  await corePins.clear();
  await agent.resetClipLimits();
});
test.afterEach(async () => {
  await corePins.cleanup();
  await setDeviceOnline("dev-2", true).catch(() => undefined);
  await control("core/start").catch(() => undefined);
  await agent.resetClipLimits();
  expect(errors, "uncaught errors in the page").toEqual([]);
});

const footnote = (page: Page) => panel(page).getByTestId("clip-footnote");
const clearBtn = (page: Page) => panel(page).getByRole("button", { name: "Clear", exact: true });
const pcSelect = (page: Page) => panel(page).getByRole("combobox", { name: "Filter by PC", exact: true });
const FOOT = (n: number, mb: number) => `Each PC keeps its last ${n} clips (5–15, up to ${mb} MB). Pinned clips never expire. Blocked clips keep only a stub.`;

test("the sections read Pinned · on Netting · N, This PC · N, Other PCs · N, in that order; This PC keeps data-section recent", async ({ page }) => {
  const own = [mkClip({ ageMin: 1, content: "this PC one" }), mkClip({ ageMin: 2, content: "this PC two" })];
  await seed(...own);
  const theirs = mkClip({ deviceId: "dev-2", sourceApp: "claude-code", content: "pinned on another PC", ageMin: 30 });
  await corePins.add(theirs, { pinnedBy: "dev-2" });
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(3);
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1");
  await expect(sectionHeader(page, "recent")).toHaveText("This PC · 2");
  await expect(peersHeader(page)).toHaveText(/^Other PCs · \d+$/);
  const peers = await peerRows(page).count();
  expect(peers).toBeGreaterThan(0);
  await expect(peersHeader(page)).toHaveText(`Other PCs · ${peers}`);
  const ys = [await sectionHeader(page, "pinned").boundingBox(), await sectionHeader(page, "recent").boundingBox(), await peersHeader(page).boundingBox()].map((b) => b!.y);
  expect(ys[0]!).toBeLessThan(ys[1]!);
  expect(ys[1]!).toBeLessThan(ys[2]!);
  // every This PC row sits between its header and Other PCs; the old name is gone
  for (const id of own.map((c) => c.id)) {
    const y = (await clipRow(page, id).boundingBox())!.y;
    expect(y).toBeGreaterThan(ys[1]!);
    expect(y).toBeLessThan(ys[2]!);
  }
  await expect(panel(page).getByText(/^Recent\b/)).toHaveCount(0);
  await expect(panel(page).getByText("Nothing recent.")).toHaveCount(0);
});

test("while Netting is unreachable Pinned and Other PCs say · offline, This PC never does; they go back when Netting returns (J2)", async ({ page }) => {
  await seed(mkClip({ ageMin: 1, content: "this PC clip" }));
  await corePins.add(mkClip({ deviceId: "dev-2", content: "pinned elsewhere", ageMin: 20 }), { pinnedBy: "dev-2" });
  await openPanel(page);
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1");
  await expect(peerRows(page).first()).toBeVisible({ timeout: 5000 });
  const peers = await peerRows(page).count();
  await control("core/stop");
  try {
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 10_000 });
    await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1 · offline");
    await expect(peersHeader(page)).toHaveText(`Other PCs · ${peers} · offline`);
    await expect(sectionHeader(page, "recent")).toHaveText("This PC · 1");
    // last-known rows stay
    await expect(pinnedRows(page)).toHaveCount(1);
    await expect(peerRows(page)).toHaveCount(peers);
  } finally {
    await control("core/start");
  }
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1", { timeout: 10_000 });
  await expect(peersHeader(page)).toHaveText(/^Other PCs · \d+$/, { timeout: 10_000 });
});

test("empty sections: No pinned clips. / Nothing copied on this PC. / Nothing from other PCs., each under its own header", async ({ page }) => {
  await openPanel(page);
  // unfiltered: nothing pinned, nothing copied here; the fake core's own peer clips are listed
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 0");
  await expect(sectionHeader(page, "recent")).toHaveText("This PC · 0");
  await expect(panel(page).getByText("No pinned clips.", { exact: true })).toBeVisible();
  await expect(panel(page).getByText("Nothing copied on this PC.", { exact: true })).toBeVisible();
  await expect(peerRows(page).first()).toBeVisible({ timeout: 5000 });
  await expect(panel(page).getByText("Nothing from other PCs.", { exact: true })).toHaveCount(0);

  // Code: other PCs' text clips are never Code, so all three are empty
  await typeButton(page, "Code").click();
  await expect(peersHeader(page)).toHaveText("Other PCs · 0");
  const t1 = panel(page).getByText("No pinned clips.", { exact: true });
  const t2 = panel(page).getByText("Nothing copied on this PC.", { exact: true });
  const t3 = panel(page).getByText("Nothing from other PCs.", { exact: true });
  for (const t of [t1, t2, t3]) await expect(t).toHaveCount(1);
  const y = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!.y;
  const [hp, hr, hq] = [await y(sectionHeader(page, "pinned")), await y(sectionHeader(page, "recent")), await y(peersHeader(page))];
  expect(await y(t1)).toBeGreaterThan(hp);
  expect(await y(t1)).toBeLessThan(hr);
  expect(await y(t2)).toBeGreaterThan(hr);
  expect(await y(t2)).toBeLessThan(hq);
  expect(await y(t3)).toBeGreaterThan(hq);
  for (const old of ["No pinned items.", "No clips on other PCs."]) await expect(panel(page).getByText(old)).toHaveCount(0);

  // a clip arriving makes This PC's text go away at once
  await typeButton(page, "All").click();
  await seed(mkClip({ content: "arrives live" }));
  await expect(clipRows(page)).toHaveCount(1, { timeout: 1000 });
  await expect(panel(page).getByText("Nothing copied on this PC.", { exact: true })).toHaveCount(0);
});

test("Clear sits in This PC's header (right of the title, below the filters), is the only Clear in the column, and is disabled with no clips", async ({ page }) => {
  await openPanel(page);
  await expect(clearBtn(page)).toHaveCount(1);
  await expect(clearBtn(page)).toBeDisabled();
  await seed(mkClip({ content: "one" }));
  await expect(clearBtn(page)).toBeEnabled({ timeout: 1000 });
  const c = (await clearBtn(page).boundingBox())!;
  const t = (await sectionHeader(page, "recent").boundingBox())!;
  const f = (await panel(page).getByTestId("clip-filters").boundingBox())!;
  expect(c.y).toBeGreaterThan(f.y + f.height - 1);
  expect(Math.abs(c.y + c.height / 2 - (t.y + t.height / 2)), "on This PC's header line").toBeLessThan(14);
  expect(c.x).toBeGreaterThan(t.x + t.width - 1);
  expect(c.y).toBeGreaterThan((await sectionHeader(page, "pinned").boundingBox())!.y);
  expect(c.y).toBeLessThan((await peersHeader(page).boundingBox())!.y);
  // not in the column header: the header row of the column (with the collapse button) holds no Clear
  const colHead = panel(page).getByTestId("collapse-clipboard").locator("xpath=..");
  await expect(colHead.getByRole("button", { name: "Clear", exact: true })).toHaveCount(0);
});

test("Clear clears this PC's history only: one DELETE /v1/clips, pins and other PCs' clips stay, a toast says so", async ({ page }) => {
  const a = mkClip({ ageMin: 1, content: "history one" });
  const b = mkClip({ ageMin: 2, content: "history two" });
  await seed(a, b);
  const pinSrc = mkClip({ deviceId: "dev-2", content: "pinned by pc-2", ageMin: 40 });
  const { pin } = await corePins.add(pinSrc, { pinnedBy: "dev-2" });
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(3);
  await expect(peerRows(page).first()).toBeVisible({ timeout: 5000 });
  const peersBefore = await peerRows(page).count();
  const requests = watchRequests(page);

  await clearBtn(page).click();
  const dialog = page.getByRole("dialog", { name: "Clear clipboard history" });
  await expect(dialog).toContainText(/this PC/i);
  await dialog.getByRole("button", { name: "Clear all", exact: true }).click();
  await expect(sectionHeader(page, "recent")).toHaveText("This PC · 0", { timeout: 2000 });
  await expect(page.getByRole("status").filter({ hasText: "Cleared this PC's clip history · pins kept" })).not.toHaveCount(0);
  expect(await agentClips.list()).toEqual([]);
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1");
  await expect(pinnedRows(page)).toHaveCount(1);
  await expect(peerRows(page)).toHaveCount(peersBefore);
  expect((await corePins.list()).map((p) => p.id)).toEqual([pin!.id]);
  expect(requests.writes().map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual(["DELETE /v1/clips"]);
  await expect(panel(page).getByText("Nothing copied on this PC.", { exact: true })).toBeVisible();
});

test("the filters are All, Text, Images, Code and a PC select named Filter by PC whose first option is All PCs; it narrows Pinned, This PC and Other PCs", async ({ page }) => {
  await seed(mkClip({ ageMin: 1, deviceId: "dev-1", content: "from pc-1" }), mkClip({ ageMin: 2, deviceId: "dev-2", content: "also in this history, from pc-2" }));
  await corePins.add(mkClip({ deviceId: "dev-2", content: "pin of pc-2", ageMin: 50 }), { pinnedBy: "dev-2" });
  await corePins.add(mkClip({ deviceId: "dev-3", content: "pin of pc-3", ageMin: 60 }), { pinnedBy: "dev-3" });
  await openPanel(page);
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 2");
  expect((await panel(page).getByTestId("clip-filters").getByRole("button").allTextContents()).map((t) => t.trim())).toEqual(["All", "Text", "Images", "Code"]);
  const sel = pcSelect(page);
  await expect(sel).toBeVisible();
  expect((await sel.locator("option").allTextContents())[0]!.trim()).toBe("All PCs");
  await expect(sel).toHaveValue("");
  await expect(deviceFilter(page)).toHaveCount(1);

  await sel.selectOption({ label: "pc-2" });
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1");
  await expect(sectionHeader(page, "recent")).toHaveText("This PC · 1");
  for (const m of await panel(page).locator("[data-testid='clip-meta'], [data-testid='peer-meta']").allTextContents()) expect(m).toMatch(/^pc-2 · /);
  await sel.selectOption({ label: "All PCs" });
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 2");
  await expect(sectionHeader(page, "recent")).toHaveText("This PC · 2");
});

test("the existing App filter stays beside the PC select (A: an app-only extra to v2)", async ({ page }) => {
  await seed(mkClip({ ageMin: 1, sourceApp: "claude-code", content: "in Claude Code" }), mkClip({ ageMin: 2, content: "elsewhere" }));
  await openPanel(page);
  const app = panel(page).getByRole("combobox", { name: "App", exact: true });
  await expect(app).toBeVisible();
  await app.selectOption({ label: "Claude Code" });
  await expect(sectionHeader(page, "recent")).toHaveText("This PC · 1");
});

test("a blocked stub shows the striped stub and Delete only; a masked stub too", async ({ page }) => {
  const blocked = blockedStub("os-private", { ageMin: 1 });
  const masked = maskedStub({ ageMin: 2 });
  await seed(blocked, masked);
  await openPanel(page);
  for (const clip of [blocked, masked]) {
    const row = await selectClip(page, clip.id);
    const stripe = row.getByTestId("clip-stub-stripe");
    await expect(stripe).toHaveCount(1);
    await expect(stripe).toHaveText("");
    expect(await stripe.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain("repeating-linear-gradient");
    expect((await stripe.boundingBox())!.height).toBeGreaterThanOrEqual(10);
    await expect(row.getByTestId("clip-stub")).toHaveText(/^Blocked: /);
    const names = await row.getByRole("button").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    expect(names).toEqual(["Delete"]);
  }
  // a clean row has no stripe
  await seed(mkClip({ content: "clean" }));
  await expect(clipRows(page)).toHaveCount(3);
  await expect(panel(page).getByTestId("clip-stub-stripe")).toHaveCount(2);
  expect(await rowIds(page)).toHaveLength(3);
});

test.describe("the footer note", () => {
  test("states the Agent's current limits: the defaults 10 clips and 250 MB, then 7 and 100 MB after a reload", async ({ page }) => {
    await openPanel(page);
    await expect(footnote(page)).toHaveText(FOOT(10, 250));
    await agent.putClipLimits({ historyMax: 7, maxBytes: 100 * MIB });
    await page.reload();
    await expect(footnote(page)).toHaveText(FOOT(7, 100), { timeout: 5000 });
    // below Other PCs, inside the column, one note
    await expect(panel(page).getByText(/^Each PC keeps its last/)).toHaveCount(1);
    expect((await footnote(page).boundingBox())!.y).toBeGreaterThan((await peersHeader(page).boundingBox())!.y);
  });

  test("follows a Save in Settings within 2 s", async ({ page }) => {
    await openPanel(page);
    await expect(footnote(page)).toHaveText(FOOT(10, 250));
    await openSettings(page);
    await fill(page, "settings-history-size", "12");
    await fill(page, "settings-size-limit", "120");
    await saveOk(page);
    await page.keyboard.press("Escape");
    await expect(settingsView(page)).toHaveCount(0);
    await expect(footnote(page)).toHaveText(FOOT(12, 120), { timeout: 2000 });
  });
});

test("the Pin, Copy and Save to Shared behaviour is unchanged in This PC (T6/T7 regression): a clean row still has Copy, Pin, Save to Shared, Delete", async ({ page }) => {
  const a = mkClip({ ageMin: 1, content: "regression row" });
  await seed(a);
  await openPanel(page);
  const row = await selectClip(page, a.id);
  expect((await row.getByRole("button").allTextContents()).map((t) => t.trim())).toEqual(["Copy", "Pin", "Save to Shared", "Delete"]);
});
