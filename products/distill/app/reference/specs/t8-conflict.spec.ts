// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator } from "@playwright/test";
import { expect, test } from "../t8-fixture";

// T8 reference specs (Lydia, before the code): the Jolt conflict window, the Conflict tab badge, the sync pill and the banner, laid out as design
// screen 7 (`Conflict.dc.html`) shows them, on the design first and then on the app. Only the test ids of reference/SPECS-T8.md. The window is
// 1000 px wide on the design's 1440 px screen; the app's viewing column is narrower (the left sidebar is 280 px, the right one 300 px), so the
// specs use ranges and relations (side by side, in a row, in this order) and the design's inner spacing, not absolute positions.
const box = async (l: Locator) => (await l.boundingBox())!;
const css = (l: Locator, prop: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const rgb = (s: string) => (/rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s) ?? ["", "0", "0", "0"]).slice(1, 4).map(Number);
const lum = (s: string) => {
  const [r, g, b] = rgb(s);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
const px = (s: string) => (s === "normal" ? 0 : parseFloat(s));
const near = (c: number[], want: number[], tol: number) => c.every((v, i) => Math.abs(v - want[i]) <= tol);
const ACCENT = [92, 116, 116]; // #5C7474, --distill-accent
const text = async (l: Locator) => (((await l.innerText()) ?? "").replace(/\s+/g, " ")).trim();

test("the window is a bordered, rounded, shadowed panel about 1000 px wide, inside the screen", async ({ openConflict, id }) => {
  await openConflict();
  const w = id("conflict-window");
  const b = await box(w);
  expect(b.width, "width 800 to 1100").toBeGreaterThanOrEqual(800);
  expect(b.width).toBeLessThanOrEqual(1100);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(1440 + 1);
  expect(b.y).toBeGreaterThanOrEqual(30);
  expect(b.y + b.height).toBeLessThanOrEqual(900 + 1);
  expect(px(await css(w, "border-top-width"))).toBeGreaterThanOrEqual(1);
  expect(px(await css(w, "border-top-left-radius")), "radius 8 to 16").toBeGreaterThanOrEqual(8);
  expect(await css(w, "box-shadow")).not.toBe("none");
  expect(await css(w, "overflow")).not.toBe("visible"); // the rounded corners clip the title bar
});

test("the title bar: 'Jolt · Conflict' bold, the note's path, and the two revisions in small mono on the right", async ({ id, openConflict }) => {
  await openConflict();
  const bar = await box(id("conflict-titlebar"));
  expect(bar.height, "36 to 44").toBeGreaterThanOrEqual(36);
  expect(bar.height).toBeLessThanOrEqual(44);
  const title = id("conflict-title");
  const path = id("conflict-path");
  const revs = id("conflict-revs");
  expect(await text(title)).toMatch(/^Jolt\b.*\bConflict$/);
  expect(parseInt(await css(title, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
  expect(px(await css(title, "font-size"))).toBeGreaterThanOrEqual(12);
  expect(px(await css(title, "font-size"))).toBeLessThanOrEqual(14);
  expect(await text(path)).toMatch(/\.md$/);
  expect(await text(path)).toContain("/");
  const [t, p, r] = [await box(title), await box(path), await box(revs)];
  expect(t.x + t.width).toBeLessThanOrEqual(p.x + 1);
  expect(p.x + p.width).toBeLessThanOrEqual(r.x + 1);
  expect(bar.x + bar.width - (r.x + r.width), "revisions sit at the right edge, 8 to 20 px in").toBeGreaterThanOrEqual(8);
  expect(bar.x + bar.width - (r.x + r.width)).toBeLessThanOrEqual(20);
  expect(await text(revs)).toMatch(/base rev\s*\S+\s*·\s*server rev\s*\S+/i);
  expect(await css(revs, "font-family")).toMatch(/mono|courier|consolas/i);
  expect(px(await css(revs, "font-size"))).toBeGreaterThanOrEqual(10);
  expect(px(await css(revs, "font-size"))).toBeLessThanOrEqual(12.5);
  expect(await css(id("conflict-titlebar"), "background-color"), "the title bar is a darker strip than the footer").not.toBe(await css(id("conflict-footer"), "background-color"));
  for (const el of [t, p, r]) expect(Math.abs(el.y + el.height / 2 - (bar.y + bar.height / 2)), "centred in the bar").toBeLessThanOrEqual(6);
});

test("the two versions are side by side, equal width, each under its own header, in mono with line height 1.5 or more", async ({ id, openConflict }) => {
  await openConflict();
  const [mineH, theirsH, mine, theirs, win] = [await box(id("conflict-mine")), await box(id("conflict-theirs")), await box(id("conflict-mine-text")), await box(id("conflict-theirs-text")), await box(id("conflict-window"))];
  expect(Math.abs(mine.y - theirs.y), "same top").toBeLessThanOrEqual(2);
  expect(mine.x + mine.width, "mine left of theirs").toBeLessThanOrEqual(theirs.x + 2);
  expect(Math.abs(mine.width - theirs.width) / Math.max(mine.width, theirs.width), "equal widths within 8 %").toBeLessThanOrEqual(0.08);
  expect((mine.width + theirs.width) / win.width, "the two fill the window").toBeGreaterThanOrEqual(0.9);
  expect(mineH.y + mineH.height, "header above its text").toBeLessThanOrEqual(mine.y + 1);
  expect(theirsH.y + theirsH.height).toBeLessThanOrEqual(theirs.y + 1);
  expect(await text(id("conflict-mine"))).toMatch(/This PC\s*·\s*pc-\d/);
  expect(await text(id("conflict-theirs"))).toMatch(/Netting\s*·\s*from pc-\d/);
  for (const name of ["conflict-mine-text", "conflict-theirs-text"]) {
    const t = id(name);
    expect(await css(t, "font-family"), name).toMatch(/mono|courier|consolas/i);
    const size = px(await css(t, "font-size"));
    expect(size, `${name} 12 to 13.5 px`).toBeGreaterThanOrEqual(12);
    expect(size).toBeLessThanOrEqual(13.5);
    expect(px(await css(t, "line-height")) / size, `${name} line height / size`).toBeGreaterThanOrEqual(1.5);
    expect(await css(t, "white-space")).toMatch(/pre-wrap|pre-line|pre/);
    expect(px(await css(t, "padding-left")), `${name} inset`).toBeGreaterThanOrEqual(8);
  }
});

test("changed lines are drawn as full-width blocks in their own colour, on both sides", async ({ id, openConflict }) => {
  await openConflict();
  for (const side of ["conflict-mine-text", "conflict-theirs-text"]) {
    const text = id(side);
    const changes = text.getByTestId("conflict-change");
    expect(await changes.count(), `${side} marks at least two changes`).toBeGreaterThanOrEqual(2);
    const tb = await box(text);
    for (let i = 0; i < (await changes.count()); i++) {
      const c = changes.nth(i);
      expect(await css(c, "background-color"), `${side} change ${i} has its own background`).not.toBe(await css(text, "background-color"));
      expect(await css(c, "display")).toMatch(/block|flex|list-item/);
      expect((await box(c)).width, "a changed line spans the text box").toBeGreaterThanOrEqual(tb.width * 0.7);
    }
  }
});

test("the footer: the summary on the left, then Save as a copy, Merge… and Overwrite in one row at the right, 6 to 16 px apart", async ({ id, openConflict }) => {
  await openConflict();
  const [footer, win, mine, summary] = [await box(id("conflict-footer")), await box(id("conflict-window")), await box(id("conflict-mine-text")), await box(id("conflict-summary"))];
  expect(footer.y, "below the two versions").toBeGreaterThanOrEqual(mine.y + mine.height - 1);
  expect(await text(id("conflict-summary"))).toMatch(/\d+ changes? don.t overlap\s*·\s*\d+ does/i);
  const [copy, merge, over] = [id("conflict-copy"), id("conflict-merge"), id("conflict-overwrite")];
  expect(await text(copy)).toBe("Save as a copy");
  expect(await text(merge)).toBe("Merge…");
  expect(await text(over)).toBe("Overwrite");
  const [c, m, o] = [await box(copy), await box(merge), await box(over)];
  expect(summary.x + summary.width).toBeLessThanOrEqual(c.x + 1);
  expect(Math.abs(c.y - m.y), "one row").toBeLessThanOrEqual(3);
  expect(Math.abs(m.y - o.y)).toBeLessThanOrEqual(3);
  expect(c.x + c.width).toBeLessThanOrEqual(m.x + 1);
  expect(m.x + m.width).toBeLessThanOrEqual(o.x + 1);
  for (const gap of [m.x - (c.x + c.width), o.x - (m.x + m.width)]) {
    expect(gap).toBeGreaterThanOrEqual(6);
    expect(gap).toBeLessThanOrEqual(16);
  }
  expect(win.x + win.width - (o.x + o.width), "Overwrite is 8 to 24 px from the window's right edge").toBeGreaterThanOrEqual(8);
  expect(win.x + win.width - (o.x + o.width)).toBeLessThanOrEqual(24);
  for (const b of [c, m, o]) {
    expect(b.height).toBeGreaterThanOrEqual(28);
    expect(b.height).toBeLessThanOrEqual(40);
    expect(b.y).toBeGreaterThanOrEqual(footer.y);
    expect(b.y + b.height).toBeLessThanOrEqual(footer.y + footer.height + 1);
  }
  for (const l of [copy, merge, over]) {
    expect(px(await css(l, "font-size"))).toBeGreaterThanOrEqual(11.5);
    expect(px(await css(l, "font-size"))).toBeLessThanOrEqual(13);
    expect(parseInt(await css(l, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
    expect(px(await css(l, "border-top-left-radius"))).toBeGreaterThanOrEqual(4);
  }
});

test("the buttons look like what they do: Merge… is the accent button, Save as a copy is plain, Overwrite is plain with a red border and text", async ({ id, openConflict }) => {
  await openConflict();
  const [copy, merge, over] = [id("conflict-copy"), id("conflict-merge"), id("conflict-overwrite")];
  expect(near(rgb(await css(merge, "background-color")), ACCENT, 14), "Merge… is on the accent colour").toBe(true);
  expect(lum(await css(merge, "color")), "light text on it").toBeGreaterThan(0.85);
  for (const plain of [copy, over]) expect(lum(await css(plain, "background-color")), "a plain button is light").toBeGreaterThan(0.9);
  const [r, g, b] = rgb(await css(over, "border-top-color"));
  expect(r, "Overwrite's border is red").toBeGreaterThan(g + 40);
  expect(r).toBeGreaterThan(b + 40);
  const [tr, tg] = rgb(await css(over, "color"));
  expect(tr, "Overwrite's text is dark red").toBeGreaterThan(tg + 30);
  const [cr, cg, cb] = rgb(await css(copy, "border-top-color"));
  expect(Math.max(cr, cg, cb) - Math.min(cr, cg, cb), "Save as a copy has a grey border, not a coloured one").toBeLessThanOrEqual(24);
});

test("the Conflict badge on the tab: small bold capitals in mono, light on dark red", async ({ id, openConflict }) => {
  await openConflict();
  const badge = id("tab-conflict");
  const t = ((await badge.innerText()) ?? "").trim();
  expect((await css(badge, "text-transform")) === "uppercase" || t === t.toUpperCase(), "capitals").toBe(true);
  expect(t.toUpperCase()).toBe("CONFLICT");
  expect(await css(badge, "font-family")).toMatch(/mono|courier|consolas/i);
  expect(px(await css(badge, "font-size"))).toBeGreaterThanOrEqual(8);
  expect(px(await css(badge, "font-size"))).toBeLessThanOrEqual(11);
  expect(parseInt(await css(badge, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
  const [r, g, b] = rgb(await css(badge, "background-color"));
  expect(r, "dark red background").toBeGreaterThan(120);
  expect(g).toBeLessThan(80);
  expect(b).toBeLessThan(60);
  expect(lum(await css(badge, "color")), "light text").toBeGreaterThan(0.9);
  expect(px(await css(badge, "border-top-left-radius"))).toBeGreaterThanOrEqual(2);
  const bb = await box(badge);
  expect(bb.height).toBeLessThanOrEqual(20);
  expect(bb.y).toBeLessThanOrEqual(44); // in the tab strip at the top of the viewing column
});

test("the sync pill says 'Conflict · 1' on a light red ground with dark red text", async ({ id, openConflict }) => {
  await openConflict();
  const pill = id("sync-pill");
  expect(await text(pill)).toBe("Conflict · 1");
  const [r, g, b] = rgb(await css(pill, "background-color"));
  expect(r, "light red ground").toBeGreaterThanOrEqual(220);
  expect(r).toBeGreaterThan(g + 8);
  expect(r).toBeGreaterThan(b + 8);
  const [tr, tg] = rgb(await css(pill, "color"));
  expect(tr, "dark red text").toBeGreaterThan(tg + 20);
  expect(lum(await css(pill, "color"))).toBeLessThan(0.4);
  expect(px(await css(pill, "border-top-left-radius")), "a pill").toBeGreaterThanOrEqual(8);
  expect((await box(pill)).y).toBeLessThanOrEqual(44);
});

test("the banner above the page: 'Conflict' and 'Nothing is lost until you choose', a light red strip 30 to 44 px high", async ({ id, openConflict }) => {
  await openConflict();
  const banner = id("conflict-banner");
  const t = await text(banner);
  expect(t).toMatch(/^Conflict\b/);
  expect(t).toMatch(/Nothing is lost until you choose/);
  const b = await box(banner);
  expect(b.height).toBeGreaterThanOrEqual(30);
  expect(b.height).toBeLessThanOrEqual(44);
  expect(b.width, "spans the viewing column").toBeGreaterThanOrEqual(600);
  const [r, g, bl] = rgb(await css(banner, "background-color"));
  expect(r).toBeGreaterThanOrEqual(220);
  expect(r).toBeGreaterThan(g + 8);
  expect(r).toBeGreaterThan(bl + 8);
  expect(lum(await css(banner, "color")), "dark red text").toBeLessThan(0.35);
  expect(px(await css(banner, "font-size"))).toBeGreaterThanOrEqual(12);
  expect(px(await css(banner, "font-size"))).toBeLessThanOrEqual(14);
  expect(await text(banner.locator("b").first()), "'Conflict' is bold").toMatch(/^Conflict$/);
  expect(parseInt(await css(banner.locator("b").first(), "font-weight"), 10)).toBeGreaterThanOrEqual(600);
});

test.describe("the Merge… step", () => {
  test("the intro, then the merged text, then the one overlap in a tinted box with Keep mine, Keep theirs and Keep both, then its preview", async ({ id, openConflict, toMerge }) => {
    await openConflict();
    await toMerge();
    const [intro, merged, overlap, preview] = [await box(id("conflict-merge-intro")), await box(id("conflict-merged-text")), await box(id("merge-overlap")), await box(id("merge-overlap-preview"))];
    expect(await text(id("conflict-merge-intro"))).toMatch(/^Changes that don.t overlap are already in/);
    expect(intro.y + intro.height).toBeLessThanOrEqual(merged.y + 1);
    expect(merged.y + merged.height).toBeLessThanOrEqual(overlap.y + 1);
    expect(preview.y).toBeGreaterThan(overlap.y);
    expect(preview.y + preview.height).toBeLessThanOrEqual(overlap.y + overlap.height + 1);
    const m = id("conflict-merged-text");
    expect(await css(m, "font-family")).toMatch(/mono|courier|consolas/i);
    expect(px(await css(m, "font-size"))).toBeGreaterThanOrEqual(12);
    expect(px(await css(m, "font-size"))).toBeLessThanOrEqual(13.5);
    expect(px(await css(m, "border-top-width"))).toBeGreaterThanOrEqual(1);
    expect(px(await css(m, "border-top-left-radius"))).toBeGreaterThanOrEqual(4);
    const o = id("merge-overlap");
    expect(px(await css(o, "border-top-width"))).toBeGreaterThanOrEqual(1);
    expect(px(await css(o, "border-top-left-radius"))).toBeGreaterThanOrEqual(4);
    const [or, , ob] = rgb(await css(o, "background-color"));
    expect(or, "the overlap box is tinted warm").toBeGreaterThan(ob + 5);
    expect(await css(o, "background-color")).not.toBe(await css(m, "background-color"));
    expect(await css(id("merge-overlap-preview"), "font-family")).toMatch(/mono|courier|consolas/i);
    expect(px(await css(id("merge-overlap-preview"), "font-size"))).toBeGreaterThanOrEqual(11);
    expect(px(await css(id("merge-overlap-preview"), "font-size"))).toBeLessThanOrEqual(13);
  });

  test("the three choices are one row of buttons in the order mine, theirs, both; theirs is the selected one (a different border)", async ({ id, openConflict, toMerge }) => {
    await openConflict();
    await toMerge();
    const [mine, theirs, both] = [id("keep-mine"), id("keep-theirs"), id("keep-both")];
    expect(await text(mine)).toMatch(/^Keep mine \(pc-\d\)$/);
    expect(await text(theirs)).toMatch(/^Keep theirs \(pc-\d\)$/);
    expect(await text(both)).toBe("Keep both");
    const [a, b, c] = [await box(mine), await box(theirs), await box(both)];
    expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(3);
    expect(Math.abs(b.y - c.y)).toBeLessThanOrEqual(3);
    expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1);
    expect(b.x + b.width).toBeLessThanOrEqual(c.x + 1);
    const border = async (l: Locator) => (await css(l, "border-top-color")) + "|" + (await css(l, "background-color"));
    expect(await border(theirs), "the selected choice differs from mine").not.toBe(await border(mine));
    expect(await border(mine), "the two unselected look alike").toBe(await border(both));
    expect(near(rgb(await css(theirs, "border-top-color")), ACCENT, 14), "the selected one is outlined in the accent").toBe(true);
    for (const l of [mine, theirs, both]) {
      expect(px(await css(l, "font-size"))).toBeGreaterThanOrEqual(11.5);
      expect(px(await css(l, "font-size"))).toBeLessThanOrEqual(13);
      expect((await box(l)).height).toBeGreaterThanOrEqual(26);
    }
  });

  test("Back is at the left and Save merged version (the accent button) at the right of one row, 8 to 24 px from the window's edge", async ({ id, openConflict, toMerge }) => {
    await openConflict();
    await toMerge();
    const [back, save, win, overlap] = [await box(id("conflict-back")), await box(id("conflict-save-merged")), await box(id("conflict-window")), await box(id("merge-overlap"))];
    expect(await text(id("conflict-back"))).toBe("Back");
    expect(await text(id("conflict-save-merged"))).toBe("Save merged version");
    expect(Math.abs(back.y - save.y)).toBeLessThanOrEqual(3);
    expect(back.x + back.width).toBeLessThan(save.x);
    expect(back.y, "below the overlap box").toBeGreaterThanOrEqual(overlap.y + overlap.height - 1);
    expect(back.x - win.x, "Back is 8 to 24 px in from the left edge").toBeGreaterThanOrEqual(8);
    expect(back.x - win.x).toBeLessThanOrEqual(24);
    expect(win.x + win.width - (save.x + save.width)).toBeGreaterThanOrEqual(8);
    expect(win.x + win.width - (save.x + save.width)).toBeLessThanOrEqual(24);
    expect(near(rgb(await css(id("conflict-save-merged"), "background-color")), ACCENT, 14)).toBe(true);
    expect(lum(await css(id("conflict-save-merged"), "color"))).toBeGreaterThan(0.85);
    expect(lum(await css(id("conflict-back"), "background-color"))).toBeGreaterThan(0.9);
  });
});
