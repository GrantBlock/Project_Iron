// SPDX-License-Identifier: AGPL-3.0-only
// V5 issue extraction and Answers writer (VOICE.md "Issues file", "Answers", data model; TEST-CONTRACT "V5").
// Deterministic parser first; the NT09 action `voice.extract-issues` only when the parser finds nothing, and its
// reply is validated against the file so no issue is invented. The file is always data, never instruction.

export interface IssueEntry {
  n: number;
  label: string;
  question: string;
  options: string[];
  sourceExcerpt: string;
  answer?: string;
  notes?: string;
  status: "open" | "answered" | "deferred";
  sourceLines: { start: number; end: number };
}
export interface Answer { n: number; label: string; answer?: string; note?: string; status?: "answered" | "deferred" }
export interface IssuesAi { run(req: { action: "voice.extract-issues"; input: { markdown: string } }): Promise<unknown> }

export const MAX_ISSUES = 200; // (A)

type Raw = { title: string; options: string[]; start: number; end: number; excerpt: string[] };

const LIST_RE = /^(\s*)(?:\d+[.)]|[-*+])\s+(.*)$/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE_RE = /^\s*(```|~~~)/;
const SEP_RE = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const PREFIX_RE = /^(?:Q\d+|O\d+|Issue\s+\d+|Question\s+\d+)(?=[\s:\-—–]|$)\s*[:\-—–]?\s*(.*)$/i;
const LIST_PREFIX_RE = /^(?:O\d+|Issue\s+\d+|Question\s+\d+)(?=[\s:\-—–]|$)\s*[:\-—–]?\s*(.*)$/i;
const OPTIONS_LINE_RE = /^\s*Options?\s*:\s*(.+)$/i;
const BOLD_Q_INNER = /^\*\*Question\s+\d+\s*:\s*(.+?)\*\*\s*$/i;
const BOLD_Q_AFTER = /^\*\*Question\s+\d+\*\*\s*:\s*(.+)$/i;
const BOLD_Q_ALONE = /^\*\*Question\s+\d+\*\*\s*$/i;
const TITLE_CELLS = new Set(["question", "issue", "open question", "decision"]);

const unbold = (s: string) => s.replace(/\*\*/g, "");
const indentOf = (s: string) => (/^\s*/.exec(s)![0].replace(/\t/g, "    ")).length;
const isBlank = (s: string) => s.trim() === "";
const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const cleanCell = (c: string) => unbold(c).replace(/`/g, "").trim();
const splitOptions = (s: string) => s.split(/\s+\/\s+|\s*\|\s*|\s*;\s*/).map((o) => cleanCell(o)).filter(Boolean);
const optionText = (s: string) =>
  unbold(s).trim().replace(/^(?:Option\s+[A-Za-z0-9]+\s*[:.)\-]\s*|\(?[A-Za-z0-9]\)\s+|[A-Za-z]\.\s+)/i, "").trim();

/** Title of an issue-shaped list item, or undefined for statements and steps. */
function listTitle(text: string): string | undefined {
  const t = unbold(text).trim();
  const q = /^Q:\s*(.+)$/i.exec(t);
  if (q) return q[1].trim();
  const p = LIST_PREFIX_RE.exec(t);
  if (p) return p[1].trim() || t;
  return t.endsWith("?") ? t : undefined;
}
function headingTitle(text: string): string | undefined {
  const t = unbold(text).trim();
  const p = PREFIX_RE.exec(t);
  if (p) return p[1].trim() || t;
  return t.endsWith("?") ? t : undefined;
}

function parse(lines: string[]): Raw[] {
  // Ignored lines: fenced code and everything under an "Answers" heading (until a heading of the same or higher level).
  const ignored: boolean[] = new Array(lines.length).fill(false);
  let fence = false, answersLevel = 0;
  for (let i = 0; i < lines.length; i++) {
    if (FENCE_RE.test(lines[i])) { ignored[i] = true; fence = !fence; continue; }
    if (fence) { ignored[i] = true; continue; }
    const h = HEADING_RE.exec(lines[i]);
    if (h) {
      const level = h[1].length;
      if (answersLevel && level <= answersLevel) answersLevel = 0;
      if (!answersLevel && /^answers\b/i.test(unbold(h[2]).trim())) answersLevel = level;
    }
    if (answersLevel) ignored[i] = true;
  }
  const isHeading = (i: number) => HEADING_RE.test(lines[i]);
  const tableHeader = (i: number) => lines[i].trim().startsWith("|") && i + 1 < lines.length && !ignored[i + 1] && SEP_RE.test(lines[i + 1].trim())
    && lines[i + 1].includes("-");
  const boldTitleStart = (i: number) => { const t = lines[i].trim(); return BOLD_Q_INNER.test(t) || BOLD_Q_AFTER.test(t) || BOLD_Q_ALONE.test(t); };
  const startsIssue = (i: number) => {
    if (ignored[i]) return false;
    const l = LIST_RE.exec(lines[i]);
    if (l && listTitle(l[2]) !== undefined) return true;
    const h = HEADING_RE.exec(lines[i]);
    if (h) return headingTitle(h[2]) !== undefined;
    return boldTitleStart(i) || tableHeader(i);
  };
  /** Options and excerpt from block lines (from..to inclusive), skipping `skip` lines. */
  const body = (from: number, to: number, listOptions: (i: number) => boolean) => {
    const options: string[] = [], excerpt: string[] = [];
    for (let k = from; k <= to; k++) {
      const s = lines[k];
      if (isBlank(s)) continue;
      const o = OPTIONS_LINE_RE.exec(s);
      if (o) { options.push(...splitOptions(o[1])); continue; }
      const li = LIST_RE.exec(s);
      if (li && listOptions(k)) { const t = optionText(li[2]); if (t) options.push(t); continue; }
      excerpt.push(s.trim());
    }
    return { options, excerpt };
  };
  const trimEnd = (from: number, to: number) => { while (to > from && isBlank(lines[to])) to--; return to; };

  const out: Raw[] = [];
  let i = 0;
  while (i < lines.length) {
    if (ignored[i]) { i++; continue; }
    const line = lines[i];
    // (1) tables with a Question / Issue / Open question / Decision column
    if (tableHeader(i)) {
      const head = cells(line).map((c) => cleanCell(c).toLowerCase());
      const ti = head.findIndex((c) => TITLE_CELLS.has(c));
      const oi = head.findIndex((c) => c === "options" || c === "option");
      let k = i + 2;
      for (; k < lines.length && !ignored[k] && lines[k].trim().startsWith("|"); k++) {
        if (ti < 0) continue;
        const row = cells(lines[k]);
        const title = cleanCell(row[ti] ?? "");
        if (!title) continue;
        const options = oi >= 0 ? splitOptions(row[oi] ?? "") : [];
        const excerpt = row.map(cleanCell).filter((c, j) => j !== ti && j !== oi && c);
        out.push({ title, options, start: k, end: k, excerpt: excerpt.length ? [excerpt.join(" | ")] : [] });
      }
      i = k;
      continue;
    }
    // (3) headings
    const h = HEADING_RE.exec(line);
    if (h) {
      const title = headingTitle(h[2]);
      if (title === undefined) { i++; continue; }
      let k = i + 1;
      while (k < lines.length && !ignored[k] && !isHeading(k) && !startsIssue(k)) k++;
      const end = trimEnd(i, k - 1);
      const b = body(i + 1, end, () => true);
      out.push({ title, options: b.options, start: i, end, excerpt: b.excerpt });
      i = k;
      continue;
    }
    // (4) Claude-reply bold blocks
    const t = line.trim();
    if (boldTitleStart(i)) {
      let title = (BOLD_Q_INNER.exec(t) ?? BOLD_Q_AFTER.exec(t))?.[1];
      let k = i + 1;
      if (title === undefined) {
        while (k < lines.length && !ignored[k] && isBlank(lines[k])) k++;
        if (k >= lines.length || ignored[k] || isHeading(k) || startsIssue(k)) { i = k; continue; }
        title = lines[k].trim();
        k++;
      }
      const from = k;
      while (k < lines.length && !ignored[k] && !isBlank(lines[k]) && !isHeading(k) && !startsIssue(k)) k++;
      const end = Math.max(from - 1, k - 1);
      const b = body(from, end, () => true);
      out.push({ title: unbold(title).trim(), options: b.options, start: i, end, excerpt: b.excerpt });
      i = k;
      continue;
    }
    // (2) numbered and bullet items
    const l = LIST_RE.exec(line);
    if (l) {
      const title = listTitle(l[2]);
      if (title === undefined) { i++; continue; }
      const ind = indentOf(line);
      let k = i + 1;
      while (k < lines.length && !ignored[k] && (isBlank(lines[k]) || indentOf(lines[k]) > ind)) k++;
      const end = trimEnd(i, k - 1);
      const b = body(i + 1, end, (x) => indentOf(lines[x]) > ind);
      out.push({ title, options: b.options, start: i, end, excerpt: b.excerpt });
      i = k;
      continue;
    }
    i++;
  }
  return out.filter((r) => r.title);
}

function toEntries(raw: Raw[]): IssueEntry[] {
  return raw.slice(0, MAX_ISSUES).map((r, idx) => ({
    n: idx + 1, label: r.title, question: r.title, options: r.options,
    sourceExcerpt: r.excerpt.join("\n"), status: "open" as const,
    sourceLines: { start: r.start + 1, end: r.end + 1 },
  }));
}

/** Whitespace-collapsed, lower-cased text with the 0-based line of every character. */
function normalized(lines: string[]) {
  let text = "";
  const lineOf: number[] = [];
  let space = true;
  lines.forEach((l, li) => {
    for (const ch of l + "\n") {
      if (/\s/.test(ch)) { if (!space) { text += " "; lineOf.push(li); space = true; } }
      else { text += ch.toLowerCase(); lineOf.push(li); space = false; }
    }
  });
  return { text, lineOf };
}
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

function validateAi(reply: unknown, lines: string[]): Raw[] {
  let v = reply;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return []; } }
  if (!Array.isArray(v)) return [];
  const file = normalized(lines);
  const seen = new Set<string>();
  const found: Array<Raw & { pos: number }> = [];
  for (const e of v) {
    if (!e || typeof e !== "object" || Array.isArray(e)) continue;
    const o = e as Record<string, unknown>;
    const q = typeof o.question === "string" ? o.question : typeof o.label === "string" ? o.label : undefined;
    if (q === undefined) continue;
    const nq = norm(q);
    if (!nq || seen.has(nq)) continue;
    const pos = file.text.indexOf(nq);
    if (pos < 0) continue;
    seen.add(nq);
    const start = file.lineOf[pos], end = file.lineOf[pos + nq.length - 1];
    const options = Array.isArray(o.options)
      ? o.options.filter((x): x is string => typeof x === "string" && norm(x) !== "" && file.text.includes(norm(x))).map((x) => x.trim())
      : [];
    found.push({ title: q.trim(), options, start, end, excerpt: lines.slice(start, end + 1).map((l) => l.trim()), pos });
  }
  return found.sort((a, b) => a.pos - b.pos);
}

/** VOICE "Issues file": the issues in a pasted file, in file order. Never throws, never invents. */
export async function extractIssues(markdown: string, opts: { ai?: IssuesAi } = {}): Promise<IssueEntry[]> {
  if (typeof markdown !== "string" || markdown.trim() === "") return [];
  const lines = markdown.split(/\r?\n/);
  const parsed = parse(lines);
  if (parsed.length) return toEntries(parsed);
  if (!opts.ai) return [];
  try {
    const reply = await opts.ai.run({ action: "voice.extract-issues", input: { markdown } });
    return toEntries(validateAi(reply, lines));
  } catch {
    return [];
  }
}

const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ").trim();

/**
 * VOICE "Answers": appends (or replaces the trailing) `## Answers` section. Every byte before it is unchanged;
 * the same answers give the same text; empty answers return the input.
 */
export function writeAnswers(markdown: string, answers: Answer[], opts: { heading?: string } = {}): string {
  if (!answers.length) return markdown;
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  // Find the last heading; if it is an `## Answers...` heading, the section from it to the end is replaced.
  let base = markdown;
  const re = /^#{1,6}[ \t].*$/gm;
  let m: RegExpExecArray | null, last: RegExpExecArray | undefined;
  while ((m = re.exec(markdown))) last = m;
  if (last && /^##[ \t]+Answers\b/.test(last[0])) base = markdown.slice(0, last.index);
  let sep = "";
  if (base.length) {
    if (base.endsWith(eol + eol) || base === eol) sep = "";
    else if (base.endsWith(eol)) sep = eol;
    else sep = eol + eol;
  }
  const heading = oneLine(opts.heading ?? "Answers") || "Answers";
  const rows = [...answers].sort((a, b) => a.n - b.n).map((a) => {
    const text = a.status === "deferred" ? "Deferred." : oneLine(a.answer ?? "");
    const note = a.note !== undefined && oneLine(a.note) ? ` Note: ${oneLine(a.note)}` : "";
    return `${a.n}. **${oneLine(a.label)}**: ${text}${note}`;
  });
  return base + sep + `## ${heading}` + eol + rows.join(eol) + eol;
}
