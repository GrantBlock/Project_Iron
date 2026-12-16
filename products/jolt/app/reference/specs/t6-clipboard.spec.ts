// SPDX-License-Identifier: AGPL-3.0-only
import { expect, filterButton, panel, rows, section, stateT6, test } from "../t6-helpers";
import type { Page } from "@playwright/test";

// R2-5 (test/R2-5-CONTRACT.md) tightens the header regexes to v2-only wording ("Pinned · on Netting · N", "This PC · N", "Other PCs · N")
// and adds: Clear sits in This PC's header, the All PCs select, the empty texts, the footer note, and a blocked stub shows Delete only.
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
    await expect(section(page, which)).toHaveText(which === "pinned" ? `Pinned · on Netting · ${count}` : `This PC · ${count}`);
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

// ---- R2-5: clipboard sections as prototype v2 ----
const peersSection = (page: Page) => panel(page).locator('[data-testid="clip-section"][data-section="peers"]');
const stubRows = (page: Page) => rows(page).and(page.locator("[data-status='blocked'], [data-status='masked']"));

test("the three section headers read Pinned · on Netting · N, This PC · N, Other PCs · N, in that order; the app's Recent name is gone", async ({ page, openClips }) => {
  await openClips();
  await expect(section(page, "pinned")).toHaveText(/^Pinned · on Netting · \d+$/);
  await expect(section(page, "recent")).toHaveText(/^This PC · \d+$/);
  await expect(peersSection(page)).toHaveText(/^Other PCs · \d+$/);
  const ys = [] as number[];
  for (const l of [section(page, "pinned"), section(page, "recent"), peersSection(page)]) ys.push((await l.boundingBox())!.y);
  expect(ys[0]!).toBeLessThan(ys[1]!);
  expect(ys[1]!).toBeLessThan(ys[2]!);
  await expect(panel(page).getByText(/^Recent\b/)).toHaveCount(0);
  // the counts are the rows of each section
  const peerRows = await panel(page).getByTestId("peer-row").count();
  await expect(peersSection(page)).toHaveText(`Other PCs · ${peerRows}`);
});

test("Clear sits in This PC's header, to the right of its title and below the filters; it is the only Clear in the column", async ({ page, openClips }) => {
  await openClips();
  const clear = panel(page).getByRole("button", { name: "Clear", exact: true });
  await expect(clear).toHaveCount(1);
  const c = (await clear.boundingBox())!;
  const t = (await section(page, "recent").boundingBox())!;
  const filters = (await panel(page).getByTestId("clip-filters").boundingBox())!;
  expect(c.y).toBeGreaterThan(filters.y + filters.height - 1);
  expect(Math.abs(c.y + c.height / 2 - (t.y + t.height / 2)), "same header line as This PC").toBeLessThan(14);
  expect(c.x).toBeGreaterThan(t.x + t.width - 1);
  expect(c.y).toBeLessThan((await peersSection(page).boundingBox())!.y);
  expect(c.y).toBeGreaterThan((await section(page, "pinned").boundingBox())!.y);
});

test("the filters end with a PC select whose first option is All PCs; choosing a PC leaves only that PC's rows", async ({ page, openClips }) => {
  await openClips();
  const select = panel(page).locator("select").first();
  await expect(select).toBeVisible();
  const options = (await select.locator("option").allTextContents()).map((t) => t.trim());
  expect(options[0]).toBe("All PCs");
  expect(options.length).toBeGreaterThan(2);
  const total = (await stateT6(page)).clips.count;
  for (let i = 1; i < options.length; i++) {
    await select.selectOption({ index: i });
    const name = options[i]!;
    const metas = await panel(page).locator("[data-testid='clip-row'] .meta, [data-testid='peer-row'] .meta").evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()));
    for (const m of metas) expect(m.startsWith(`${name} ·`), `${m} is from ${name}`).toBe(true);
  }
  await select.selectOption({ index: 0 });
  expect((await stateT6(page)).clips.count).toBe(total);
});

test("an empty section shows its own text: No pinned clips. / Nothing copied on this PC. / Nothing from other PCs.; a section with rows shows none", async ({ page, openClips }) => {
  await openClips();
  const texts: [string, string][] = [
    ["No pinned clips.", "pinned"],
    ["Nothing copied on this PC.", "recent"],
    ["Nothing from other PCs.", "peers"],
  ];
  const headerCount = async (which: string): Promise<number> => {
    const l = which === "peers" ? peersSection(page) : section(page, which as "pinned" | "recent");
    return Number(((await l.textContent()) ?? "").match(/(\d+)\s*$/)?.[1]);
  };
  let sawEmpty = 0;
  const pcs = await panel(page).locator("select").first().locator("option").count();
  for (const filter of ["All", "Text", "Images", "Code"] as const) {
    for (let pc = 0; pc < pcs; pc++) {
      await filterButton(page, filter).click();
      await panel(page).locator("select").first().selectOption({ index: pc });
      for (const [text, which] of texts) {
        const n = await headerCount(which);
        await expect(panel(page).getByText(text, { exact: true }), `${text} with ${filter} / PC #${pc}`).toHaveCount(n === 0 ? 1 : 0);
        if (n === 0) sawEmpty++;
      }
    }
  }
  expect(sawEmpty, "some filter empties a section").toBeGreaterThan(0);
  await panel(page).locator("select").first().selectOption({ index: 0 });
  for (const old of ["No pinned items.", "Nothing recent.", "No clips on other PCs."]) await expect(panel(page).getByText(old)).toHaveCount(0);
});

test("the footer note states the limits and the two rules", async ({ page, openClips }) => {
  await openClips();
  const note = panel(page).getByText(/^Each PC keeps its last/);
  await expect(note).toHaveCount(1);
  await expect(note).toHaveText(/^Each PC keeps its last \d+ clips \(5–15, up to \d+ MB\)\. Pinned clips never expire\. Blocked clips keep only a stub\.$/);
  // below every section
  const y = (await note.boundingBox())!.y;
  expect(y).toBeGreaterThan((await peersSection(page).boundingBox())!.y);
});

test("a blocked stub shows Delete only when selected", async ({ page, openClips }) => {
  await openClips();
  const stubs = stubRows(page);
  expect(await stubs.count(), "This PC holds a blocked stub").toBeGreaterThan(0);
  const row = stubs.first();
  await row.getByTestId("clip-meta").click();
  await expect(row).toHaveAttribute("aria-selected", "true");
  const actions = (await row.locator("button, [data-ca]").allTextContents()).map((t) => t.trim()).filter(Boolean);
  expect(actions).toEqual(["Delete"]);
  await expect(row.getByTestId("clip-action-copy")).toHaveCount(0);
  await expect(row.getByTestId("clip-action-pin")).toHaveCount(0);
  await expect(row.getByTestId("clip-action-save")).toHaveCount(0);
});
