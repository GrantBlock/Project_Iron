import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Markdown } from "./markdown";

const html = (src: string) => render(<Markdown source={src} />).container;

describe("Markdown (in-house, HTML escaped)", () => {
  it("renders headings, bold, italic, code, lists, quotes and safe links", () => {
    const c = html("# Title\n\n## Sub\n\nSome **bold**, *it* and `code`.\n\n- a\n- [x] done\n\n1. one\n2. two\n\n> quoted\n\n[site](https://example.test/)\n\n```\n<b>raw</b>\n```\n");
    expect(c.querySelector("h1")?.textContent).toBe("Title");
    expect(c.querySelector("h2")?.textContent).toBe("Sub");
    expect(c.querySelector("strong")?.textContent).toBe("bold");
    expect(c.querySelector("em")?.textContent).toBe("it");
    expect(c.querySelector("p code")?.textContent).toBe("code");
    expect(c.querySelectorAll("ul li")).toHaveLength(2);
    expect(c.querySelectorAll("ol li")).toHaveLength(2);
    expect(c.querySelector("blockquote")?.textContent).toBe("quoted");
    const a = c.querySelector("a")!;
    expect(a.getAttribute("href")).toBe("https://example.test/");
    expect(a.getAttribute("rel")).toContain("noopener");
    expect(c.querySelector("pre code")?.textContent).toBe("<b>raw</b>");
    expect(c.querySelector("b")).toBeNull();
  });

  it("shows raw HTML and unsafe links as text", () => {
    const c = html('<img src=x onerror="alert(1)">\n\n<script>alert(2)</script>\n\n[x](javascript:alert(3)) [y](data:text/html,hi)\n\nsnake_case_word and window.__pwned=1');
    expect(c.querySelector("img, script, a")).toBeNull();
    expect(c.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(c.textContent).toContain("<script>alert(2)</script>");
    expect(c.textContent).toContain("[x](javascript:alert(3))");
    expect(c.textContent).toContain("snake_case_word and window.__pwned=1");
    expect(c.querySelector("em, strong")).toBeNull();
  });
});
