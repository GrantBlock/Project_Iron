// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator } from "@playwright/test";
import { expect, test } from "../t9-fixture";

// T9 reference specs (Lydia, before the code): the Jolt clipboard section of the right panel as `RightPanel.dc.html` draws it (reached through `Main.dc.html`), and the
// Local-file warning that `JoltPicker.dc.html` shows after "Link file", on the design first and then on the app. Only the test ids of reference/SPECS-T9.md. The
// panel is 300 px wide on both. The design's selected card (Insert at cursor / Pin / New page), its filter chips, its Sync toggle and its PINNED group are not built
// (the ticket: a click inserts at the cursor; ISSUES row for T9), so no spec looks at them. The picker window itself is Jolt's own window (the real Agent shows it): the
// app draws none, so only its result is compared.
const box = async (l: Locator) => (await l.boundingBox())!;
const css = (l: Locator, prop: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const rgb = (s: string) => (/rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s) ?? ["", "0", "0", "0"]).slice(1, 4).map(Number);
const lum = (s: string) => {
  const [r, g, b] = rgb(s);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
const px = (s: string) => (s === "normal" ? 0 : parseFloat(s));
const text = async (l: Locator) => (((await l.innerText()) ?? "").replace(/\s+/g, " ")).trim();
const cardWith = (page: import("@playwright/test").Page, re: RegExp) => page.getByTestId("clip-item").filter({ hasText: re }).first();

test("the section starts with the orange Jolt mark and the bold title 'Jolt clipboard', on one line, the mark first", async ({ openClips, id }) => {
  await openClips();
  const [mark, title, body] = [await box(id("clips-mark")), await box(id("clips-title")), await box(id("clips-body"))];
  expect(await text(id("clips-title"))).toBe("Jolt clipboard");
  expect(parseInt(await css(id("clips-title"), "font-weight"), 10)).toBeGreaterThanOrEqual(600);
  expect(px(await css(id("clips-title"), "font-size"))).toBeGreaterThanOrEqual(12);
  expect(px(await css(id("clips-title"), "font-size"))).toBeLessThanOrEqual(14);
  expect(mark.width, "the mark is 14 to 22 px").toBeGreaterThanOrEqual(14);
  expect(mark.width).toBeLessThanOrEqual(22);
  expect(Math.abs(mark.width - mark.height)).toBeLessThanOrEqual(2);
  expect(px(await css(id("clips-mark"), "border-top-left-radius"))).toBeGreaterThanOrEqual(3);
  const [r, g, b] = rgb(await css(id("clips-mark"), "background-color"));
  expect(r, "Jolt's flame orange").toBeGreaterThan(g + 60);
  expect(r).toBeGreaterThan(b + 100);
  expect(mark.x + mark.width, "mark, then title").toBeLessThanOrEqual(title.x + 1);
  expect(title.x - (mark.x + mark.width), "6 to 12 px between").toBeGreaterThanOrEqual(6);
  expect(title.x - (mark.x + mark.width)).toBeLessThanOrEqual(12);
  expect(Math.abs(mark.y + mark.height / 2 - (title.y + title.height / 2)), "centred on one line").toBeLessThanOrEqual(6);
  expect(mark.x - body.x, "8 to 16 px in from the panel's edge").toBeGreaterThanOrEqual(8);
  expect(mark.x - body.x).toBeLessThanOrEqual(16);
});

test("the group label is 'RECENT · n' in small bold spaced capitals, muted, above its cards", async ({ openClips, page }) => {
  await openClips();
  const label = page.getByTestId("clips-group-label").last();
  expect(await text(label)).toMatch(/^RECENT · \d+$/);
  const size = px(await css(label, "font-size"));
  expect(size).toBeGreaterThanOrEqual(10.5);
  expect(size).toBeLessThanOrEqual(11.5);
  expect(parseInt(await css(label, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
  expect(px(await css(label, "letter-spacing")), "spaced capitals").toBeGreaterThan(0.2);
  expect(lum(await css(label, "color")), "muted, not black").toBeGreaterThan(0.2);
  expect(lum(await css(label, "color"))).toBeLessThan(0.5);
  const [l, firstCardOfGroup] = [await box(label), await box(page.getByTestId("clip-item").last())];
  expect(l.y + l.height).toBeLessThanOrEqual(firstCardOfGroup.y);
});

test("a card is a light, bordered, rounded button the width of the panel's body, with 6 px between cards", async ({ openClips, page, id }) => {
  await openClips();
  const cards = page.getByTestId("clip-item");
  const body = await box(id("clips-body"));
  const text0 = cardWith(page, /Line 3 infeed/);
  const c = await box(text0);
  expect(c.width / body.width, "the card fills the body less its padding").toBeGreaterThanOrEqual(0.85);
  expect(c.x).toBeGreaterThanOrEqual(body.x);
  expect(c.x + c.width).toBeLessThanOrEqual(body.x + body.width + 1);
  expect(lum(await css(text0, "background-color")), "a light card").toBeGreaterThan(0.93);
  expect(px(await css(text0, "border-top-width"))).toBeGreaterThanOrEqual(1);
  expect(px(await css(text0, "border-top-left-radius"))).toBeGreaterThanOrEqual(4);
  expect(px(await css(text0, "border-top-left-radius"))).toBeLessThanOrEqual(8);
  expect(px(await css(text0, "padding-left"))).toBeGreaterThanOrEqual(8);
  expect(px(await css(text0, "padding-left"))).toBeLessThanOrEqual(12);
  expect(await css(text0, "text-align")).toMatch(/left|start/);
  // Cards under each other in one column, 4 to 10 px apart (a card that is neither selected nor the first of a group).
  const count = await cards.count();
  let checked = 0;
  for (let i = 0; i + 1 < count && checked < 2; i++) {
    const [a, b] = [await box(cards.nth(i)), await box(cards.nth(i + 1))];
    if (b.y < a.y + a.height - 1) continue; // another group
    const gap = b.y - (a.y + a.height);
    if (gap > 14) continue; // a group label between
    expect(gap, `gap ${i}`).toBeGreaterThanOrEqual(4);
    expect(gap).toBeLessThanOrEqual(10);
    checked++;
  }
  expect(checked).toBeGreaterThanOrEqual(1);
});

test("a card's text is 12 px, line height 1.35 or more, cut after two lines; line breaks are kept", async ({ openClips, page }) => {
  await openClips();
  const t = cardWith(page, /Next steps/).getByTestId("clip-text");
  const size = px(await css(t, "font-size"));
  expect(size).toBeGreaterThanOrEqual(11.5);
  expect(size).toBeLessThanOrEqual(12.5);
  const lh = px(await css(t, "line-height"));
  expect(lh / size).toBeGreaterThanOrEqual(1.35);
  expect(await css(t, "white-space")).toMatch(/pre-wrap|pre-line|pre/);
  expect((await box(t)).height, "two lines").toBeLessThanOrEqual(lh * 2 + 2);
  expect((await box(t)).height).toBeGreaterThanOrEqual(lh * 2 - 2);
  expect(await t.evaluate((el) => el.scrollHeight > el.clientHeight + 1), "the third line is cut, not shown").toBe(true);
  const clamp = await t.evaluate((el) => getComputedStyle(el).getPropertyValue("-webkit-line-clamp") || getComputedStyle(el).getPropertyValue("line-clamp"));
  expect(clamp).toBe("2");
  expect(await css(t, "overflow")).toBe("hidden");
});

test("a code clip's text is in the mono face", async ({ openClips, page }) => {
  await openClips();
  expect(await css(cardWith(page, /P0\.04/).getByTestId("clip-text"), "font-family")).toMatch(/mono|courier|consolas/i);
  expect(await css(cardWith(page, /Line 3 infeed/).getByTestId("clip-text"), "font-family")).not.toMatch(/mono|courier|consolas/i);
});

test("under the text, one muted line: a small dot, 'device · app', and the age at the right edge", async ({ openClips, page }) => {
  await openClips();
  const card = cardWith(page, /Line 3 infeed/);
  const [t, m, dot, c] = [await box(card.getByTestId("clip-text")), card.getByTestId("clip-meta"), card.getByTestId("clip-dot"), await box(card)];
  const mb = await box(m);
  expect(await text(m)).toMatch(/^pc-\d+ · [A-Za-z]+\s*(now|\d+ (min|h|d))$/);
  const size = px(await css(m, "font-size"));
  expect(size).toBeGreaterThanOrEqual(10.5);
  expect(size).toBeLessThanOrEqual(11.5);
  expect(lum(await css(m, "color")), "muted").toBeGreaterThan(0.2);
  expect(lum(await css(m, "color"))).toBeLessThan(0.5);
  expect(mb.y, "below the text, 3 to 10 px").toBeGreaterThanOrEqual(t.y + t.height + 3);
  expect(mb.y).toBeLessThanOrEqual(t.y + t.height + 10);
  const d = await box(dot);
  expect(d.width, "a 5 to 8 px dot").toBeGreaterThanOrEqual(5);
  expect(d.width).toBeLessThanOrEqual(8);
  expect(px(await css(dot, "border-top-left-radius")), "round").toBeGreaterThanOrEqual(d.width / 2 - 0.5);
  expect(d.x, "the dot comes first").toBeLessThanOrEqual(mb.x + 14);
  expect(Math.abs(d.y + d.height / 2 - (mb.y + mb.height / 2))).toBeLessThanOrEqual(4);
  const inner = await m.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const last = Array.from(el.childNodes).at(-1)!;
    const range = document.createRange();
    range.selectNodeContents(last);
    return { right: range.getBoundingClientRect().right, boxRight: r.right };
  });
  expect(inner.boxRight - inner.right, "the age sits at the right edge of the card's text area").toBeLessThanOrEqual(4);
  expect(c.x + c.width - inner.right, "and inside the card").toBeGreaterThanOrEqual(6);
});

test("an image card has a dark thumbnail over its caption, 40 to 70 px high and as wide as the card's text area", async ({ openClips, page }) => {
  await openClips();
  const card = page.locator('[data-testid="clip-item"][data-kind="image"]').first();
  const [thumb, caption, c] = [card.getByTestId("clip-thumb"), await box(card.getByTestId("clip-text")), await box(card)];
  const tb = await box(thumb);
  expect(tb.height).toBeGreaterThanOrEqual(40);
  expect(tb.height).toBeLessThanOrEqual(70);
  expect(lum(await css(thumb, "background-color")), "a dark frame").toBeLessThan(0.3);
  expect(px(await css(thumb, "border-top-left-radius"))).toBeGreaterThanOrEqual(3);
  expect(tb.width / c.width).toBeGreaterThanOrEqual(0.8);
  expect(tb.y + tb.height).toBeLessThanOrEqual(caption.y);
  expect(caption.y - (tb.y + tb.height), "4 to 10 px between").toBeGreaterThanOrEqual(4);
  expect(caption.y - (tb.y + tb.height)).toBeLessThanOrEqual(10);
});

test("the last line says how many clips are hidden because Jolt flagged them as secrets: small, muted, under the cards", async ({ openClips, page, id }) => {
  await openClips();
  const note = id("clips-hidden-note");
  expect(await text(note)).toMatch(/^\d+ clips? hidden: Jolt flagged (them|it) as (secrets|a secret)\.$/);
  const size = px(await css(note, "font-size"));
  expect(size).toBeGreaterThanOrEqual(10.5);
  expect(size).toBeLessThanOrEqual(11.5);
  expect(lum(await css(note, "color"))).toBeGreaterThan(0.2);
  expect(lum(await css(note, "color"))).toBeLessThan(0.5);
  const last = await box(page.getByTestId("clip-item").last());
  const n = await box(note);
  expect(n.y).toBeGreaterThanOrEqual(last.y + last.height);
  expect(n.y - (last.y + last.height)).toBeLessThanOrEqual(24);
});

test("a Local Jolt file that was linked shows the amber warning: light amber ground, dark amber text, 12 px, rounded; it names the file as Local and the other PCs", async ({ openLinked, id }) => {
  await openLinked();
  const w = id("jolt-warning");
  expect(await text(w)).toMatch(/local|only on this/i);
  expect(await text(w)).toMatch(/\bpcs?\b|devices?/i);
  const [r, g, b] = rgb(await css(w, "background-color"));
  expect(lum(await css(w, "background-color")), "a light ground").toBeGreaterThan(0.85);
  expect(r - b, "amber, not grey").toBeGreaterThanOrEqual(20);
  expect(r).toBeGreaterThanOrEqual(g);
  expect(g).toBeGreaterThanOrEqual(b);
  const [tr, , tb] = rgb(await css(w, "color"));
  expect(lum(await css(w, "color")), "dark text").toBeLessThan(0.5);
  expect(tr - tb, "brown-amber text").toBeGreaterThanOrEqual(60);
  const size = px(await css(w, "font-size"));
  expect(size).toBeGreaterThanOrEqual(11.5);
  expect(size).toBeLessThanOrEqual(13);
  expect(px(await css(w, "border-top-left-radius"))).toBeGreaterThanOrEqual(3);
  expect(px(await css(w, "padding-left"))).toBeGreaterThanOrEqual(6);
  expect((await box(w)).height).toBeLessThanOrEqual(60);
});
