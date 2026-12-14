// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator } from "@playwright/test";
import { expect, test } from "../t14-fixture";

// T14 reference specs (Lydia, before the code): the status bar (design `StatusBar.dc.html`) and the sync pill (design `TabBar.dc.html`, the "Synced" pill),
// on the design first and then on the app. Only the test ids of reference/SPECS-T14.md and the bar's direct children (`:scope > *`). The design's bar is
// one 26 px row of 11 px mono text: scope badge first (bold, SHARED), then the figures, a spacer, and a right-hand cluster. What the app shows in the
// row is its own (the ticket: scope badge, library/path, Saved HH:MM, word count; the design has no path), so the specs check the look and the layout
// the two have in common and never the text of the other items.
const box = async (l: Locator) => (await l.boundingBox())!;
const css = (l: Locator, prop: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const px = (s: string) => (s === "normal" ? 0 : parseFloat(s));
const rgb = (s: string) => (/rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s) ?? ["", "0", "0", "0"]).slice(1, 4).map(Number);
const lum = (s: string) => {
  const [r, g, b] = rgb(s);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
const text = async (l: Locator) => (((await l.innerText()) ?? "").replace(/\s+/g, " ")).trim();
const ACCENT = [92, 116, 116]; // #5C7474, --distill-accent

/** The bar's visible, non-empty direct children, left to right (the design's flex spacer has no text and is left out). */
async function items(bar: Locator) {
  const all = await bar.locator(":scope > *").all();
  const out: { el: Locator; box: { x: number; y: number; width: number; height: number }; text: string }[] = [];
  for (const el of all) {
    const t = await text(el);
    const b = await el.boundingBox();
    if (t && b && b.width > 0) out.push({ el, box: b, text: t });
  }
  return out.sort((p, q) => p.box.x - q.box.x);
}

test.describe("the status bar", () => {
  test("one row, 24 to 28 px high (design 26), a 1 px top border, at least 1000 px wide", async ({ page, openStatusBar }) => {
    await openStatusBar();
    const bar = page.getByTestId("status-bar");
    const b = await box(bar);
    expect(b.height).toBeGreaterThanOrEqual(24);
    expect(b.height).toBeLessThanOrEqual(28);
    expect(b.width).toBeGreaterThanOrEqual(1000);
    expect(px(await css(bar, "border-top-width"))).toBeGreaterThanOrEqual(1);
    expect(px(await css(bar, "border-top-width"))).toBeLessThanOrEqual(1.5);
    expect(await css(bar, "display")).toBe("flex");
  });

  test("11 px mono text, medium weight, a little letter spacing (design: 500 11px JetBrains Mono, .03em)", async ({ page, openStatusBar }) => {
    await openStatusBar();
    const bar = page.getByTestId("status-bar");
    expect(px(await css(bar, "font-size"))).toBeGreaterThanOrEqual(10.5);
    expect(px(await css(bar, "font-size"))).toBeLessThanOrEqual(11.6);
    expect(await css(bar, "font-family")).toMatch(/mono|courier|consolas/i);
    expect(parseInt(await css(bar, "font-weight"), 10)).toBe(500);
    const ls = px(await css(bar, "letter-spacing"));
    expect(ls, "letter spacing about .03em = 0.33 px").toBeGreaterThanOrEqual(0.2);
    expect(ls).toBeLessThanOrEqual(0.5);
  });

  test("12 px of padding at both ends; the items sit in one line, centred in the bar", async ({ page, openStatusBar }) => {
    await openStatusBar();
    const bar = page.getByTestId("status-bar");
    const b = await box(bar);
    const list = await items(bar);
    expect(list.length).toBeGreaterThanOrEqual(3);
    expect(Math.abs(list[0].box.x - b.x - 12), "left padding 12").toBeLessThanOrEqual(2);
    const last = list[list.length - 1];
    expect(Math.abs(b.x + b.width - (last.box.x + last.box.width) - 12), "right padding 12").toBeLessThanOrEqual(2);
    for (const i of list) expect(Math.abs(i.box.y + i.box.height / 2 - (b.y + b.height / 2)), i.text).toBeLessThanOrEqual(2);
  });

  test("the scope badge comes first: SHARED or LOCAL in capitals, bold (600), in a colour of its own", async ({ page, openStatusBar }) => {
    await openStatusBar();
    const list = await items(page.getByTestId("status-bar"));
    expect(list[0].text).toMatch(/^(SHARED|LOCAL)$/);
    expect(parseInt(await css(list[0].el, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
    expect(await css(list[0].el, "color")).not.toBe(await css(list[1].el, "color"));
    expect(await css(list[1].el, "font-weight")).toBe("500");
  });

  test("the first items are 16 px apart (design gap 16), and the word count is among the first four", async ({ page, openStatusBar }) => {
    await openStatusBar();
    const list = await items(page.getByTestId("status-bar"));
    const gap = list[1].box.x - (list[0].box.x + list[0].box.width);
    expect(Math.abs(gap - 16), `gap ${gap}`).toBeLessThanOrEqual(2.5);
    expect(list.slice(0, 4).some((i) => /^\d+ words?$/.test(i.text)), list.map((i) => i.text).join(" | ")).toBe(true);
  });

  test("a spacer pushes the right-hand items to the far end: the widest gap between two items is over 100 px", async ({ page, openStatusBar }) => {
    await openStatusBar();
    const list = await items(page.getByTestId("status-bar"));
    let widest = 0;
    for (let i = 1; i < list.length; i++) widest = Math.max(widest, list[i].box.x - (list[i - 1].box.x + list[i - 1].box.width));
    expect(widest).toBeGreaterThanOrEqual(100);
  });

  test("the text is readable on the bar: the bar's ground and its text differ in lightness by at least 0.4", async ({ page, openStatusBar }) => {
    await openStatusBar();
    const bar = page.getByTestId("status-bar");
    const ground = lum(await css(bar, "background-color"));
    const list = await items(bar);
    for (const i of list.slice(0, 3)) expect(Math.abs(lum(await css(i.el, "color")) - ground), i.text).toBeGreaterThanOrEqual(0.4);
  });
});

test.describe("the sync pill, Synced (TabBar.dc.html)", () => {
  test("a pill: rounded (12), 12 px bold text, 10 px of padding at the sides, 20 to 28 px high", async ({ page, openPill }) => {
    await openPill();
    const pill = page.getByTestId("sync-pill").first();
    const b = await box(pill);
    expect(b.height).toBeGreaterThanOrEqual(20);
    expect(b.height).toBeLessThanOrEqual(28);
    expect(px(await css(pill, "border-top-left-radius"))).toBeGreaterThanOrEqual(10);
    expect(px(await css(pill, "font-size"))).toBeGreaterThanOrEqual(11.5);
    expect(px(await css(pill, "font-size"))).toBeLessThanOrEqual(12.5);
    expect(parseInt(await css(pill, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
    expect(Math.abs(px(await css(pill, "padding-left")) - 10)).toBeLessThanOrEqual(1);
    expect(Math.abs(px(await css(pill, "padding-right")) - 10)).toBeLessThanOrEqual(1);
  });

  test("a 7 px round dot in the accent colour comes before the text, 6 px from it", async ({ page, openPill }) => {
    await openPill();
    const pill = page.getByTestId("sync-pill").first();
    const dot = page.getByTestId("sync-pill-dot").first();
    const d = await box(dot);
    expect(Math.abs(d.width - 7)).toBeLessThanOrEqual(1);
    expect(Math.abs(d.height - 7)).toBeLessThanOrEqual(1);
    expect(px(await css(dot, "border-top-left-radius"))).toBeGreaterThanOrEqual(3);
    const [r, g, b] = rgb(await css(dot, "background-color"));
    expect([r, g, b].every((v, i) => Math.abs(v - ACCENT[i]) <= 8), `dot ${r},${g},${b} is the accent ${ACCENT}`).toBe(true);
    const textX = await pill.evaluate((el) => {
      const t = Array.from(el.childNodes).find((n) => n.nodeType === 3 && (n.textContent || "").trim());
      if (!t) return null;
      const range = document.createRange();
      range.selectNodeContents(t);
      return range.getBoundingClientRect().x;
    });
    expect(textX, "the text is a text node of the pill itself, next to the dot").not.toBeNull();
    expect(Math.abs(textX! - (d.x + d.width) - 6)).toBeLessThanOrEqual(2.5);
    const p = await box(pill);
    expect(Math.abs(d.x - p.x - 10)).toBeLessThanOrEqual(1.5);
  });

  test("Synced is a light ground with dark text, readable", async ({ page, openPill }) => {
    await openPill();
    const pill = page.getByTestId("sync-pill").first();
    expect(lum(await css(pill, "background-color"))).toBeGreaterThan(0.75);
    expect(lum(await css(pill, "color"))).toBeLessThan(0.35);
  });

  test("it sits at the right end of its tab row, centred on it", async ({ page, openPill }) => {
    await openPill();
    const pill = page.getByTestId("sync-pill").first();
    const row = pill.locator("..");
    const [p, r] = [await box(pill), await box(row)];
    expect(p.x).toBeGreaterThan(r.x + r.width * 0.4);
    expect(p.x + p.width).toBeLessThanOrEqual(r.x + r.width + 1);
    expect(Math.abs(p.y + p.height / 2 - (r.y + r.height / 2))).toBeLessThanOrEqual(3);
  });
});
