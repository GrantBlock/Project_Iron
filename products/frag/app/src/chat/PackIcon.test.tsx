// T10 (Hrongar): PackIcon keeps a pack's icon.svg as given but only its drawing: no script, handlers, styles or outside links.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { bundledPacks } from "../frag/bundledPacks";
import { CHARACTER_KEY, choosableId, loadCharacterId, saveCharacterId } from "../frag/character";
import { PackIcon, parseIcon, suffixIds } from "./PackIcon";

describe("parseIcon", () => {
  it("drops scripts, foreignObject, event handlers, styles, outside links and comments; keeps the drawing", () => {
    const svg = parseIcon(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 8 8" onload="x()"><!-- c --><script>alert(1)</script>' +
        '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject><a href="https://example.com"><path d="M0 0h1"/></a>' +
        '<use xlink:href="https://example.com/x.svg#a"/><path d="M1 1h2v2h-2z" fill="#6C7464" style="fill:url(https://e.com)" onclick="y()" clip-path="url(#r)"/>' +
        '<rect fill="url(https://e.com/p)" width="1" height="1"/></svg>',
    )!;
    const out = svg.outerHTML;
    expect(out).not.toMatch(/script|foreignObject|onload|onclick|style=|example\.com|e\.com|<a|<use|<!--/);
    expect(out).toContain('d="M1 1h2v2h-2z"');
    expect(out).toContain('fill="#6C7464"');
    expect(out).toContain('clip-path="url(#r)"');
  });

  it("drops href under any prefix (an aliased XLink prefix too), every XLink attribute and xml:base (review round 1)", () => {
    const svg = parseIcon(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xlink" viewBox="0 0 8 8" xml:base="https://e.com/">' +
        '<path d="M1 1h2v2h-2z" x:href="https://e.com/a" x:title="t" href="https://e.com/b"/><text x:href="javascript:alert(1)">?</text></svg>',
    )!;
    const attrs = [svg, ...svg.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => [a.name, a.localName, a.namespaceURI]));
    for (const [name, local, ns] of attrs) {
      expect(local, name ?? "").not.toBe("href");
      expect(ns, name ?? "").not.toBe("http://www.w3.org/1999/xlink");
      expect(name).not.toBe("xml:base");
    }
    expect(svg.outerHTML).not.toMatch(/e\.com|javascript/);
    expect(svg.outerHTML).toContain('d="M1 1h2v2h-2z"');
  });

  it("gives ids a per-instance suffix and rewrites url(#…) to match; two Thud icons never share an id", () => {
    const svg = parseIcon('<svg xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="r"><rect width="1" height="1"/></clipPath></defs><path d="M0 0h1" clip-path="url(#r)" fill="url(#other)"/></svg>')!;
    suffixIds(svg, "s1");
    expect(svg.querySelector("clipPath")!.getAttribute("id")).toBe("r-s1");
    expect(svg.querySelector("path")!.getAttribute("clip-path")).toBe("url(#r-s1)");
    expect(svg.querySelector("path")!.getAttribute("fill")).toBe("url(#other)");
    const { container } = render(
      <>
        <PackIcon id="thud" />
        <PackIcon id="thud" />
      </>,
    );
    const ids = [...container.querySelectorAll("clipPath")].map((c) => c.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    container.querySelectorAll("[clip-path]").forEach((el, i) => expect(el.getAttribute("clip-path")).toBe(`url(#${ids[i]})`));
  });

  it("is null for text that is not an SVG", () => {
    expect(parseIcon("<html><body>no</body></html>")).toBeNull();
    expect(parseIcon("not markup")).toBeNull();
  });

  it("every bundled pack's icon parses and keeps its path data", () => {
    for (const p of bundledPacks) {
      const d = /\sd="([^"]+)"/.exec(p.icon)![1];
      expect(parseIcon(p.icon)!.outerHTML, p.id).toContain(d);
    }
  });

  it("PackIcon renders only a bundled pack's icon, decorative, at its size; an unknown id renders nothing", () => {
    const { container, rerender } = render(<PackIcon id="thud" size={20} />);
    const svg = container.querySelector("svg")!;
    expect([svg.getAttribute("width"), svg.getAttribute("height"), svg.getAttribute("aria-hidden")]).toEqual(["20", "20", "true"]);
    rerender(<PackIcon id="nope" />);
    expect(container.querySelector("svg")).toBeNull();
  });
});

describe("character memory", () => {
  it("only enabled bundled packs can be chosen or stored", () => {
    expect(["frag", "thud", "batter", "quiver", "x", 3, null].map(choosableId)).toEqual(["frag", "thud", "frag", "frag", "frag", "frag", "frag"]);
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(saveCharacterId("batter", store)).toBe(true);
    expect(m.get(CHARACTER_KEY)).toBe("frag");
    saveCharacterId("thud", store);
    expect(loadCharacterId(store)).toBe("thud");
    expect(saveCharacterId("thud", null)).toBe(false);
  });
});
