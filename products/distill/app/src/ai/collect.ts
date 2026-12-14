// SPDX-License-Identifier: AGPL-3.0-only
// T10: the no-AI Distill actions, pure (test/T10-CONTRACT.md "Names used by Vitest"): Collect actions (open tasks) and Collect highlights
// (==marks== and > quotes) with the 1-based line of the whole file, the bodies of the notes they make, their names, and the `#L<n>`
// fragment that links back to a source line (A, ISSUES 74).

const FENCE = /^[ \t]{0,3}(`{3,}|~{3,})/;

/** The lines of a file (LF or CRLF) and, per line, whether it is front matter or inside a code fence (never collected). */
function scan(text: string): { lines: string[]; skip: boolean[] } {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const skip = lines.map(() => false);
  let i = 0;
  if (/^(\uFEFF)?---[ \t]*$/.test(lines[0] ?? "")) {
    for (let j = 1; j < lines.length; j++) {
      if (/^(---|\.\.\.)[ \t]*$/.test(lines[j]!)) {
        for (let k = 0; k <= j; k++) skip[k] = true;
        i = j + 1;
        break;
      }
    }
  }
  let fence: string | null = null;
  for (; i < lines.length; i++) {
    const m = FENCE.exec(lines[i]!);
    if (fence) {
      skip[i] = true;
      if (m && m[1]![0] === fence[0] && m[1]!.length >= fence.length) fence = null;
    } else if (m) {
      fence = m[1]!;
      skip[i] = true;
    }
  }
  return { lines, skip };
}

const TASK = /^[ \t]*[-*+] \[ \] (.*\S.*)$/;

/** Every open task ("- [ ] x", also * and +, indented) outside code fences, with its 1-based line in the whole file. */
export function collectTasks(text: string): { line: number; text: string }[] {
  const { lines, skip } = scan(text);
  const out: { line: number; text: string }[] = [];
  lines.forEach((l, i) => {
    if (skip[i]) return;
    const m = TASK.exec(l);
    if (m) out.push({ line: i + 1, text: m[1]!.trim() });
  });
  return out;
}

const QUOTE = /^[ \t]{0,3}>[ \t]?(.*)$/;
const MARK = /==(?!=)(.+?)==/g;

/** Each ==mark== (not empty) and each run of "> " lines as one quote at its first line; callouts and code fences are skipped. */
export function collectHighlights(text: string): { line: number; text: string; kind: "mark" | "quote" }[] {
  const { lines, skip } = scan(text);
  const out: { line: number; text: string; kind: "mark" | "quote" }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (skip[i]) continue;
    const q = QUOTE.exec(lines[i]!);
    if (q) {
      // A run of quoted lines: a callout ("> [!type]") is not a quote (A: neither are the marks inside a run).
      const start = i;
      const parts: string[] = [];
      while (i < lines.length && !skip[i]) {
        const m = QUOTE.exec(lines[i]!);
        if (!m) break;
        parts.push(m[1]!.trim());
        i++;
      }
      i--;
      if (/^\[!/.test(parts[0] ?? "")) continue;
      const joined = parts.filter((p) => p !== "").join(" ");
      if (joined !== "") out.push({ line: start + 1, text: joined, kind: "quote" });
      continue;
    }
    for (const m of lines[i]!.matchAll(MARK)) if (m[1]!.trim() !== "") out.push({ line: i + 1, text: m[1]!, kind: "mark" });
  }
  return out;
}

/** "L12" -> 12 (also "l3"); anything else (a heading, "L0", "L", "L12x") -> null. */
export function lineAnchor(fragment: string): number | null {
  const m = /^[Ll]([1-9]\d{0,8})$/.exec(fragment.trim());
  return m ? Number(m[1]) : null;
}

const back = (source: string, line: number) => `[[${source}#L${line}]]`;

export function actionsBody(title: string, items: { text: string; source: string; line: number }[]): string {
  if (!items.length) return `# ${title}\n\nNo open tasks.\n`;
  return `# ${title}\n\n${items.map((i) => `- [ ] ${i.text} — ${back(i.source, i.line)}`).join("\n")}\n`;
}

export function highlightsBody(title: string, items: { text: string; kind: "mark" | "quote"; source: string; line: number }[]): string {
  if (!items.length) return `# ${title}\n\nNo highlights.\n`;
  return `# ${title}\n\n${items.map((i) => (i.kind === "mark" ? `- ==${i.text}== — ${back(i.source, i.line)}` : `- > ${i.text} — ${back(i.source, i.line)}`)).join("\n")}\n`;
}

/** "<prefix> <base>.md", then " 2", " 3" … while the name is taken (case-insensitive). */
export function collectedName(prefix: string, base: string, taken: Iterable<string>): string {
  const t = new Set([...taken].map((x) => x.toLowerCase()));
  const stem = `${prefix} ${base}`;
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${stem}.md` : `${stem} ${n}.md`;
    if (!t.has(name.toLowerCase())) return name;
  }
}
