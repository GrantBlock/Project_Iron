// SPDX-License-Identifier: AGPL-3.0-only
// T3: the conflict window's Merge for text and Markdown files (ISSUES 4, A): a three-way line merge (diff3). Changes on one
// side win, identical changes are kept once, changes in different places both stay, and overlapping (or same-place,
// different) changes become a conflict block with git-style markers for the user to fix in Collide. Line endings and a
// missing final newline are kept. test/T3-CONTRACT.md section 11.

export interface MergeResult {
  text: string;
  conflicts: number;
  clean: boolean;
}

/** Lines with their own terminator ("\n" or "\r\n"); the last one may have none. */
function splitLines(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") {
      out.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

/** A changed region: base lines [bStart, bEnd) became side lines [sStart, sEnd). */
interface Hunk {
  bStart: number;
  bEnd: number;
  sStart: number;
  sEnd: number;
}

/** Above this many cells the middle part is treated as one change instead of running the quadratic LCS. */
const LCS_CELLS_MAX = 4_000_000;

/** The changed regions of `side` against `base` (an LCS line diff, common prefix and suffix trimmed first). */
function diff(base: string[], side: string[]): Hunk[] {
  let pre = 0;
  while (pre < base.length && pre < side.length && base[pre] === side[pre]) pre++;
  let suf = 0;
  while (suf < base.length - pre && suf < side.length - pre && base[base.length - 1 - suf] === side[side.length - 1 - suf]) suf++;
  const a = base.slice(pre, base.length - suf);
  const b = side.slice(pre, side.length - suf);
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  if (n === 0 || m === 0 || n * m > LCS_CELLS_MAX) return [{ bStart: pre, bEnd: pre + n, sStart: pre, sEnd: pre + m }];
  // lcs[i][j] = LCS length of a[i..] and b[j..]
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
    }
  }
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  let open: Hunk | null = null;
  const close = () => {
    if (open) hunks.push({ ...open, bEnd: pre + i, sEnd: pre + j });
    open = null;
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      close();
      i++;
      j++;
      continue;
    }
    if (!open) open = { bStart: pre + i, bEnd: 0, sStart: pre + j, sEnd: 0 };
    if (j >= m || (i < n && lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!)) i++;
    else j++;
  }
  close();
  return hunks;
}

/** The side's lines for base region [rs, re), given its hunks inside that region (in order). */
function sideRegion(base: string[], side: string[], hunks: Hunk[], rs: number, re: number): string[] {
  const out: string[] = [];
  let pos = rs;
  for (const h of hunks) {
    out.push(...base.slice(pos, h.bStart), ...side.slice(h.sStart, h.sEnd));
    pos = h.bEnd;
  }
  out.push(...base.slice(pos, re));
  return out;
}

const sameLines = (x: string[], y: string[]) => x.length === y.length && x.every((l, i) => l === y[i]);

export function merge3(base: string, mine: string, theirs: string, labels: { mine?: string; theirs?: string } = {}): MergeResult {
  const eol = [base, mine, theirs].some((t) => t.includes("\r\n")) ? "\r\n" : "\n";
  const B = splitLines(base);
  const M = splitLines(mine);
  const T = splitLines(theirs);
  const tagged = [...diff(B, M).map((h) => ({ h, side: 0 as const })), ...diff(B, T).map((h) => ({ h, side: 1 as const }))].sort(
    (x, y) => x.h.bStart - y.h.bStart || x.side - y.side,
  );
  const out: string[] = [];
  let conflicts = 0;
  let pos = 0;
  const withEol = (l: string) => (l.endsWith("\n") ? l : l + eol);
  let k = 0;
  while (k < tagged.length) {
    const rs = tagged[k]!.h.bStart;
    let re = tagged[k]!.h.bEnd;
    const group = [tagged[k]!];
    k++;
    while (k < tagged.length && tagged[k]!.h.bStart <= re) {
      re = Math.max(re, tagged[k]!.h.bEnd);
      group.push(tagged[k]!);
      k++;
    }
    out.push(...B.slice(pos, rs));
    const mineHunks = group.filter((g) => g.side === 0).map((g) => g.h);
    const theirHunks = group.filter((g) => g.side === 1).map((g) => g.h);
    const m = sideRegion(B, M, mineHunks, rs, re);
    const t = sideRegion(B, T, theirHunks, rs, re);
    if (theirHunks.length === 0) out.push(...m);
    else if (mineHunks.length === 0 || sameLines(m, t)) out.push(...t);
    else {
      conflicts++;
      out.push(`<<<<<<< ${labels.mine ?? "mine"}${eol}`, ...m.map(withEol), `=======${eol}`, ...t.map(withEol), `>>>>>>> ${labels.theirs ?? "theirs"}${eol}`);
    }
    pos = re;
  }
  out.push(...B.slice(pos));
  return { text: out.join(""), conflicts, clean: conflicts === 0 };
}

/** Extensions Merge treats as text (case-insensitive). */
export const TEXT_EXTENSIONS: readonly string[] = ["md", "markdown", "txt", "json", "ts", "tsx", "js", "jsx", "mjs", "cjs", "csv", "tsv", "html", "htm", "css", "yml", "yaml", "xml", "log", "ini", "toml", "svg"];

export const extensionOf = (name: string): string => {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
};

/** True when the bytes have no NUL and are valid UTF-8. */
export function isTextBytes(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export function canMerge(name: string, bytes: Uint8Array): { ok: true } | { ok: false; reason: string } {
  if (!TEXT_EXTENSIONS.includes(extensionOf(name))) return { ok: false, reason: "Merge works on text and Markdown files only; this is a binary file." };
  if (!isTextBytes(bytes)) return { ok: false, reason: "This file holds binary data (not plain UTF-8 text), so it cannot be merged line by line." };
  return { ok: true };
}

/** A line diff of `a` (mine) against `b` (theirs) for the conflict window: "=" both, "-" only in mine, "+" only in theirs. */
export function lineDiff(a: string, b: string): { op: "=" | "-" | "+"; text: string }[] {
  const A = splitLines(a);
  const B = splitLines(b);
  const out: { op: "=" | "-" | "+"; text: string }[] = [];
  const strip = (l: string) => l.replace(/\r?\n$/, "");
  let pos = 0;
  for (const h of diff(A, B)) {
    for (let i = pos; i < h.bStart; i++) out.push({ op: "=", text: strip(A[i]!) });
    for (let i = h.bStart; i < h.bEnd; i++) out.push({ op: "-", text: strip(A[i]!) });
    for (let j = h.sStart; j < h.sEnd; j++) out.push({ op: "+", text: strip(B[j]!) });
    pos = h.bEnd;
  }
  for (let i = pos; i < A.length; i++) out.push({ op: "=", text: strip(A[i]!) });
  return out;
}
