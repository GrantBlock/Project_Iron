// SPDX-License-Identifier: AGPL-3.0-only
import { expect, filterButton, panel, rows, section, stateT6, test } from "../t6-helpers";
import type { Page } from "@playwright/test";

// R2-5 tightens the header regexes to v2-only wording and adds a check that a blocked stub shows Delete only.
// T6 reference spec (Lydia, written before the app): the Clipboard column on the prototype first, then on the app. README
// "Prototype layout": "Clipboard (far right): sync switch, All/Text/Images/Code filters, Pinned then Recent clips with source PC,
// app and time; per clip Copy, Pin, Save to Shared. Collapses to a thin strip like Open."
// Uses only roles, names and the test ids of test/T6-CONTRACT.md that both targets have (the shim adds them to the prototype:
// test/T6-proto-shim-additions.js.txt). The app's own checks (Delete, Clear, stubs, filters by device and app, live capture,
// content never leaving the Agent) are in e2e/t6-clipboard.spec.ts. Pin is enabled on the prototype and disabled in the app
// until T7, so no spec here clicks it.

const TIME = /(now|\d+ (min|h|d)|Yesterday)$/;

/** Clean Recent rows (v2's This PC also holds a blocked stub, which has Delete only). */
const cleanRecent = (page: Page) => rows(page).and(page.locator("[data-section='recent'][data-status='clean']"));

test("the column starts with the sync switch, then the filters All, Text, Images, Code, then Pinned above Recent", async ({ page, openClips }) => {
  await openClips();
  const sync = panel(page).getByRole("button", { name: "Sync clipboard across devices", exact: true });
  await expect(sync).toBeVisible();
  await expect(sync).toHaveAttribute("aria-pressed", "true");

  const names = await panel(page).getByTestId("clip-filters").getByRole("button").allTextContents();
  expect(names.map((t) => t.trim())).toEqual(["All", "Text", "Images", "Code"]);
  await expect(filterButton(page, "All")).toHaveAttribute("aria-pressed", "true");
  for (const other of ["Text", "Images", "Code"] as const) await expect(filterButton(page, other)).toHaveAttribute("aria-pressed", "false");

  const y = async (l: ReturnType<typeof section>) => (await l.boundingBox())!.y;
  const syncY = (await sync.boundingBox())!.y;
  const filtersY = (await panel(page).getByTestId("clip-filters").boundingBox())!.y;
  expect(syncY).toBeLessThan(filtersY);
  expect(filtersY).toBeLessThan(await y(section(page, "pinned")));
  expect(await y(section(page, "pinned"))).toBeLessThan(await y(section(page, "recent")));
  expect(await y(section(page, "recent"))).toBeLessThan((await rows(page).filter({ has: page.locator("xpath=self::*[@data-section='recent']") }).first().boundingBox())!.y);
});

test("each section's header counts its rows and the rows sit under their own header", async ({ page, openClips }) => {
  await openClips();
  const all = await rows(page).evaluateAll((els) => els.map((e) => ({ section: e.getAttribute("data-section"), y: e.getBoundingClientRect().top })));
  expect(all.length).toBeGreaterThan(0);
  const pinnedY = (await section(page, "pinned").boundingBox())!.y;
  const recentY = (await section(page, "recent").boundingBox())!.y;
  for (const r of all) {
    expect(["pinned", "recent"]).toContain(r.section);
    if (r.section === "pinned") {
      expect(r.y).toBeGreaterThan(pinnedY);
      expect(r.y).toBeLessThan(recentY);
    } else {
      expect(r.y).toBeGreaterThan(recentY);
    }
  }
  for (const which of ["pinned", "recent"] as const) {
    const count = all.filter((r) => r.section === which).length;
    await expect(section(page, which)).toHaveText(new RegExp(`^${which === "pinned" ? "Pinned(?: · on Netting)?" : "(?:Recent|This PC)"} · ${count}$`));
  }
  expect(all.filter((r) => r.section === "recent").length).toBeGreaterThan(0);
});

test("every clip row shows its source PC, app and time", async ({ page, openClips }) => {
  await openClips();
  const metas = await rows(page).getByTestId("clip-meta").allTextContents();
  expect(metas.length).toBeGreaterThan(0);
  for (const m of metas) {
    const text = m.replace(/\s+/g, " ").trim();
    // "<PC> · <app>" then the time (the prototype's text nodes touch, so no space is required before the time)
    expect(text, "PC · app").toMatch(/^\S+ · \S/);
    expect(text, "time at the end").toMatch(TIME);
  }
});

test("selecting a clip shows Copy, Pin and Save to Shared on it; a second click hides them; one clip at a time", async ({ page, openClips }) => {
  await openClips();
  const recent = cleanRecent(page);
  const first = recent.nth(0);
  const second = recent.nth(1);
  await expect(first).toHaveAttribute("aria-selected", "false");
  await expect(first.getByTestId("clip-action-copy")).toHaveCount(0);

  await first.getByTestId("clip-meta").click();
  await expect(first).toHaveAttribute("aria-selected", "true");
  const actions = first.locator('[data-testid^="clip-action-"]');
  const labels = (await actions.allTextContents()).map((t) => t.trim());
  expect(labels.slice(0, 3)).toEqual(["Copy", "Pin", "Save to Shared"]);

  await second.getByTestId("clip-meta").click();
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(first).toHaveAttribute("aria-selected", "false");
  await expect(first.getByTestId("clip-action-copy")).toHaveCount(0);
  expect((await second.locator('[data-testid^="clip-action-"]').allTextContents()).slice(0, 3).map((t) => t.trim())).toEqual(["Copy", "Pin", "Save to Shared"]);

  await second.getByTestId("clip-meta").click();
  await expect(second).toHaveAttribute("aria-selected", "false");
  await expect(second.locator('[data-testid^="clip-action-"]')).toHaveCount(0);
});

test("Copy and Save to Shared answer with a message", async ({ page, openClips }) => {
  await openClips();
  const row = cleanRecent(page).first();
  await row.getByTestId("clip-meta").click();
  await row.getByTestId("clip-action-copy").click();
  await expect(page.getByRole("status").filter({ hasText: /Copied/ })).not.toHaveCount(0);
  await row.getByTestId("clip-action-save").click();
  await expect(page.getByRole("status").filter({ hasText: /Saved/ })).not.toHaveCount(0);
});

test("the filters narrow the list by type and state().clips follows", async ({ page, openClips }, testInfo) => {
  await openClips();
  const total = (await stateT6(page)).clips.count;
  expect(total).toBeGreaterThan(2);
  expect(await rows(page).count()).toBe(total);
  expect((await stateT6(page)).clips.filter).toBe("all");

  const kinds = async () => rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
  for (const [name, kind, key] of [["Text", "text", "text"], ["Images", "image", "images"], ["Code", "code", "code"]] as const) {
    await filterButton(page, name).click();
    await expect(filterButton(page, name)).toHaveAttribute("aria-pressed", "true");
    await expect(filterButton(page, "All")).toHaveAttribute("aria-pressed", "false");
    const k = await kinds();
    // v2 prototype only: its images are other PCs' clips (peer rows), so a visible peer row of the kind also counts.
    // The app project keeps the original check: visible clip rows > 0.
    const visiblePeers =
      testInfo.project.name === "prototype"
        ? (await panel(page).getByTestId("peer-row").and(page.locator(`[data-kind='${kind}']`)).evaluateAll((els) => els.filter((e) => (e as HTMLElement).getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden").length))
        : 0;
    expect(k.length + visiblePeers, `${name} shows something`).toBeGreaterThan(0);
    expect(k.every((x) => x === kind), `${name} shows only ${kind}: ${k.join(",")}`).toBe(true);
    expect(await stateT6(page)).toEqual(expect.objectContaining({ clips: { count: k.length, filter: key } }));
  }
  await filterButton(page, "All").click();
  await expect(rows(page)).toHaveCount(total);
  expect((await stateT6(page)).clips).toEqual({ count: total, filter: "all" });
});

test("the sync switch turns off and on again", async ({ page, openClips }) => {
  await openClips();
  const sync = panel(page).getByRole("button", { name: "Sync clipboard across devices", exact: true });
  const before = (await stateT6(page)).clips.count;
  await sync.click();
  await expect(sync).toHaveAttribute("aria-pressed", "false");
  await sync.click();
  await expect(sync).toHaveAttribute("aria-pressed", "true");
  expect((await stateT6(page)).clips.count).toBe(before);
});

test("Clipboard collapses to a 44 px strip and comes back with the same filter and rows", async ({ page, openClips }) => {
  await openClips();
  await filterButton(page, "Text").click();
  const shown = await rows(page).count();
  const widthBefore = (await panel(page).boundingBox())!.width;

  await page.getByTestId("collapse-clipboard").click();
  await expect.poll(async () => (await stateT6(page)).columns.clipboard).toBe("collapsed");
  expect((await panel(page).boundingBox())!.width).toBeCloseTo(44, 0);
  for (const r of await rows(page).all()) await expect(r).toBeHidden();
  await expect(filterButton(page, "Text")).toBeHidden();

  await page.getByTestId("collapse-clipboard").click();
  await expect.poll(async () => (await stateT6(page)).columns.clipboard).toBe("expanded");
  expect((await panel(page).boundingBox())!.width).toBeCloseTo(widthBefore, 0);
  await expect(filterButton(page, "Text")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(shown);
  for (const r of await rows(page).all()) await expect(r).toBeVisible();
  expect((await stateT6(page)).clips.filter).toBe("text");
});
