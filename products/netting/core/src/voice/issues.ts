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
/** r2 B3 (A): largest file `extractIssues` accepts (bytes), and the largest `input.markdown` sent to the AI. */
export const MAX_BYTES = 1_048_576;
export const MAX_AI_BYTES = 65_536;

export class TooLargeError extends Error {
  code = "too_large" as const;
  constructor(bytes: number) { super(`File is ${bytes} bytes; the limit is ${MAX_BYTES}`); }
}

/** `id` is the file's own short id (Q3, O2, #4, G1, Question 2); the label falls back to `Issue N`. */
type Raw = { id?: string; title: string; options: string[]; start: number; end: number; excerpt: string[] };

const LIST_RE = /^(\s*)(?:\d+[.)]|[-*+])\s+(.*)$/;

/**
 * r2 B1: ATX heading by hand (linear; no regex around a lazy group). At most 3 leading spaces, 1-6 `#`, then a
 * space or tab (or end); a closing run of `#` after whitespace and trailing whitespace are not part of the text.
 */
export function headingOf(line: string): { level: number; text: string } | undefined {
  let i = 0;
  while (i < line.length && line[i] === " ") i++;
  if (i > 3) return undefined;
  let j = i;
  while (j < line.length && line[j] === "#") j++;
  const level = j - i;
  if (level < 1 || level > 6) return undefined;
  if (j < line.length && line[j] !== " " && line[j] !== "\t" && line[j] !== "\r") return undefined;
  let t = line.slice(j).trim();
  let k = t.length;
  while (k > 0 && t[k - 1] === "#") k--;
  if (k === 0) t = "";
  else if (k < t.length && (t[k - 1] === " " || t[k - 1] === "\t")) t = t.slice(0, k).trimEnd();
  return { level, text: t };
}

/** Fenced code tracking (``` or ~~~, 3+ markers, up to 3 spaces of indent; closed by the same char, as long or longer). */
export function fenceTracker() {
  let open: { ch: string; len: number } | undefined;
  return {
    /** Feeds one line; true when the line is a fence marker or inside a fence. */
    step(line: string): boolean {
      let i = 0;
      while (i < line.length && line[i] === " ") i++;
      const ch = line[i];
      let len = 0;
      if (i <= 3 && (ch === "`" || ch === "~")) while (line[i + len] === ch) len++;
      if (len >= 3) {
        if (!open) { open = { ch, len }; return true; }
        if (ch === open.ch && len >= open.len && line.slice(i + len).trim() === "") { open = undefined; return true; }
      }
      return open !== undefined;
    },
    get open() { return open; },
  };
}
const SEP_RE = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const PREFIX_RE = /^(Q\d+|O\d+|N\d+|#\d+|Issue[ \t]+\d+|Question[ \t]+\d+)(?=[\s:\-—–]|$)[ \t]*[:\-—–]?(.*)$/i;
const LIST_PREFIX_RE = /^(O\d+|Issue[ \t]+\d+|Question[ \t]+\d+)(?=[\s:\-—–]|$)[ \t]*[:\-—–]?(.*)$/i;
const OPTIONS_LINE_RE = /^\s*Options?\s*:\s*(.+)$/i;
// Lines are trimmed before these run, so no trailing-whitespace quantifier is needed.
const BOLD_Q_INNER = /^\*\*(Question[ \t]+\d+)[ \t]*:(.+)\*\*$/i;
const BOLD_Q_AFTER = /^\*\*(Question[ \t]+\d+)\*\*[ \t]*:(.+)$/i;
const BOLD_Q_ALONE = /^\*\*(Question[ \t]+\d+)\*\*$/i;
const TITLE_CELLS = new Set(["question", "issue", "open question", "decision"]);

const unbold = (s: string) => s.replace(/\*\*/g, "");
const indentOf = (s: string) => (/^\s*/.exec(s)![0].replace(/\t/g, "    ")).length;
const isBlank = (s: string) => s.trim() === "";
const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const cleanCell = (c: string) => unbold(c).replace(/`/g, "").trim();
// Split on `|`, `;` and ` / ` with single-character patterns only (linear on long runs of spaces).
const splitOptions = (s: string) =>
  s.split(/[|;]/).flatMap((p) => p.split(/\s\/\s/)).map((o) => cleanCell(o)).filter(Boolean);
const idOf = (s: string) => s.replace(/[ \t]+/g, " ");
const optionText = (s: string) =>
  unbold(s).trim().replace(/^(?:Option\s+[A-Za-z0-9]+\s*[:.)\-]\s*|\(?[A-Za-z0-9]\)\s+|[A-Za-z]\.\s+)/i, "").trim();

type Titled = { title: string; id?: string };
/** Title of an issue-shaped list item, or undefined for statements and steps. */
function listTitle(text: string): Titled | undefined {
  const t = unbold(text).trim();
  if (/^Q:/i.test(t) && t.slice(2).trim()) return { title: t.slice(2).trim() };
  const p = LIST_PREFIX_RE.exec(t);
  if (p) return { title: p[2].trim() || t, id: idOf(p[1]) };
  return t.endsWith("?") ? { title: t } : undefined;
}
function headingTitle(text: string): Titled | undefined {
  const t = unbold(text).trim();
  const p = PREFIX_RE.exec(t);
  if (p) return { title: p[2].trim() || t, id: idOf(p[1]) };
  return t.endsWith("?") ? { title: t } : undefined;
}

function parse(lines: string[]): Raw[] {
  // Ignored lines: fenced code and everything under an "Answers" heading (until a heading of the same or higher level).
  const ignored: boolean[] = new Array(lines.length).fill(false);
  const heads = lines.map(headingOf);
  const fence = fenceTracker();
  let answersLevel = 0;
  for (let i = 0; i < lines.length; i++) {
    if (fence.step(lines[i])) { ignored[i] = true; continue; }
    const h = heads[i];
    if (h) {
      if (answersLevel && h.level <= answersLevel) answersLevel = 0;
      if (!answersLevel && isAnswersHeading(h.text)) answersLevel = h.level;
    }
    if (answersLevel) ignored[i] = true;
  }
  const isHeading = (i: number) => heads[i] !== undefined;
  const tableHeader = (i: number) => lines[i].trim().startsWith("|") && i + 1 < lines.length && !ignored[i + 1] && SEP_RE.test(lines[i + 1].trim())
    && lines[i + 1].includes("-");
  const boldTitleStart = (i: number) => { const t = lines[i].trim(); return BOLD_Q_INNER.test(t) || BOLD_Q_AFTER.test(t) || BOLD_Q_ALONE.test(t); };
  const startsIssue = (i: number) => {
    if (ignored[i]) return false;
    const l = LIST_RE.exec(lines[i]);
    if (l && listTitle(l[2]) !== undefined) return true;
    const h = heads[i];
    if (h) return headingTitle(h.text) !== undefined;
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
      const ii = head.findIndex((c) => c === "id" || c === "#");
      let k = i + 2;
      for (; k < lines.length && !ignored[k] && lines[k].trim().startsWith("|"); k++) {
        if (ti < 0) continue;
        const row = cells(lines[k]);
        const title = cleanCell(row[ti] ?? "");
        if (!title) continue;
        const options = oi >= 0 ? splitOptions(row[oi] ?? "") : [];
        const excerpt = row.map(cleanCell).filter((c, j) => j !== ti && j !== oi && j !== ii && c);
        const rawId = ii >= 0 ? cleanCell(row[ii] ?? "") : "";
        const id = rawId ? (head[ii] === "#" && !rawId.startsWith("#") ? "#" + rawId : rawId) : undefined;
        out.push({ title, id, options, start: k, end: k, excerpt: excerpt.length ? [excerpt.join(" | ")] : [] });
      }
      i = k;
      continue;
    }
    // (3) headings
    const h = heads[i];
    if (h) {
      const ht = headingTitle(h.text);
      if (ht === undefined) { i++; continue; }
      let k = i + 1;
      while (k < lines.length && !ignored[k] && !isHeading(k) && !startsIssue(k)) k++;
      const end = trimEnd(i, k - 1);
      const b = body(i + 1, end, () => true);
      out.push({ ...ht, options: b.options, start: i, end, excerpt: b.excerpt });
      i = k;
      continue;
    }
    // (4) Claude-reply bold blocks
    const t = line.trim();
    if (boldTitleStart(i)) {
      const bm = BOLD_Q_INNER.exec(t) ?? BOLD_Q_AFTER.exec(t);
      const id = idOf((bm ?? BOLD_Q_ALONE.exec(t))![1]);
      let title = bm?.[2];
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
      out.push({ title: unbold(title).trim(), id, options: b.options, start: i, end, excerpt: b.excerpt });
      i = k;
      continue;
    }
    // (2) numbered and bullet items
    const l = LIST_RE.exec(line);
    if (l) {
      const lt = listTitle(l[2]);
      if (lt === undefined) { i++; continue; }
      const ind = indentOf(line);
      let k = i + 1;
      while (k < lines.length && !ignored[k] && (isBlank(lines[k]) || indentOf(lines[k]) > ind)) k++;
      const end = trimEnd(i, k - 1);
      const b = body(i + 1, end, (x) => indentOf(lines[x]) > ind);
      out.push({ ...lt, options: b.options, start: i, end, excerpt: b.excerpt });
      i = k;
      continue;
    }
    i++;
  }
  return out.filter((r) => r.title);
}

function toEntries(raw: Raw[]): IssueEntry[] {
  return raw.slice(0, MAX_ISSUES).map((r, idx) => ({
    n: idx + 1, label: r.id ?? `Issue ${idx + 1}`, question: r.title, options: r.options,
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

/** A heading that starts an Answers section (any level), as the parser and the writer both see it. */
function isAnswersHeading(text: string) { return /^answers\b/i.test(unbold(text).trim()); }

/** The longest prefix of `s` that is at most `max` UTF-8 bytes. */
function bytePrefix(s: string, max: number): string {
  if (Buffer.byteLength(s) <= max) return s;
  let lo = 0, hi = Math.min(s.length, max);
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (Buffer.byteLength(s.slice(0, mid)) <= max) lo = mid; else hi = mid - 1; }
  return s.slice(0, lo);
}

/**
 * VOICE "Issues file": the issues in a pasted file, in file order. Never invents. Rejects (code `too_large`) a file
 * over MAX_BYTES; otherwise never throws. The AI sees at most MAX_AI_BYTES (a prefix of the file).
 */
export async function extractIssues(markdown: string, opts: { ai?: IssuesAi } = {}): Promise<IssueEntry[]> {
  if (typeof markdown !== "string") return [];
  const bytes = Buffer.byteLength(markdown);
  if (bytes > MAX_BYTES) throw new TooLargeError(bytes);
  if (markdown.trim() === "") return [];
  const parsed = parse(markdown.split(/\r?\n/));
  if (parsed.length) return toEntries(parsed);
  if (!opts.ai) return [];
  try {
    const seen = bytePrefix(markdown, MAX_AI_BYTES);
    const reply = await opts.ai.run({ action: "voice.extract-issues", input: { markdown: seen } });
    return toEntries(validateAi(reply, seen.split(/\r?\n/)));
  } catch {
    return [];
  }
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

/**
 * VOICE "Answers": appends an `## Answers` section, or replaces the trailing one. Every byte before it is unchanged;
 * the same answers give the same text; empty answers return the input; one line per `n` (the last one wins).
 * "Trailing" means: the last heading outside code is an Answers heading (any level) and no code fence follows it.
 * Replacing drops everything after that heading, user text included (by design). Headings inside fenced or
 * indented code are never taken for the section.
 */
export function writeAnswers(markdown: string, answers: Answer[], opts: { heading?: string } = {}): string {
  if (!answers.length) return markdown;
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const fence = fenceTracker();
  let offset = 0, lastHead: { at: number; answers: boolean } | undefined, fenceAfter = false;
  for (const raw of markdown.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (fence.step(line)) { fenceAfter = true; }
    else {
      const h = headingOf(line);
      if (h) { lastHead = { at: offset, answers: isAnswersHeading(h.text) }; fenceAfter = false; }
    }
    offset += raw.length + 1;
  }
  let base = markdown;
  if (lastHead?.answers && !fenceAfter && !fence.open) base = markdown.slice(0, lastHead.at);
  let sep = "";
  if (base.length && !base.endsWith(eol + eol) && base !== eol) sep = base.endsWith(eol) ? eol : eol + eol;
  // An unclosed fence would swallow the new section: close it first (the original stays a byte-exact prefix).
  const open = fence.open;
  if (open && base === markdown) sep = (base.endsWith(eol) ? "" : eol) + open.ch.repeat(open.len) + eol + eol;
  const heading = oneLine(opts.heading ?? "Answers") || "Answers";
  const byN = new Map<number, Answer>();
  for (const a of answers) byN.set(a.n, a);
  const rows = [...byN.values()].sort((a, b) => a.n - b.n).map((a) => {
    const text = a.status === "deferred" ? "Deferred." : oneLine(a.answer ?? "");
    const note = a.note !== undefined && oneLine(a.note) ? ` Note: ${oneLine(a.note)}` : "";
    return `${a.n}. **${oneLine(a.label)}**: ${text}${note}`;
  });
  return base + sep + `## ${heading}` + eol + rows.join(eol) + eol;
}
