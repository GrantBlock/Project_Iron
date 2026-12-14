// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator } from "@playwright/test";
import { expect, test } from "../t7-fixture";

// T7 reference specs (Lydia, before the code), ticket bullet "search layout specs pass on `Search.dc.html` first, then on the app" (`pnpm ref`).
// The design draws one palette for Quick open and full-text search; the spec puts full-text search in the left sidebar and Quick open in a palette
// (ISSUES, T7 row). So the app is checked on two surfaces against the one design screen: the PALETTE (Ctrl+K) against the design's frame, input row,
// footer and rows; the SEARCH panel (Ctrl+Shift+F) against the design's filter chips, matched lines with marks, count and empty text. Only the
// test ids of reference/SPECS-T7.md. Colours are compared as bands (the app uses tokens, ISSUES 16), sizes as the design has them.
const box = async (l: Locator) => (await l.first().boundingBox())!;
const css = (l: Locator, prop: string) => l.first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const rgba = (s: string) => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(s) ?? ["", "0", "0", "0"];
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
};
const lum = (s: string) => {
  const { r, g, b } = rgba(s);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
const px = (s: string) => (s === "normal" ? 0 : parseFloat(s));
const text = async (l: Locator) => (((await l.first().innerText()) ?? "").replace(/\s+/g, " ")).trim();
const MONO = /mono|courier|consolas/i;

test.describe("the palette (Quick open)", () => {
  test("a 720 px box with a border, rounded corners and a shadow, under the tab strip, centred in the area right of the left sidebar", async ({ page, openPalette }) => {
    await openPalette();
    const p = page.getByTestId("quick-palette");
    const b = await box(p);
    expect(b.width, "720 px at a 1440 px screen").toBeGreaterThanOrEqual(718);
    expect(b.width).toBeLessThanOrEqual(722);
    expect(b.y, "its top is 76 to 100 px from the top of the window").toBeGreaterThanOrEqual(76);
    expect(b.y).toBeLessThanOrEqual(100);
    const left = await box(page.getByTestId("col-left"));
    const areaLeft = left.x + left.width;
    const center = b.x + b.width / 2;
    expect(Math.abs(center - (areaLeft + (1440 - areaLeft) / 2)), "centred right of the sidebar, within 14 px").toBeLessThanOrEqual(14);
    expect(px(await css(p, "border-top-width"))).toBeGreaterThanOrEqual(1);
    expect(px(await css(p, "border-top-left-radius")), "radius 8 to 14").toBeGreaterThanOrEqual(8);
    expect(px(await css(p, "border-top-left-radius"))).toBeLessThanOrEqual(14);
    expect(await css(p, "box-shadow")).not.toBe("none");
    expect(await css(p, "overflow")).not.toBe("visible");
    expect(lum(await css(p, "background-color")), "a light box in the light theme").toBeGreaterThanOrEqual(0.93);
  });

  test("the scrim covers the viewing area, not the left sidebar, and is a light veil (about 28 % black)", async ({ page, openPalette }) => {
    await openPalette();
    const s = page.getByTestId("quick-scrim");
    const sb = await box(s);
    const left = await box(page.getByTestId("col-left"));
    expect(sb.x, "it starts at the sidebar's edge").toBeGreaterThanOrEqual(left.x + left.width - 2);
    expect(sb.x + sb.width).toBeGreaterThanOrEqual(1440 - 2);
    expect(sb.height).toBeGreaterThanOrEqual(600);
    const c = rgba(await css(s, "background-color"));
    expect(c.a, "alpha .28").toBeGreaterThanOrEqual(0.2);
    expect(c.a).toBeLessThanOrEqual(0.36);
    expect(c.r + c.g + c.b).toBeLessThanOrEqual(90);
  });

  test("the input row: a 16 px box, then the count in small mono, then an Esc key; a line under it", async ({ page, openPalette }) => {
    await openPalette();
    const row = page.getByTestId("quick-inputrow").or(page.getByTestId("quick-input").locator(".."));
    const input = page.getByTestId("quick-input");
    const count = page.getByTestId("quick-count");
    const esc = page.getByTestId("quick-esc");
    expect(px(await css(input, "font-size"))).toBe(16);
    const [i, c, e, p] = [await box(input), await box(count), await box(esc), await box(page.getByTestId("quick-palette"))];
    expect(i.x + i.width).toBeLessThanOrEqual(c.x + 1);
    expect(c.x + c.width).toBeLessThanOrEqual(e.x + 1);
    expect(p.x + p.width - (e.x + e.width), "Esc sits 8 to 22 px from the right edge").toBeGreaterThanOrEqual(8);
    expect(p.x + p.width - (e.x + e.width)).toBeLessThanOrEqual(22);
    expect(await text(count)).toMatch(/^\d+ results?\b/);
    expect(await css(count, "font-family")).toMatch(MONO);
    expect(px(await css(count, "font-size"))).toBeGreaterThanOrEqual(10.5);
    expect(px(await css(count, "font-size"))).toBeLessThanOrEqual(12);
    expect(await text(esc)).toBe("Esc");
    expect(await css(esc, "font-family")).toMatch(MONO);
    expect(px(await css(esc, "font-size"))).toBeLessThanOrEqual(12);
    expect(px(await css(esc, "border-top-width"))).toBeGreaterThanOrEqual(1);
    expect(px(await css(esc, "border-top-left-radius"))).toBeGreaterThanOrEqual(3);
    const r = await box(row);
    expect(r.height, "44 to 58 px").toBeGreaterThanOrEqual(44);
    expect(r.height).toBeLessThanOrEqual(58);
    expect(px(await css(row, "border-bottom-width"))).toBeGreaterThanOrEqual(1);
    expect(i.y).toBeGreaterThanOrEqual(r.y);
    expect(i.y + i.height).toBeLessThanOrEqual(r.y + r.height + 1);
  });

  test("each row: the title (14 px, bold) with a SHARED or LOCAL badge on its line, and the place in small mono under it; the first row is the chosen one", async ({ page, openPalette }) => {
    await openPalette();
    const rows = page.getByTestId("quick-row");
    expect(await rows.count()).toBeGreaterThanOrEqual(2);
    const row = rows.first();
    const title = row.getByTestId("result-title");
    const badge = row.getByTestId("result-badge");
    const path = row.getByTestId("result-path");
    expect(px(await css(title, "font-size"))).toBe(14);
    expect(parseInt(await css(title, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
    expect(await text(badge)).toMatch(/^(SHARED|LOCAL)$/);
    expect(await css(badge, "font-family")).toMatch(MONO);
    expect(px(await css(badge, "font-size"))).toBeGreaterThanOrEqual(8);
    expect(px(await css(badge, "font-size"))).toBeLessThanOrEqual(10.5);
    expect(parseInt(await css(badge, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
    expect(px(await css(badge, "border-top-left-radius"))).toBeGreaterThanOrEqual(2);
    const [t, b, p] = [await box(title), await box(badge), await box(path)];
    expect(Math.abs(t.y + t.height / 2 - (b.y + b.height / 2)), "badge on the title's line").toBeLessThanOrEqual(8);
    expect(b.x).toBeGreaterThanOrEqual(t.x);
    expect(p.y, "path under the title").toBeGreaterThan(t.y + t.height - 2);
    expect(await css(path, "font-family")).toMatch(MONO);
    expect(px(await css(path, "font-size"))).toBeGreaterThanOrEqual(10.5);
    expect(px(await css(path, "font-size"))).toBeLessThanOrEqual(12);
    expect(await text(path)).toMatch(/\.md$|\//);
    const first = rgba(await css(rows.nth(0), "background-color"));
    const second = rgba(await css(rows.nth(1), "background-color"));
    expect(first, "the chosen row has a ground of its own").not.toEqual(second);
    expect(second.a === 0 || lum(await css(rows.nth(1), "background-color")) >= 0.9).toBe(true);
  });

  test("the badges: SHARED in the accent with light text, LOCAL in a pale grey with dark text", async ({ page, target, openPalette }) => {
    await openPalette();
    // The app's Quick open matches title, alias and path only: "guide" has no Shared hit there, "sp" has one of each (Drive spec, the alias Guide spacing).
    if (target === "app") {
      await page.getByTestId("quick-input").fill("sp");
      await expect.poll(() => page.getByTestId("quick-row").count()).toBeGreaterThanOrEqual(2);
    }
    const badges = page.getByTestId("quick-row").getByTestId("result-badge");
    const seen: Record<string, { bg: string; fg: string }> = {};
    for (let i = 0; i < Math.min(await badges.count(), 8); i++) seen[await text(badges.nth(i))] = { bg: await css(badges.nth(i), "background-color"), fg: await css(badges.nth(i), "color") };
    expect(Object.keys(seen)).toContain("SHARED");
    expect(Object.keys(seen)).toContain("LOCAL");
    const a = rgba(seen.SHARED!.bg);
    expect([a.r, a.g, a.b], "accent #5C7474").toEqual([92, 116, 116]);
    expect(lum(seen.SHARED!.fg)).toBeGreaterThanOrEqual(0.85);
    expect(lum(seen.LOCAL!.bg)).toBeGreaterThanOrEqual(0.75);
    expect(lum(seen.LOCAL!.fg)).toBeLessThanOrEqual(0.3);
  });

  test("the footer under the list: a pale strip with a line above, the key hints in small mono (move, Enter open, Ctrl+Enter open …)", async ({ page, openPalette }) => {
    await openPalette();
    const f = page.getByTestId("quick-footer");
    const [fb, pb, lb] = [await box(f), await box(page.getByTestId("quick-palette")), await box(page.getByTestId("quick-list"))];
    expect(fb.y).toBeGreaterThanOrEqual(lb.y + lb.height - 1);
    expect(fb.y + fb.height).toBeLessThanOrEqual(pb.y + pb.height + 1);
    expect(fb.x).toBeLessThanOrEqual(pb.x + 2);
    expect(fb.width).toBeGreaterThanOrEqual(pb.width - 4);
    expect(px(await css(f, "border-top-width"))).toBeGreaterThanOrEqual(1);
    expect(await css(f, "background-color")).not.toBe(await css(page.getByTestId("quick-palette"), "background-color"));
    expect(lum(await css(f, "background-color"))).toBeGreaterThanOrEqual(0.93);
    expect(await css(f, "font-family")).toMatch(MONO);
    expect(px(await css(f, "font-size"))).toBeGreaterThanOrEqual(10.5);
    expect(px(await css(f, "font-size"))).toBeLessThanOrEqual(12);
    const t = await text(f);
    expect(t).toMatch(/move/);
    expect(t).toMatch(/Enter open/);
    expect(t).toMatch(/Ctrl\+Enter open/);
  });
});

test.describe("the search results: filter chips, matched lines, marks, empty text", () => {
  test("the scope chips: All, Shared, Local in a row, pill shaped, 12 px; the chosen one is dark with light text, the others have a border and a light ground", async ({ page, openSearch }) => {
    await openSearch();
    const chips = page.getByTestId("scope-chip");
    expect(await chips.count()).toBe(3);
    const names = [];
    for (let i = 0; i < 3; i++) names.push((await text(chips.nth(i))).split(/[\s·]/)[0]);
    expect(names).toEqual(["All", "Shared", "Local"]);
    const bs = [await box(chips.nth(0)), await box(chips.nth(1)), await box(chips.nth(2))];
    expect(bs[0]!.x + bs[0]!.width).toBeLessThanOrEqual(bs[1]!.x + 1);
    expect(bs[1]!.x + bs[1]!.width).toBeLessThanOrEqual(bs[2]!.x + 1);
    expect(Math.abs(bs[0]!.y - bs[2]!.y)).toBeLessThanOrEqual(2);
    for (let i = 0; i < 3; i++) {
      expect(px(await css(chips.nth(i), "font-size"))).toBe(12);
      expect(px(await css(chips.nth(i), "border-top-left-radius")), "pill").toBeGreaterThanOrEqual(10);
    }
    expect(lum(await css(chips.nth(0), "background-color")), "All is the chosen one").toBeLessThanOrEqual(0.2);
    expect(lum(await css(chips.nth(0), "color"))).toBeGreaterThanOrEqual(0.8);
    for (const i of [1, 2]) {
      expect(lum(await css(chips.nth(i), "background-color"))).toBeGreaterThanOrEqual(0.9);
      expect(px(await css(chips.nth(i), "border-top-width"))).toBeGreaterThanOrEqual(1);
      expect(lum(await css(chips.nth(i), "color"))).toBeLessThanOrEqual(0.3);
    }
  });

  test("a click on Local makes it the dark one and leaves only Local notes", async ({ page, openSearch, rows }) => {
    await openSearch();
    const all = await rows().count();
    await page.getByTestId("scope-chip").nth(2).click();
    await expect.poll(async () => lum(await css(page.getByTestId("scope-chip").nth(2), "background-color"))).toBeLessThanOrEqual(0.2);
    expect(lum(await css(page.getByTestId("scope-chip").nth(0), "background-color"))).toBeGreaterThanOrEqual(0.9);
    await expect.poll(() => rows().count()).toBeLessThan(all);
    const n = await rows().count();
    expect(n).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < n; i++) expect(await text(rows().nth(i).getByTestId("result-badge"))).toBe("LOCAL");
  });

  test("a matched line: 13 px, a muted ground-text colour, 1.5 line height; the matched word in a mark with a yellow ground and dark text", async ({ openSearch, rows }) => {
    await openSearch();
    const row = rows().first();
    const snip = row.getByTestId("result-snippet").first();
    expect(px(await css(snip, "font-size"))).toBe(13);
    const lh = px(await css(snip, "line-height"));
    expect(lh).toBeGreaterThanOrEqual(19);
    expect(lh).toBeLessThanOrEqual(20.5);
    const c = lum(await css(snip, "color"));
    expect(c).toBeGreaterThanOrEqual(0.2);
    expect(c).toBeLessThanOrEqual(0.45);
    const mark = row.getByTestId("result-mark").first();
    expect((await text(mark)).toLowerCase()).toBe("guide");
    const bg = rgba(await css(mark, "background-color"));
    expect(bg.r, "yellow: red and green high, blue low").toBeGreaterThanOrEqual(235);
    expect(bg.g).toBeGreaterThanOrEqual(220);
    expect(bg.b).toBeGreaterThanOrEqual(110);
    expect(bg.b).toBeLessThanOrEqual(200);
    expect(lum(await css(mark, "color"))).toBeLessThanOrEqual(0.15);
    expect(px(await css(mark, "padding-left"))).toBe(1);
    expect(px(await css(mark, "padding-right"))).toBe(1);
    const [s, t, p] = [await box(snip), await box(row.getByTestId("result-title")), await box(row.getByTestId("result-path"))];
    expect(s.y, "the line is under the title").toBeGreaterThan(t.y + t.height - 2);
    expect(p.y, "the place is under the line").toBeGreaterThan(s.y + s.height - 2);
  });

  test("a count of results at the top, in small mono; and when nothing matches the design's words, centred, 13 px, muted", async ({ page, openSearch, typeQuery, count }) => {
    await openSearch();
    const c = count();
    expect(await text(c)).toMatch(/^\d+ results?\b/);
    expect(await css(c, "font-family")).toMatch(MONO);
    expect(px(await css(c, "font-size"))).toBeLessThanOrEqual(12);
    await typeQuery("zzzz");
    const empty = page.getByTestId("search-empty");
    await expect(empty).toBeVisible();
    expect(await text(empty)).toBe("No notes match. Try a #tag or fewer words.");
    expect(await css(empty, "text-align")).toBe("center");
    expect(px(await css(empty, "font-size"))).toBe(13);
    expect(lum(await css(empty, "color"))).toBeGreaterThanOrEqual(0.2);
    expect(lum(await css(empty, "color"))).toBeLessThanOrEqual(0.45);
    expect(px(await css(empty, "padding-top"))).toBeGreaterThanOrEqual(20);
    expect(await text(c)).toMatch(/^0 results\b/);
  });
});
