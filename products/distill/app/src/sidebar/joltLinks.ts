// SPDX-License-Identifier: AGPL-3.0-only
// Jolt links (O4, T4 contract "Behaviour" 8, A): a Markdown link whose target is `jolt://local/<path>` (a file on this
// PC only) or `jolt://shared/<path>`. A Shared note that links a Local Jolt file cannot show it on other PCs, so the app
// warns once when such a link is made and marks every such link in the editor. T9 writes these links (src/integrations/model.ts `joltLink`).

export interface JoltLink {
  target: string;
  scope: "local" | "shared";
  label: string;
  /** The whole `[label](target)` in the text. */
  from: number;
  to: number;
}

// T9: a label may hold escaped brackets (`\[`, `\]`), as `joltLink` writes a file name that has them.
const LINK = /\[((?:\\.|[^\]\\\n])*)\]\((jolt:\/\/(local|shared)\/[^)\s]*)\)/g;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Ranges of code in `text` (fenced blocks and inline code spans), where a link is only text. */
function codeRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  let pos = 0;
  let fence: { mark: string; from: number } | null = null;
  for (const line of text.split("\n")) {
    const m = FENCE.exec(line);
    if (fence) {
      if (m && m[1][0] === fence.mark[0] && m[1].length >= fence.mark.length) {
        out.push([fence.from, pos + line.length]);
        fence = null;
      }
    } else if (m) fence = { mark: m[1], from: pos };
    else {
      const re = /(`+)([\s\S]*?[^`])\1(?!`)/g;
      for (let c = re.exec(line); c; c = re.exec(line)) out.push([pos + c.index, pos + c.index + c[0].length]);
    }
    pos += line.length + 1;
  }
  if (fence) out.push([fence.from, text.length]);
  return out;
}

/** Every Jolt link of `text`, in order; none inside code. */
export function findJoltLinks(text: string): JoltLink[] {
  const code = codeRanges(text);
  const out: JoltLink[] = [];
  for (const m of text.matchAll(LINK)) {
    const from = m.index;
    const to = from + m[0].length;
    if (code.some(([a, b]) => from < b && to > a)) continue;
    out.push({ target: m[2], scope: m[3] as "local" | "shared", label: m[1].replace(/\\(.)/g, "$1"), from, to });
  }
  return out;
}

/** The Local Jolt links of `after` whose target `before` did not have (one per target). */
export function newLocalJoltLinks(before: string, after: string): JoltLink[] {
  const had = new Set(findJoltLinks(before).filter((l) => l.scope === "local").map((l) => l.target));
  const out: JoltLink[] = [];
  for (const l of findJoltLinks(after)) {
    if (l.scope !== "local" || had.has(l.target)) continue;
    had.add(l.target);
    out.push(l);
  }
  return out;
}
