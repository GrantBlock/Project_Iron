// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../t6-fixture";

// T6 reference specs (Lydia, before the code): the right panel's Outline, Backlinks and raw front matter, laid out as the design
// `RightPanel.dc.html` (Info tab) shows them, on the design first and then on the app. Only the test ids of reference/SPECS-T6.md.
// The design is a flat list of three labelled blocks; the app adds a header button, a count, collapse, and a Properties form
// (ISSUES 47). The specs check what both have: the order, the label style, the list text size, the count, the raw block's look.
const box = async (l: Locator) => (await l.boundingBox())!;
const css = (l: Locator, prop: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const rgb = (s: string) => (/rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s) ?? ["", "0", "0", "0"]).slice(1, 4).map(Number);
const sum = (s: string) => rgb(s).reduce((a, b) => a + b, 0);
const px = (s: string) => (s === "normal" ? 0 : parseFloat(s));

const labelOf = (page: Page, re: RegExp) => page.getByTestId("section-label").filter({ hasText: re }).first();

test("the labels run Outline, its list, Backlinks, its list, top to bottom, inside the 300 px panel with the design's inset", async ({ page, openPanel }) => {
  await openPanel();
  const panel = await box(page.getByTestId("col-right"));
  const outline = await box(labelOf(page, /^outline/i));
  const outlineList = await box(page.getByTestId("outline-list"));
  const backlinks = await box(labelOf(page, /^backlinks/i));
  const backlinksList = await box(page.getByTestId("backlinks-list"));
  expect(outline.y).toBeLessThan(outlineList.y);
  expect(outlineList.y).toBeLessThan(backlinks.y);
  expect(backlinks.y).toBeLessThan(backlinksList.y);
  expect(outlineList.y + outlineList.height).toBeLessThanOrEqual(backlinks.y + 1);
  for (const b of [outline, outlineList, backlinks, backlinksList]) {
    expect(b.x - panel.x, "left inset 8 to 24 px").toBeGreaterThanOrEqual(8);
    expect(b.x - panel.x, "left inset 8 to 24 px").toBeLessThanOrEqual(24);
    expect(b.x + b.width, "inside the panel").toBeLessThanOrEqual(panel.x + panel.width + 1);
  }
});

test("a section label is small, bold, spaced capitals in a muted colour", async ({ page, openPanel }) => {
  await openPanel();
  for (const re of [/^outline/i, /^backlinks/i]) {
    const l = labelOf(page, re);
    const size = px(await css(l, "font-size"));
    expect(size, "font size 11 (10 to 12.5)").toBeGreaterThanOrEqual(10);
    expect(size).toBeLessThanOrEqual(12.5);
    expect(parseInt(await css(l, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
    expect(px(await css(l, "letter-spacing")), "letter-spacing").toBeGreaterThanOrEqual(0.3);
    const text = ((await l.textContent()) ?? "").trim();
    expect((await css(l, "text-transform")) === "uppercase" || text === text.toUpperCase(), "capitals").toBe(true);
    // muted: lighter than the text of the list under it
    const list = page.getByTestId(/outline/i.test(re.source) ? "outline-list" : "backlinks-list");
    expect(sum(await css(l, "color")), "label colour is lighter than the list text").toBeGreaterThan(sum(await css(list, "color")));
  }
});

test("the Backlinks label carries the count, as a number", async ({ page, openPanel }) => {
  await openPanel();
  const text = ((await labelOf(page, /^backlinks/i).textContent()) ?? "").trim();
  expect(text).toMatch(/\d+\s*$/);
  expect(Number(/(\d+)\s*$/.exec(text)![1])).toBeGreaterThanOrEqual(1);
});

test("the lists are body text: 11.5 to 14 px, readable rows, no more than the panel wide", async ({ page, openPanel }) => {
  await openPanel();
  for (const id of ["outline-list", "backlinks-list"]) {
    const list = page.getByTestId(id);
    const size = px(await css(list, "font-size"));
    expect(size, `${id} font size`).toBeGreaterThanOrEqual(11.5);
    expect(size).toBeLessThanOrEqual(14);
    const b = await box(list);
    expect(b.height, `${id} has rows`).toBeGreaterThan(18);
    expect(b.width).toBeLessThanOrEqual(300);
  }
});

test("the raw front matter is a small monospace block with a border, rounded corners and its own background, inside the panel", async ({ page, openPanel, rawYaml }) => {
  await openPanel();
  const raw = rawYaml();
  const b = await box(raw);
  const panel = await box(page.getByTestId("col-right"));
  expect(b.x).toBeGreaterThanOrEqual(panel.x);
  expect(b.x + b.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
  expect(await css(raw, "font-family")).toMatch(/mono|courier|consolas/i);
  const size = px(await css(raw, "font-size"));
  expect(size).toBeGreaterThanOrEqual(10);
  expect(size).toBeLessThanOrEqual(12.5);
  expect(px(await css(raw, "border-top-width"))).toBeGreaterThanOrEqual(1);
  expect(px(await css(raw, "border-top-left-radius"))).toBeGreaterThanOrEqual(4);
  expect(await css(raw, "background-color")).not.toBe(await css(page.getByTestId("col-right"), "background-color"));
  expect(px(await css(raw, "padding-top"))).toBeGreaterThanOrEqual(6);
  expect((await raw.textContent() ?? (await raw.inputValue())).length).toBeGreaterThan(0);
});
