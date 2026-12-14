// SPDX-License-Identifier: AGPL-3.0-only
// @lezer/markdown extensions for the editor (T5): Obsidian's `[[wiki links]]`, `![[embeds]]` and `==highlights==`.
// Node names: WikiLink / WikiEmbed (children WikiMark, WikiTarget, WikiLabel), Highlight (children HighlightMark).
import type { MarkdownConfig } from "@lezer/markdown";

const BANG = 33;
const OPEN = 91; // [
const EQ = 61;

export const obsidianMarkdown: MarkdownConfig = {
  defineNodes: ["WikiLink", "WikiEmbed", "WikiMark", "WikiTarget", "WikiLabel", "Highlight", "HighlightMark"],
  parseInline: [
    {
      name: "WikiLink",
      before: "Link",
      parse(cx, next, pos) {
        const embed = next === BANG;
        if (embed ? cx.char(pos + 1) !== OPEN || cx.char(pos + 2) !== OPEN : next !== OPEN || cx.char(pos + 1) !== OPEN) return -1;
        const open = pos + (embed ? 3 : 2);
        const rest = cx.slice(open, cx.end);
        const close = rest.indexOf("]]");
        if (close <= 0) return -1;
        const inner = rest.slice(0, close);
        if (/[\n[\]]/.test(inner)) return -1;
        const end = open + close;
        const pipe = inner.indexOf("|");
        const children = [cx.elt("WikiMark", pos, open)];
        if (pipe < 0) children.push(cx.elt("WikiTarget", open, end));
        else children.push(cx.elt("WikiTarget", open, open + pipe), cx.elt("WikiMark", open + pipe, open + pipe + 1), cx.elt("WikiLabel", open + pipe + 1, end));
        children.push(cx.elt("WikiMark", end, end + 2));
        return cx.addElement(cx.elt(embed ? "WikiEmbed" : "WikiLink", pos, end + 2, children));
      },
    },
    {
      name: "Highlight",
      before: "Emphasis",
      parse(cx, next, pos) {
        if (next !== EQ || cx.char(pos + 1) !== EQ || cx.char(pos + 2) === EQ) return -1;
        const rest = cx.slice(pos + 2, cx.end);
        const close = rest.indexOf("==");
        if (close <= 0 || rest.slice(0, close).includes("\n") || /^\s|\s$/.test(rest.slice(0, close))) return -1;
        const end = pos + 2 + close;
        return cx.addElement(cx.elt("Highlight", pos, end + 2, [cx.elt("HighlightMark", pos, pos + 2), cx.elt("HighlightMark", end, end + 2)]));
      },
    },
  ],
};
