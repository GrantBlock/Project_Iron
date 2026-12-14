import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { INLINE_MAX, Markdown } from "./markdown";

// Review r1 nit 2 (Hrongar's regression tests).
const html = (src: string) => render(<Markdown source={src} />).container;

describe("Markdown links and cost", () => {
  it("javascript: in any case or with leading space/tab never becomes a link", () => {
    const c = html("[a](JaVaScRiPt:alert(1)) [b]( javascript:alert(2)) [c](\tjavascript:alert(3)) [d](vbscript:x) [e](data:text/html,x)");
    expect(c.querySelector("a")).toBeNull();
  });

  it("an image is a plain link, never an <img>; a quote cannot break out of href", () => {
    const c = html('![pic](http://example.test/x.png) [q](https://example.test/"onmouseover="alert(1))');
    expect(c.querySelector("img")).toBeNull();
    for (const a of c.querySelectorAll("a")) {
      expect(a.getAttributeNames().sort()).toEqual(["href", "rel", "target"]);
    }
  });

  it("a hostile one-paragraph file renders fast and as text", () => {
    const src = "**a".repeat(60_000);
    const t = performance.now();
    const c = html(src);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(c.querySelector("strong")).toBeNull();
    expect(src.length).toBeGreaterThan(INLINE_MAX);
  });
});
