import { expect, MARK_PATH, test, type Screen } from "../fixture";

// T1 reference: the header shows the Shatter mark (screens 1 and 1c), inline, in the text colour around it.
// Runs on the screens and on the app.
//
// What the app must provide:
//   - in the header strip (the top 60 px of the window), a visible inline <svg data-testid="shatter-mark">
//     (the ShatterMark component, src/ds/), viewBox "0 0 64 64", whose path data is exactly
//     design/icons/shatter-mark.svg's, painted with currentColor;
//   - no <img> of the mark anywhere.

const HEADER_PX = 60;

for (const screen of ["Main", "Focus"] as Screen[]) {
  test(`screen ${screen === "Main" ? "1" : "1c"}: the header shows the Shatter mark in the surrounding text colour`, async ({ page, open, marks }) => {
    await open(screen);

    // The visible marks whose box lies in the header strip.
    const all = marks();
    const n = await all.count();
    const inHeader: number[] = [];
    for (let i = 0; i < n; i++) {
      const m = all.nth(i);
      if (!(await m.isVisible())) continue;
      const b = await m.boundingBox();
      if (b && b.width > 0 && b.height > 0 && b.y + b.height <= HEADER_PX) inHeader.push(i);
    }
    expect(inHeader.length, "a visible Shatter mark in the header").toBeGreaterThanOrEqual(1);

    for (const i of inHeader) {
      const info = await all.nth(i).evaluate((svg) => {
        const paths = Array.from(svg.querySelectorAll("path"));
        const style = getComputedStyle(svg);
        const parent = svg.parentElement ? getComputedStyle(svg.parentElement).color : null;
        return {
          tag: svg.localName,
          viewBox: svg.getAttribute("viewBox"),
          d: paths.map((p) => p.getAttribute("d")),
          fills: paths.map((p) => getComputedStyle(p).fill),
          color: style.color,
          parent,
        };
      });
      expect(info.tag).toBe("svg");
      expect(info.viewBox).toBe("0 0 64 64");
      expect(info.d).toEqual([MARK_PATH]);
      expect(info.parent).not.toBeNull();
      expect(info.color).toBe(info.parent);
      expect(info.fills).toEqual([info.color]);
    }

    // Never a picture of the mark.
    await expect(page.locator('img[src*="shatter-mark"]')).toHaveCount(0);
  });
}
