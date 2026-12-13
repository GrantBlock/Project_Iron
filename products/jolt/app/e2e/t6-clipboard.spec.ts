// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { agentClips, control, core, uniq } from "./fakes-control";
import {
  PNG_B64,
  act,
  appFilter,
  blockedStub,
  clearButton,
  clipboardWrites,
  clipRow,
  clipRows,
  clipsIn,
  clipsState,
  deviceFilter,
  leaks,
  maskedStub,
  mkClip,
  openPanel,
  panel,
  resetClips,
  rowIds,
  sectionHeader,
  seed,
  selectClip,
  synthSecret,
  syncSwitch,
  toast,
  typeButton,
  watchClipResponses,
  watchRequests,
  wholePage,
} from "./t6-helpers";

// T6 acceptance (Lydia, written before the app): the Clipboard panel in the browser build against the fake Agent and core
// (`pnpm e2e`, fixed ports of e2e/fakes-control.ts). Contract: test/T6-CONTRACT.md (test ids, roles, names, what Copy calls).
// SPEC criteria 3 (this PC), 4, 7, 8; J2, J5, J7. Synthetic data only; the secret-shaped value is built at run time.

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  await resetClips();
});
test.afterEach(() => {
  expect(errors, "uncaught errors in the page").toEqual([]);
});

const buttonNames = (page: import("@playwright/test").Page, id: string) =>
  clipRow(page, id).getByRole("button").evaluateAll((els) => els.map((e) => (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+/g, " ").trim()));

test("a capture by the Agent shows within 1 s, and the list is newest first by capture time", async ({ page }) => {
  const old = mkClip({ ageMin: 30, content: "older clip" });
  const mid = mkClip({ ageMin: 5, content: "middle clip" });
  await seed(old, mid);
  await openPanel(page);
  await expect.poll(() => rowIds(page)).toEqual([mid.id, old.id]);

  const fresh = mkClip({ content: "fresh capture" });
  await seed(fresh);
  await expect(clipRow(page, fresh.id)).toBeVisible({ timeout: 1000 });
  expect(await rowIds(page)).toEqual([fresh.id, mid.id, old.id]);
  await expect(clipRow(page, fresh.id).getByTestId("clip-text")).toHaveText("fresh capture");

  // an older clip that arrives later takes its place by time, not at the top
  const late = mkClip({ ageMin: 120, content: "arrived late" });
  await seed(late);
  await expect(clipRow(page, late.id)).toBeVisible({ timeout: 1000 });
  expect(await rowIds(page)).toEqual([fresh.id, mid.id, old.id, late.id]);
  expect(await clipsState(page)).toEqual({ count: 4, filter: "all" });
});

test("a clip deleted on the Agent's side leaves the panel within 1 s", async ({ page }) => {
  const a = mkClip({ ageMin: 1, content: "keep me" });
  const b = mkClip({ ageMin: 2, content: "remove me elsewhere" });
  await seed(a, b);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(2);
  expect(await agentClips.remove(b.id)).toBe(200);
  await expect(clipRow(page, b.id)).toHaveCount(0, { timeout: 1000 });
  await expect(clipRow(page, a.id)).toBeVisible();
  expect((await clipsState(page)).count).toBe(1);
});

test("Jolt shows what the Agent returns: 12 clips are 12 rows (limits are the Agent's, J5)", async ({ page }) => {
  const clips = Array.from({ length: 12 }, (_, i) => mkClip({ ageMin: i, content: `history entry ${i}` }));
  await seed(...clips);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(12);
  expect(await rowIds(page)).toEqual(clips.map((c) => c.id));
  await expect(sectionHeader(page, "recent")).toHaveText("Recent · 12");
});

test("sections, row anatomy: Pinned (empty until T7) above Recent; preview, type, PC, app and time on each row", async ({ page }) => {
  const long = "L".repeat(300);
  const text = mkClip({ id: uniq("txt"), ageMin: 3, sourceApp: "claude-code", deviceId: "dev-2", content: long });
  const md = mkClip({ id: uniq("md"), ageMin: 4, type: "markdown", content: "## Picker rules\n- Collide Recent" });
  const code = mkClip({ id: uniq("code"), ageMin: 5, content: "SELECT * FROM jobs WHERE id = 3;" });
  const img = mkClip({ id: uniq("img"), ageMin: 125, type: "image" });
  const snip = mkClip({ id: uniq("snip"), ageMin: 26 * 60, type: "snip" });
  await seed(text, md, code, img, snip);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(5);

  // header: sync switch, filters, then Pinned above Recent
  const pinned = sectionHeader(page, "pinned");
  const recent = sectionHeader(page, "recent");
  await expect(pinned).toHaveText("Pinned · 0");
  await expect(recent).toHaveText("Recent · 5");
  expect((await pinned.boundingBox())!.y).toBeLessThan((await recent.boundingBox())!.y);
  await expect(panel(page).getByText("No pinned items.")).toBeVisible();
  expect((await recent.boundingBox())!.y).toBeLessThan((await clipRows(page).first().boundingBox())!.y);
  for (const id of await rowIds(page)) await expect(clipRow(page, id)).toHaveAttribute("data-section", "recent");

  // the text row: the preview as the Agent gave it (200 characters), type, PC name, app label, time
  const row = clipRow(page, text.id as string);
  await expect(row.getByTestId("clip-text")).toHaveText(text.preview as string);
  expect((text.preview as string).length).toBe(200);
  await expect(row.getByTestId("clip-type")).toHaveText("Text");
  await expect(row.getByTestId("clip-meta")).toHaveText(/^pc-2 · Claude Code\s+3 min$/);
  await expect(row.getByTestId("clip-meta").locator('[data-field="device"]')).toHaveText("pc-2");
  await expect(row.getByTestId("clip-meta").locator('[data-field="app"]')).toHaveText("Claude Code");
  await expect(row.getByTestId("clip-meta").locator('[data-field="time"]')).toHaveText("3 min");
  await expect(row.getByTestId("clip-meta").locator("time")).toHaveAttribute("datetime", text.capturedAt as string);
  await expect(row).toHaveAttribute("data-type", "text");
  await expect(row).toHaveAttribute("data-status", "clean");

  // type labels: effective kind (detected code is Code); this PC's clips say pc-1; hours and Yesterday
  await expect(clipRow(page, md.id).getByTestId("clip-type")).toHaveText("Markdown");
  await expect(clipRow(page, code.id).getByTestId("clip-type")).toHaveText("Code");
  await expect(clipRow(page, code.id).getByTestId("clip-text")).toHaveText("SELECT * FROM jobs WHERE id = 3;");
  await expect(clipRow(page, md.id).getByTestId("clip-meta")).toHaveText(/^pc-1 · Other app\s+4 min$/);
  await expect(clipRow(page, img.id).getByTestId("clip-meta").locator('[data-field="time"]')).toHaveText("2 h");
  await expect(clipRow(page, snip.id).getByTestId("clip-meta").locator('[data-field="time"]')).toHaveText("Yesterday");
  await expect(clipRow(page, snip.id).getByTestId("clip-type")).toHaveText("Snip");

  // an image shows a thumbnail of its blob, no text
  const thumb = clipRow(page, img.id).getByTestId("clip-thumb");
  await expect(clipRow(page, img.id).getByTestId("clip-type")).toHaveText("Image");
  await expect(thumb).toBeVisible();
  await expect.poll(() => thumb.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(clipRow(page, img.id).getByTestId("clip-text")).toHaveCount(0);
});

test("the type filters All, Text, Images, Code narrow the list; the choice is in __jolt.state().clips", async ({ page }) => {
  const text = mkClip({ ageMin: 1, content: "plain words" });
  const md = mkClip({ ageMin: 2, type: "markdown", content: "## Title\n- item" });
  const fenced = mkClip({ ageMin: 3, type: "markdown", content: "Run:\n```\nls -la\n```" });
  const sql = mkClip({ ageMin: 4, content: "SELECT * FROM jobs WHERE id = 3;" });
  const img = mkClip({ ageMin: 5, type: "image" });
  const snip = mkClip({ ageMin: 6, type: "snip" });
  const maskedText = maskedStub({ ageMin: 7 });
  const blockedImg = blockedStub("os-private", { ageMin: 8, type: "image" });
  await seed(text, md, fenced, sql, img, snip, maskedText, blockedImg);
  await openPanel(page);
  const all = [text, md, fenced, sql, img, snip, maskedText, blockedImg].map((c) => c.id);
  await expect.poll(() => rowIds(page)).toEqual(all);
  expect(await clipsState(page)).toEqual({ count: 8, filter: "all" });

  const buttons = await panel(page).getByTestId("clip-filters").getByRole("button").allTextContents();
  expect(buttons.map((t) => t.trim())).toEqual(["All", "Text", "Images", "Code"]);
  await expect(typeButton(page, "All")).toHaveAttribute("aria-pressed", "true");

  const pick = async (name: "All" | "Text" | "Images" | "Code", want: string[], filter: string) => {
    await typeButton(page, name).click();
    await expect.poll(() => rowIds(page), { message: name }).toEqual(want);
    for (const other of ["All", "Text", "Images", "Code"] as const) await expect(typeButton(page, other)).toHaveAttribute("aria-pressed", String(other === name));
    expect(await clipsState(page)).toEqual({ count: want.length, filter });
    await expect(sectionHeader(page, "recent")).toHaveText(`Recent · ${want.length}`);
  };
  await pick("Text", [text.id, md.id, maskedText.id], "text");
  await pick("Images", [img.id, snip.id, blockedImg.id], "images");
  await pick("Code", [fenced.id, sql.id], "code");
  await pick("All", all, "all");
});

test("the device and app filters sit next to the type filters and narrow the list (A)", async ({ page }) => {
  const a = mkClip({ ageMin: 1, deviceId: "dev-1", sourceApp: "claude-app", content: "from pc-1 in Claude" });
  const b = mkClip({ ageMin: 2, deviceId: "dev-2", sourceApp: "claude-code", content: "from pc-2 in Claude Code" });
  const c = mkClip({ ageMin: 3, deviceId: "dev-2", sourceApp: "other-app", content: "from pc-2 in another app" });
  const d = mkClip({ ageMin: 4, deviceId: "dev-3", sourceApp: "shatter", type: "image" });
  const m = maskedStub({ ageMin: 5, deviceId: "dev-1", sourceApp: "other-app" });
  await seed(a, b, c, d, m);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(5);

  // options: "All …" first, then what the history holds (PC names, app labels)
  const devices = await deviceFilter(page).locator("option").allTextContents();
  expect(devices[0]).toBe("All PCs");
  expect(devices.slice(1).sort()).toEqual(["pc-1", "pc-2", "pc-3"]);
  const apps = await appFilter(page).locator("option").allTextContents();
  expect(apps[0]).toBe("All apps");
  expect(apps.slice(1).sort()).toEqual(["Claude", "Claude Code", "Other app", "Shatter"]);
  // next to the type filters: the same header block, above the first section
  const filtersBox = (await panel(page).getByTestId("clip-filters").boundingBox())!;
  for (const box of [await deviceFilter(page).boundingBox(), await appFilter(page).boundingBox()]) {
    expect(Math.abs(box!.y - filtersBox.y)).toBeLessThan(120);
    expect(box!.y + box!.height).toBeLessThan((await sectionHeader(page, "pinned").boundingBox())!.y + 1);
  }

  await deviceFilter(page).selectOption({ label: "pc-2" });
  await expect.poll(() => rowIds(page)).toEqual([b.id, c.id]);
  await appFilter(page).selectOption({ label: "Other app" });
  await expect.poll(() => rowIds(page)).toEqual([c.id]);
  await deviceFilter(page).selectOption({ label: "All PCs" });
  await expect.poll(() => rowIds(page)).toEqual([c.id, m.id]);
  await typeButton(page, "Images").click();
  await expect.poll(() => rowIds(page)).toEqual([]);
  await typeButton(page, "Text").click();
  await expect.poll(() => rowIds(page)).toEqual([c.id, m.id]);
  await appFilter(page).selectOption({ label: "All apps" });
  await typeButton(page, "All").click();
  await expect.poll(() => rowIds(page)).toEqual([a.id, b.id, c.id, d.id, m.id]);
  // the type choice is what __jolt.state().clips.filter reports; device and app are not part of it
  expect(await clipsState(page)).toEqual({ count: 5, filter: "all" });
});

test("a row shows Copy, Pin, Save to Shared and Delete when selected; a second click on the row hides them", async ({ page }) => {
  const a = mkClip({ content: "actions" });
  await seed(a);
  await openPanel(page);
  const row = clipRow(page, a.id);
  await expect(row).toHaveAttribute("aria-selected", "false");
  await selectClip(page, a.id);
  expect(await buttonNames(page, a.id)).toEqual(["Copy", "Pin", "Save to Shared", "Delete"]);
  for (const [id, name] of [["clip-action-copy", "Copy"], ["clip-action-pin", "Pin"], ["clip-action-save", "Save to Shared"], ["clip-action-delete", "Delete"]] as const) {
    await expect(row.getByTestId(id)).toHaveText(name);
  }
  await row.getByTestId("clip-meta").click();
  await expect(row).toHaveAttribute("aria-selected", "false");
  await expect(row.getByRole("button")).toHaveCount(0);
});

test("Copy writes the clip's whole content to the clipboard (text, markdown, code), not the preview", async ({ page }) => {
  const long = `${uniq("body")} ${"word ".repeat(80)}`;
  const text = mkClip({ ageMin: 1, content: long });
  const md = mkClip({ ageMin: 2, type: "markdown", content: "# Title\n\n- one\n- two\n" });
  const code = mkClip({ ageMin: 3, content: "function add(a, b) {\n  return a + b;\n}" });
  await seed(text, md, code);
  await openPanel(page);
  const requests = watchRequests(page);
  expect(long.length).toBeGreaterThan(200);

  await act(page, text.id, "Copy");
  await expect(toast(page, /Copied/)).toBeVisible();
  await expect.poll(() => clipboardWrites(page)).toEqual([{ kind: "text", text: long }]);
  await act(page, md.id, "Copy");
  await expect.poll(() => clipboardWrites(page)).toHaveLength(2);
  await act(page, code.id, "Copy");
  await expect.poll(() => clipboardWrites(page)).toEqual([
    { kind: "text", text: long },
    { kind: "text", text: "# Title\n\n- one\n- two\n" },
    { kind: "text", text: "function add(a, b) {\n  return a + b;\n}" },
  ]);
  // Copy changes nothing on the Agent or in Shared
  expect(requests.writes()).toEqual([]);
  expect((await agentClips.list()).length).toBe(3);
});

test("Copy of an image writes its PNG bytes, read from the Agent's blob", async ({ page }) => {
  const img = mkClip({ type: "image" });
  await seed(img);
  await openPanel(page);
  await act(page, img.id, "Copy");
  await expect.poll(() => clipboardWrites(page)).toEqual([{ kind: "image", mime: "image/png", base64: PNG_B64 }]);
});

test("Save to Shared creates a file in /Inbox named from the first line, with the clip's exact content", async ({ page }) => {
  const title = uniq("Pump notes");
  const textBody = `${title}\nsecond line\n`;
  const mdTitle = uniq("Picker rules");
  const mdBody = `# ${mdTitle}\n- Collide Recent: md and snips\n`;
  const stamp = `${String(10 + Math.floor(Math.random() * 49))}${String(10 + Math.floor(Math.random() * 49))}`; // minute and second, two digits each
  const capturedAt = `2026-12-13T14:${stamp.slice(0, 2)}:${stamp.slice(2)}.000Z`;
  const text = mkClip({ ageMin: 1, content: textBody });
  const md = mkClip({ ageMin: 2, type: "markdown", content: mdBody });
  const img = mkClip({ capturedAt, type: "image" });
  const blank = mkClip({ ageMin: 3, capturedAt: "2026-12-13T09:08:07.000Z", content: "   \n" });
  await seed(text, md, img, blank);
  await openPanel(page);

  await act(page, text.id, "Save to Shared");
  await expect(toast(page, /Saved to Shared/)).toBeVisible();
  await expect.poll(() => core.stat(`/Inbox/${title}.txt`)).not.toBeNull();
  expect((await core.stat("/Inbox"))?.kind).toBe("folder");
  expect(await core.text(`/Inbox/${title}.txt`)).toBe(textBody);
  expect((await core.stat(`/Inbox/${title}.txt`))?.kind).toBe("file");

  // the same clip again: the name is taken, so (2)
  await act(page, text.id, "Save to Shared");
  await expect.poll(() => core.stat(`/Inbox/${title} (2).txt`)).not.toBeNull();
  expect(await core.text(`/Inbox/${title} (2).txt`)).toBe(textBody);
  expect(await core.text(`/Inbox/${title}.txt`)).toBe(textBody);

  await act(page, md.id, "Save to Shared");
  await expect.poll(() => core.stat(`/Inbox/${mdTitle}.md`)).not.toBeNull();
  expect(await core.text(`/Inbox/${mdTitle}.md`)).toBe(mdBody);

  await act(page, img.id, "Save to Shared");
  const imgName = `clip-20261213-14${stamp}.png`;
  await expect.poll(() => core.stat(`/Inbox/${imgName}`)).not.toBeNull();
  expect(Buffer.from(await core.bytes(`/Inbox/${imgName}`)).toString("base64")).toBe(PNG_B64);

  // no usable first line: clip-<time>.txt
  await act(page, blank.id, "Save to Shared");
  await expect.poll(() => core.stat("/Inbox/clip-20261213-090807.txt")).not.toBeNull();
  expect(await core.text("/Inbox/clip-20261213-090807.txt")).toBe("   \n");

  // saving never changes the history
  expect((await agentClips.list()).length).toBe(4);
});

test("Delete removes one clip (the Agent's DELETE /v1/clips/:id) without asking", async ({ page }) => {
  const a = mkClip({ ageMin: 1, content: "stay" });
  const b = mkClip({ ageMin: 2, content: "go" });
  await seed(a, b);
  await openPanel(page);
  await act(page, b.id, "Delete");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(clipRow(page, b.id)).toHaveCount(0, { timeout: 1000 });
  await expect(clipRow(page, a.id)).toBeVisible();
  expect((await agentClips.list()).map((c) => c.id)).toEqual([a.id]);
  expect((await clipsState(page)).count).toBe(1);
});

test("Clear asks first: Cancel and Escape keep everything, Clear all empties the history on the Agent", async ({ page }) => {
  const clips = [mkClip({ ageMin: 1 }), mkClip({ ageMin: 2 }), maskedStub({ ageMin: 3 })];
  await seed(...clips);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(3);
  const requests = watchRequests(page);
  const dialog = page.getByRole("dialog", { name: "Clear clipboard history" });

  await clearButton(page).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await clearButton(page).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(clipRows(page)).toHaveCount(3);
  expect((await agentClips.list()).length).toBe(3);
  expect(requests.writes()).toEqual([]);

  await clearButton(page).click();
  await dialog.getByRole("button", { name: "Clear all", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(clipRows(page)).toHaveCount(0, { timeout: 2000 });
  expect(await agentClips.list()).toEqual([]);
  await expect(sectionHeader(page, "recent")).toHaveText("Recent · 0");
  await expect(panel(page).getByText("Nothing recent.")).toBeVisible();
  await expect(clearButton(page)).toBeDisabled();
  expect(await clipsState(page)).toEqual({ count: 0, filter: "all" });
});

const STUBS = [
  { reason: "secret-pattern", status: "masked", text: "Blocked: looks like a key" },
  { reason: "os-private", status: "blocked", text: "Blocked: private" },
  { reason: "app-denylist", status: "blocked", text: "Blocked: private app" },
  { reason: "size-limit", status: "blocked", text: "Blocked: too large" },
] as const;

test("masked and blocked clips show only a stub with reason, time, PC and app, and only a Delete action (J7)", async ({ page }) => {
  const stubs = STUBS.map((s, i) =>
    mkClip({ ageMin: i + 1, deviceId: i % 2 ? "dev-2" : "dev-1", sourceApp: i % 2 ? "claude-app" : "other-app", filter: { status: s.status, reason: s.reason, ...(s.status === "masked" ? { rule: "synthetic-rule" } : {}) } }),
  );
  await seed(...stubs);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(4);
  for (const [i, s] of STUBS.entries()) {
    const id = stubs[i]!.id;
    const row = clipRow(page, id);
    await expect(row).toHaveAttribute("data-status", s.status);
    await expect(row).toHaveAttribute("data-reason", s.reason);
    await expect(row.getByTestId("clip-stub")).toHaveText(s.text);
    await expect(row.getByTestId("clip-text")).toHaveCount(0);
    await expect(row.getByTestId("clip-thumb")).toHaveCount(0);
    await expect(row.getByTestId("clip-meta")).toHaveText(i % 2 ? new RegExp(`^pc-2 · Claude\\s+${i + 1} min$`) : new RegExp(`^pc-1 · Other app\\s+${i + 1} min$`));
    // the rule id is never shown
    await expect(row).not.toContainText("synthetic-rule");
    await selectClip(page, id);
    expect(await buttonNames(page, id)).toEqual(["Delete"]);
    await expect(row.getByRole("button", { name: "Save to Shared" })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Copy" })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Pin" })).toHaveCount(0);
  }
  // Delete works on a stub
  const requests = watchRequests(page);
  await act(page, stubs[0]!.id, "Delete");
  await expect(clipRow(page, stubs[0]!.id)).toHaveCount(0, { timeout: 1000 });
  expect((await agentClips.list()).map((c) => c.id).sort()).toEqual(stubs.slice(1).map((c) => c.id).sort());
  // nothing was written to Shared, nothing but this DELETE reached the Agent
  expect(requests.writes().map((r) => r.method)).toEqual(["DELETE"]);
  expect(requests.all.some((r) => r.url.includes("/v1/core/"))).toBe(false);
});

test("a masked clip's content never reaches the page: not in any Agent answer, no blob or detail request, not in the DOM (J7)", async ({ page }) => {
  const secret = synthSecret();
  const clean = mkClip({ ageMin: 1, content: "an ordinary note" });
  const img = mkClip({ ageMin: 2, type: "image" });
  const masked = maskedStub({ ageMin: 3 });
  const maskedImg = maskedStub({ ageMin: 4, type: "image" });
  const blocked = blockedStub("os-private", { ageMin: 5 });
  await seed(clean, img, masked, maskedImg, blocked);

  // The fake Agent drops a secret: it refuses content (and a blob) on a masked clip, so it cannot be seeded as content at all.
  const refused = await agentClips.capture({ ...masked, id: uniq("with-content"), content: secret });
  expect(refused.ok, "the fake Agent must refuse content on a masked clip (a fake bug if it keeps it)").toBe(false);
  const refusedBlob = await agentClips.capture({ ...maskedImg, id: uniq("with-blob"), blobRef: "blob-x" });
  expect(refusedBlob.ok, "the fake Agent must refuse a blob on a masked clip").toBe(false);
  expect((await agentClips.list()).filter((c) => c.content !== undefined && c.filter.status !== "clean")).toEqual([]);

  const requests = watchRequests(page);
  const responses = watchClipResponses(page);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(5);
  // a stub that arrives live (clip.captured) is treated the same
  const live = maskedStub({ ageMin: 0 });
  await seed(live);
  await expect(clipRow(page, live.id)).toBeVisible({ timeout: 1000 });
  for (const id of [masked.id, maskedImg.id, blocked.id, live.id]) await selectClip(page, id);

  // 1. every /v1/clips* answer the page received: no content, blobRef or preview text on a non-clean clip
  const bodies = await responses.bodies();
  const clips = clipsIn(bodies);
  expect(clips.length).toBeGreaterThanOrEqual(5);
  expect(leaks(clips)).toEqual([]);
  // 2. no request of any kind about a stub (not the blob, not the clip detail) except its DELETE
  const stubIds = [masked.id, maskedImg.id, blocked.id, live.id];
  const aboutStubs = requests.all.filter((r) => stubIds.some((id) => r.url.includes(id)));
  expect(aboutStubs, "requests about a masked or blocked clip").toEqual([]);
  expect(requests.all.filter((r) => /\/v1\/clips\/[^/?]+\/blob/.test(r.url)).map((r) => r.url)).toEqual([expect.stringContaining(`/v1/clips/${img.id}/blob`)]);
  // 3. the page's text and markup hold no secret and no content of a stub
  expect(await wholePage(page)).not.toContain(secret);
  expect(await wholePage(page)).not.toContain("blob-x");
});

test("a buggy Agent that sends content, a blob reference or a preview for a masked clip still shows only the stub (defence in depth)", async ({ page }) => {
  const secret = synthSecret();
  // The fake would let a preview through (the T2 schema only forbids content and blobRef): the page must not show it either.
  const previewLeak = maskedStub({ ageMin: 1, preview: `leaky preview ${secret}` });
  const injected = maskedStub({ ageMin: 2 });
  const clean = mkClip({ ageMin: 3, content: "an ordinary note" });
  await seed(previewLeak, injected, clean);

  // and, on top, an Agent that adds content and a blob reference to every non-clean clip of the list answer
  await page.route(/\/v1\/clips(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const body = (await res.json()) as { clips: { filter: { status: string } }[] };
    body.clips = body.clips.map((c) => (c.filter.status === "clean" ? c : { ...c, content: secret, blobRef: "blob-evil", preview: secret }));
    await route.fulfill({ response: res, json: body });
  });
  const requests = watchRequests(page);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(3);
  for (const id of [previewLeak.id, injected.id]) {
    const row = await selectClip(page, id);
    await expect(row.getByTestId("clip-stub")).toHaveText("Blocked: looks like a key");
    await expect(row.getByTestId("clip-text")).toHaveCount(0);
    await expect(row.getByTestId("clip-thumb")).toHaveCount(0);
    expect(await buttonNames(page, id)).toEqual(["Delete"]);
  }
  expect(await wholePage(page)).not.toContain(secret);
  expect(await wholePage(page)).not.toContain("blob-evil");
  expect(requests.all.filter((r) => /\/blob(\?|$)/.test(r.url))).toEqual([]);
  expect(requests.all.filter((r) => [previewLeak.id, injected.id].some((id) => r.url.includes(id)))).toEqual([]);
  // the clean clip is unaffected
  await expect(clipRow(page, clean.id).getByTestId("clip-text")).toHaveText("an ordinary note");
});

test("the stub that arrives live (clip.captured) is also shown without a leaked preview", async ({ page }) => {
  const secret = synthSecret();
  await openPanel(page);
  await seed(maskedStub({ id: uniq("live-leak"), preview: `leak ${secret}` }));
  await expect(clipRows(page)).toHaveCount(1, { timeout: 1000 });
  await expect(clipRows(page).first().getByTestId("clip-stub")).toHaveText("Blocked: looks like a key");
  expect(await wholePage(page)).not.toContain(secret);
});

test("Pin is disabled until T7 and does nothing", async ({ page }) => {
  const a = mkClip({ content: "pin me later" });
  await seed(a);
  await openPanel(page);
  const row = await selectClip(page, a.id);
  const pin = row.getByRole("button", { name: "Pin", exact: true });
  await expect(pin).toBeDisabled();
  const requests = watchRequests(page);
  await pin.click({ force: true });
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · 0");
  await expect(row).toHaveAttribute("data-section", "recent");
  expect(requests.all.filter((r) => r.method !== "GET")).toEqual([]);
});

test("the sync switch toggles on and off and sends nothing in T6", async ({ page }) => {
  const a = mkClip({ content: "stays on this PC" });
  await seed(a);
  await openPanel(page);
  const sw = syncSwitch(page);
  await expect(sw).toHaveAttribute("aria-pressed", "true");
  const requests = watchRequests(page);
  await sw.click();
  await expect(sw).toHaveAttribute("aria-pressed", "false");
  await expect(toast(page, /Clipboard sync off/)).toBeVisible();
  await expect(clipRow(page, a.id)).toBeVisible();
  await sw.click();
  await expect(sw).toHaveAttribute("aria-pressed", "true");
  await expect(toast(page, /Clipboard sync on/)).toBeVisible();
  expect(requests.writes()).toEqual([]);
});

test("the Clipboard column collapses to a 44 px strip, keeps receiving clips, and comes back with its filter", async ({ page }) => {
  const a = mkClip({ ageMin: 1, content: "before collapse" });
  await seed(a);
  await openPanel(page);
  await typeButton(page, "Text").click();
  await expect(clipRow(page, a.id)).toBeVisible();

  await page.getByTestId("collapse-clipboard").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __jolt: { state(): { columns: { clipboard: string } } } }).__jolt.state().columns.clipboard)).toBe("collapsed");
  expect((await page.getByTestId("col-clipboard").boundingBox())!.width).toBeCloseTo(44, 0);
  await expect(clipRow(page, a.id)).toBeHidden();

  const b = mkClip({ content: "arrived while collapsed" });
  await seed(b);
  await expect.poll(() => clipsState(page)).toEqual({ count: 2, filter: "text" });

  await page.getByTestId("collapse-clipboard").click();
  await expect(clipRow(page, a.id)).toBeVisible();
  await expect(clipRow(page, b.id)).toBeVisible();
  await expect(typeButton(page, "Text")).toHaveAttribute("aria-pressed", "true");
  expect(await rowIds(page)).toEqual([b.id, a.id]);
});

test("this PC's clips stay usable while Netting is unreachable; Save to Shared and Pin are greyed (J2)", async ({ page }) => {
  const a = mkClip({ ageMin: 2, content: "copy me offline" });
  const b = mkClip({ ageMin: 3, content: "delete me offline" });
  await seed(a, b);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(2);
  const requests = watchRequests(page);
  await control("core/stop");
  try {
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 10_000 });
    await expect(clipRow(page, a.id)).toBeVisible();

    const live = mkClip({ content: "captured while offline" });
    await seed(live);
    await expect(clipRow(page, live.id)).toBeVisible({ timeout: 1000 });

    await act(page, a.id, "Copy");
    await expect.poll(() => clipboardWrites(page)).toEqual([{ kind: "text", text: "copy me offline" }]);

    const row = await selectClip(page, a.id);
    const save = row.getByRole("button", { name: "Save to Shared", exact: true });
    await expect(save).toBeDisabled();
    await expect(row.getByRole("button", { name: "Pin", exact: true })).toBeDisabled();
    await save.click({ force: true });
    expect(requests.writes()).toEqual([]);

    await act(page, b.id, "Delete");
    await expect(clipRow(page, b.id)).toHaveCount(0, { timeout: 1000 });
    expect((await agentClips.list()).map((c) => c.id).sort()).toEqual([a.id, live.id].sort());
  } finally {
    await control("core/start");
  }
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
  const row = await selectClip(page, a.id);
  await expect(row.getByRole("button", { name: "Save to Shared", exact: true })).toBeEnabled({ timeout: 5000 });
});

test("__jolt.state().clips is exactly { count, filter }", async ({ page }) => {
  await openPanel(page);
  expect(await clipsState(page)).toEqual({ count: 0, filter: "all" });
  await seed(mkClip({ content: "one" }), mkClip({ ageMin: 1, type: "image" }));
  await expect.poll(() => clipsState(page)).toEqual({ count: 2, filter: "all" });
  await typeButton(page, "Images").click();
  await expect.poll(() => clipsState(page)).toEqual({ count: 1, filter: "images" });
  const keys = await page.evaluate(() => Object.keys((window as unknown as { __jolt: { state(): { clips: object } } }).__jolt.state().clips).sort());
  expect(keys).toEqual(["count", "filter"]);
});

test("a phone-width window loads with clips and does not scroll sideways", async ({ page }) => {
  await seed(mkClip({ content: "narrow" }), maskedStub({ ageMin: 1 }));
  await page.setViewportSize({ width: 390, height: 844 });
  await openPanel(page);
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(await clipsState(page)).toEqual({ count: 2, filter: "all" });
});
