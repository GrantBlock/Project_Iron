// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator } from "@playwright/test";
import { expect, test } from "../t10-fixture";

// T10 reference specs (Lydia, before the code): the Distill menu and the AI notes entries of a manual note as `Distill.dc.html` (screen 5) and `RightPanel.dc.html` draw
// them, on the design first and then on the app. Only the test ids of reference/SPECS-T10.md. What the design draws and the app does not build (the prototype's Before /
// After switch, the "local model on netting-host" sentence, the "12:44" style times) is not compared; the texts of the labels and items are.
const box = async (l: Locator) => (await l.boundingBox())!;
const css = (l: Locator, prop: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const rgb = (s: string) => (/rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s) ?? ["", "0", "0", "0"]).slice(1, 4).map(Number);
const lum = (s: string) => {
  const [r, g, b] = rgb(s);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
const px = (s: string) => (s === "normal" ? 0 : parseFloat(s));
const text = async (l: Locator) => (((await l.innerText()) ?? "").replace(/\s+/g, " ")).trim();

const ITEMS = ["Outline", "Collect actions", "Collect highlights", "Summarize", "Extract actions", "Condense Frag session", "Suggest title and tags", "Distill selection"];

test("the menu is a 320 px popover: light, bordered, rounded, with a shadow", async ({ openMenu, id }) => {
  await openMenu();
  const m = id("distill-menu");
  const b = await box(m);
  expect(b.width).toBeGreaterThanOrEqual(300);
  expect(b.width).toBeLessThanOrEqual(340);
  expect(lum(await css(m, "background-color")), "a light popover").toBeGreaterThan(0.95);
  expect(px(await css(m, "border-top-width"))).toBeGreaterThanOrEqual(1);
  expect(px(await css(m, "border-top-left-radius"))).toBeGreaterThanOrEqual(6);
  expect(px(await css(m, "border-top-left-radius"))).toBeLessThanOrEqual(10);
  expect(await css(m, "box-shadow"), "it floats").not.toBe("none");
});

test("two group labels in small bold spaced capitals, muted: 'NO AI · ALWAYS WORKS OFFLINE' above Outline, 'AI · THROUGH NETTING CORE' above Summarize", async ({ openMenu, page }) => {
  await openMenu();
  const labels = page.getByTestId("distill-menu-label");
  expect(await labels.count()).toBe(2);
  expect(await text(labels.nth(0))).toBe("NO AI · ALWAYS WORKS OFFLINE");
  expect(await text(labels.nth(1))).toBe("AI · THROUGH NETTING CORE");
  for (let i = 0; i < 2; i++) {
    const l = labels.nth(i);
    expect(px(await css(l, "font-size"))).toBeGreaterThanOrEqual(10.5);
    expect(px(await css(l, "font-size"))).toBeLessThanOrEqual(11.5);
    expect(parseInt(await css(l, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
    expect(px(await css(l, "letter-spacing")), "spaced capitals").toBeGreaterThan(0.2);
    expect(lum(await css(l, "color")), "muted, not black").toBeGreaterThan(0.2);
    expect(lum(await css(l, "color"))).toBeLessThan(0.5);
  }
  const items = page.getByTestId("distill-item");
  const first = await box(items.filter({ hasText: /^Outline/ }).first());
  const second = await box(items.filter({ hasText: /^Summarize/ }).first());
  const [l0, l1] = [await box(labels.nth(0)), await box(labels.nth(1))];
  expect(l0.y + l0.height).toBeLessThanOrEqual(first.y);
  expect(l1.y + l1.height).toBeLessThanOrEqual(second.y);
  expect(l1.y, "the second group is below the first").toBeGreaterThan(first.y);
});

test("eight items in the design's order, each a full-width, left-aligned row of 13 px text", async ({ openMenu, page, id }) => {
  await openMenu();
  const items = page.getByTestId("distill-item");
  expect(await items.count()).toBe(ITEMS.length);
  const menu = await box(id("distill-menu"));
  let prevBottom = -1;
  for (let i = 0; i < ITEMS.length; i++) {
    const it = items.nth(i);
    const t = await text(it);
    expect(t.startsWith(ITEMS[i]!), `item ${i}: "${t}" starts with "${ITEMS[i]}"`).toBe(true);
    const b = await box(it);
    expect(b.width / menu.width, "the row fills the menu less its padding").toBeGreaterThanOrEqual(0.9);
    expect(b.x).toBeGreaterThanOrEqual(menu.x);
    expect(b.x + b.width).toBeLessThanOrEqual(menu.x + menu.width + 1);
    expect(b.height, "a row is 22 to 36 px high").toBeGreaterThanOrEqual(22);
    expect(b.height).toBeLessThanOrEqual(36);
    expect(px(await css(it, "font-size"))).toBeGreaterThanOrEqual(12.5);
    expect(px(await css(it, "font-size"))).toBeLessThanOrEqual(13.5);
    expect(await css(it, "text-align")).toMatch(/left|start/);
    expect(b.y, "rows go down the menu, in order").toBeGreaterThanOrEqual(prevBottom - 1);
    prevBottom = b.y + b.height;
  }
});

test("the footer sentence 'Sends to ...' sits under the last row in a light grey, rounded box, 11 px", async ({ openMenu, page, id }) => {
  await openMenu();
  const f = id("distill-service");
  expect(await text(f)).toMatch(/^Sends to Netting core/);
  expect(px(await css(f, "font-size"))).toBeGreaterThanOrEqual(10.5);
  expect(px(await css(f, "font-size"))).toBeLessThanOrEqual(11.5);
  expect(lum(await css(f, "background-color")), "a quiet grey box").toBeGreaterThan(0.9);
  expect(lum(await css(f, "background-color"))).toBeLessThan(0.99);
  expect(px(await css(f, "border-top-left-radius"))).toBeGreaterThanOrEqual(4);
  expect(px(await css(f, "padding-left"))).toBeGreaterThanOrEqual(6);
  expect(px(await css(f, "padding-left"))).toBeLessThanOrEqual(10);
  const [fb, last, menu] = [await box(f), await box(page.getByTestId("distill-item").last()), await box(id("distill-menu"))];
  expect(fb.y).toBeGreaterThanOrEqual(last.y + last.height);
  expect(fb.width / menu.width).toBeGreaterThanOrEqual(0.9);
});

test("a manual note's AI notes start with a grey note: 'Manual note.' in bold, then the sentence, 12 px, rounded", async ({ openEntries, id }) => {
  await openEntries();
  const n = id("ai-manual-note");
  expect(await text(n)).toMatch(/^Manual note\. AI output stays here and never enters the page body/);
  expect(px(await css(n, "font-size"))).toBeGreaterThanOrEqual(11.5);
  expect(px(await css(n, "font-size"))).toBeLessThanOrEqual(12.5);
  expect(lum(await css(n, "background-color")), "grey, darker than the cards").toBeGreaterThan(0.85);
  expect(lum(await css(n, "background-color"))).toBeLessThan(0.95);
  expect(px(await css(n, "border-top-left-radius"))).toBeGreaterThanOrEqual(5);
  expect(px(await css(n, "padding-left"))).toBeGreaterThanOrEqual(8);
  expect(px(await css(n, "padding-left"))).toBeLessThanOrEqual(12);
});

test("an entry is a light, bordered, rounded card the width of the section, with 6 to 10 px between cards", async ({ openEntries, page }) => {
  await openEntries();
  const cards = page.getByTestId("ai-entry");
  expect(await cards.count()).toBeGreaterThanOrEqual(2);
  const c = cards.first();
  expect(lum(await css(c, "background-color")), "a light card").toBeGreaterThan(0.93);
  expect(px(await css(c, "border-top-width"))).toBeGreaterThanOrEqual(1);
  expect(px(await css(c, "border-top-left-radius"))).toBeGreaterThanOrEqual(5);
  expect(px(await css(c, "border-top-left-radius"))).toBeLessThanOrEqual(8);
  expect(px(await css(c, "padding-left"))).toBeGreaterThanOrEqual(9);
  expect(px(await css(c, "padding-left"))).toBeLessThanOrEqual(12);
  const [a, b, note] = [await box(cards.nth(0)), await box(cards.nth(1)), await box(page.getByTestId("ai-manual-note").first())];
  expect(a.width / note.width, "as wide as the note above").toBeGreaterThanOrEqual(0.95);
  const gap = b.y - (a.y + a.height);
  expect(gap).toBeGreaterThanOrEqual(6);
  expect(gap).toBeLessThanOrEqual(10);
});

test("an entry's head: the action in bold 11 px, the meta (service and time) to its right, one line", async ({ openEntries, page }) => {
  await openEntries();
  const head = page.getByTestId("ai-entry-head").first();
  const action = page.getByTestId("ai-entry-action").first();
  expect(parseInt(await css(action, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
  expect(px(await css(head, "font-size"))).toBeGreaterThanOrEqual(10.5);
  expect(px(await css(head, "font-size"))).toBeLessThanOrEqual(11.5);
  expect(lum(await css(head, "color")), "muted meta").toBeGreaterThan(0.2);
  expect(lum(await css(head, "color"))).toBeLessThan(0.5);
  const [h, a] = [await box(head), await box(action)];
  expect(h.height, "one line").toBeLessThanOrEqual(26);
  expect(await text(head)).toMatch(/·/);
  expect(await text(head)).toMatch(/(Netting core|Claude)/);
  expect(a.x - h.x, "the action follows the sparkle").toBeLessThanOrEqual(30);
  const metaRight = await head.evaluate((el) => {
    const last = Array.from(el.childNodes).at(-1)!;
    const range = document.createRange();
    range.selectNodeContents(last);
    return { right: range.getBoundingClientRect().right, boxRight: el.getBoundingClientRect().right };
  });
  expect(metaRight.boxRight - metaRight.right, "the meta ends at the card's right edge").toBeLessThanOrEqual(4);
});

test("an entry's text is 12.5 px with a 1.45 line height or more, line breaks kept", async ({ openEntries, page }) => {
  await openEntries();
  const t = page.getByTestId("ai-entry-text").first();
  const size = px(await css(t, "font-size"));
  expect(size).toBeGreaterThanOrEqual(12);
  expect(size).toBeLessThanOrEqual(13);
  expect(px(await css(t, "line-height")) / size).toBeGreaterThanOrEqual(1.4);
  expect(await css(t, "white-space")).toMatch(/pre-line|pre-wrap|pre/);
});

test("under the text a row of small buttons: Copy, Delete and, dashed and quiet, Insert into note (AI off)", async ({ openEntries, page }) => {
  await openEntries();
  const card = page.getByTestId("ai-entry").first();
  const [copy, del, ins, t] = [card.getByTestId("ai-copy"), card.getByTestId("ai-delete"), card.getByTestId("ai-insert"), card.getByTestId("ai-entry-text")];
  expect(await text(copy)).toBe("Copy");
  expect(await text(del)).toBe("Delete");
  expect(await text(ins)).toMatch(/^Insert into (note|page)/);
  const [c, d, i, tb] = [await box(copy), await box(del), await box(ins), await box(t)];
  expect(c.x + c.width, "Copy, then Delete, then Insert, on one row").toBeLessThanOrEqual(d.x + 1);
  expect(d.x + d.width).toBeLessThanOrEqual(i.x + 1);
  expect(Math.abs(c.y - d.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(c.y - i.y)).toBeLessThanOrEqual(2);
  expect(d.x - (c.x + c.width), "4 px between").toBeGreaterThanOrEqual(2);
  expect(d.x - (c.x + c.width)).toBeLessThanOrEqual(8);
  expect(c.y - (tb.y + tb.height), "6 to 12 px under the text").toBeGreaterThanOrEqual(6);
  expect(c.y - (tb.y + tb.height)).toBeLessThanOrEqual(12);
  for (const b of [copy, del, ins]) {
    expect(px(await css(b, "font-size"))).toBeGreaterThanOrEqual(10.5);
    expect(px(await css(b, "font-size"))).toBeLessThanOrEqual(11.5);
    expect(px(await css(b, "border-top-left-radius"))).toBeGreaterThanOrEqual(3);
    expect(px(await css(b, "border-top-width"))).toBeGreaterThanOrEqual(1);
  }
  expect(await css(ins, "border-top-style"), "Insert is dashed in a manual note").toBe("dashed");
  expect(await css(copy, "border-top-style")).toBe("solid");
});
