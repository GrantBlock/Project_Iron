// @vitest-environment node
// T5 acceptance (Lydia, written before the code): the two pure helpers of clipboard capture (D29, success criterion 2).
//
// What the app must provide, exported from `src/native/clipboard/index.ts` (no Node or Electron imports in these two):
//   htmlToMarkdown(html: string): string
//     A small converter (A: no new dependency). Handles h1–h6 → "#"…, p, br (a line break), strong/b → **x**,
//     em/i → *x* (or _x_), code → `x`, pre>code → a fenced block keeping the language from class "language-<lang>",
//     ul/li → "- x" (or "* x"), ol/li → "1. x", a → [text](href); drops <meta>, <style>, <script> and every other tag
//     but keeps its text; decodes entities (&amp; &lt; &gt; &quot; &#39; &nbsp; numeric). Blocks are separated by one
//     blank line; no leading or trailing blank lines. The output never holds an HTML tag.
//   ForegroundApp = { name: string; title: string }   name: the process of the foreground window ("Claude.exe"),
//                                                     title: its window title
//   originFor(app: ForegroundApp | null): "claude-app" | "chatgpt-app" | "claude-code" | "other-app"     (D29)
//     name without ".exe", any case: "claude" → claude-app; "chatgpt" → chatgpt-app; a terminal (WindowsTerminal,
//     wt, cmd, powershell, pwsh, conhost, OpenConsole) whose title contains "claude" (any case) → claude-code (A);
//     anything else, a terminal without "claude" in its title, or null → other-app.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { htmlToMarkdown, originFor } from "./index";

const fixtures = fileURLToPath(new URL("../../../tests/fixtures/clipboard/", import.meta.url));

/** Allowed spelling differences only: *x* or _x_, "-" or "*" bullets, trailing spaces (a <br> as "  \n"), blank runs. */
const norm = (md: string) =>
  md
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/, "").replace(/^(\s*)\* /, "$1- ").replace(/(^|[^\w*])_([^_\n]+)_(?![\w])/g, "$1*$2*"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

describe("T5 htmlToMarkdown", () => {
  it("turns a copied chat reply (HTML) into the same Markdown", () => {
    const html = readFileSync(fixtures + "reply.html", "utf8");
    const want = readFileSync(fixtures + "reply.md", "utf8");
    const got = htmlToMarkdown(html);
    expect(got).not.toMatch(/<\/?[a-z][^>]*>/i);
    expect(got).toBe(got.trim());
    expect(norm(got)).toBe(norm(want));
  });

  it("handles headings, emphasis, inline code, links and entities", () => {
    expect(norm(htmlToMarkdown("<h1>Title</h1>"))).toBe("# Title");
    expect(norm(htmlToMarkdown("<h3>Third</h3>"))).toBe("### Third");
    expect(norm(htmlToMarkdown("<p><b>bold</b> and <i>it</i></p>"))).toBe("**bold** and *it*");
    expect(norm(htmlToMarkdown('<p>Run <code>pnpm test</code> at <a href="https://example.com/a?b=1&amp;c=2">the docs</a></p>'))).toBe(
      "Run `pnpm test` at [the docs](https://example.com/a?b=1&c=2)",
    );
    expect(norm(htmlToMarkdown("<p>a &lt; b &gt; c &quot;d&quot; &#39;e&#39; &#169;&nbsp;f</p>"))).toBe("a < b > c \"d\" 'e' \u00a9\u00a0f");
    expect(norm(htmlToMarkdown("<style>p{color:red}</style><script>alert(1)</script><p>Only this</p>"))).toBe("Only this");
    expect(norm(htmlToMarkdown("<span>plain</span> <div>text</div>"))).toMatch(/^plain\s+text$/);
  });

  it("keeps a code block's text exactly (no Markdown escaping inside)", () => {
    const md = htmlToMarkdown("<pre><code>a * b_c &lt;tag&gt;\n  indented</code></pre>");
    expect(md).toBe("```\na * b_c <tag>\n  indented\n```");
  });
});

describe("T5 originFor (tagging by the foreground app)", () => {
  const cases: [string, string, string][] = [
    ["Claude.exe", "Claude", "claude-app"],
    ["claude", "New chat - Claude", "claude-app"],
    ["CLAUDE.EXE", "", "claude-app"],
    ["ChatGPT.exe", "ChatGPT", "chatgpt-app"],
    ["chatgpt", "Bracket fillets", "chatgpt-app"],
    ["WindowsTerminal.exe", "✳ Claude Code", "claude-code"],
    ["pwsh.exe", "claude - Project_Iron", "claude-code"],
    ["cmd.exe", "Administrator: CLAUDE", "claude-code"],
    ["OpenConsole.exe", "claude", "claude-code"],
    ["WindowsTerminal.exe", "PowerShell", "other-app"],
    ["notepad.exe", "claude notes.txt - Notepad", "other-app"],
    ["chrome.exe", "Claude - Google Chrome", "other-app"],
    ["Code.exe", "README.md - Visual Studio Code", "other-app"],
    ["", "", "other-app"],
  ];
  for (const [name, title, want] of cases) {
    it(`${name || "(empty)"} / "${title}" → ${want}`, () => {
      expect(originFor({ name, title })).toBe(want);
    });
  }
  it("null (no foreground app known) → other-app", () => {
    expect(originFor(null)).toBe("other-app");
  });
});
