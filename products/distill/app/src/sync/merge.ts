// SPDX-License-Identifier: AGPL-3.0-only
// T8: the three-way merge behind the conflict window's Merge… step (test/T8-CONTRACT.md "src/sync/merge.ts").
// PLAN.md allows `diff-match-patch` or `node-diff3`; Run 1 uses this small in-house line diff3 instead (no new dependency,
// ISSUES row): a Myers line diff of each side against the base, hunks of the two sides grouped where they touch (share a
// base line or meet with no unchanged line between: an overlap, Planner choice b), everything else applied. Lines keep their own endings, so CRLF
// text stays CRLF and a missing final newline stays as the winning side had it. The front matter's `updated` line is
// never a change: the later value wins before the diff (A).
export type MergePick = "mine" | "theirs" | "both";
export type MergeSegment = { kind: "text"; text: string } | { kind: "overlap"; index: number; base: string; mine: string; theirs: string };
export interface MergeResult {
  segments: MergeSegment[];
  overlaps: number;
  nonOverlapping: number;
  text(picks?: MergePick[]): string;
}

/** Lines with their endings ("a\r\n", "b\n", a last "c" without one). */
export function splitLines(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const n = s.indexOf("\n", i);
    if (n < 0) {
      out.push(s.slice(i));
      break;
    }
    out.push(s.slice(i, n + 1));
    i = n + 1;
  }
  return out;
}

/** A changed run: base lines [b0, b1) became side lines [s0, s1). */
interface Hunk { b0: number; b1: number; s0: number; s1: number; side: "mine" | "theirs" }

/** Myers' O(ND) diff of two line arrays: the changed runs of `b` against `a`. */
export function diffLines(a: string[], b: string[], side: "mine" | "theirs" = "mine"): Hunk[] {
  const ids = new Map<string, number>();
  const id = (l: string) => {
    let v = ids.get(l);
    if (v === undefined) ids.set(l, (v = ids.size));
    return v;
  };
  const A = a.map(id);
  const B = b.map(id);
  // Trim the common head and tail: most conflicts change a few lines of a long note.
  let head = 0;
  while (head < A.length && head < B.length && A[head] === B[head]) head++;
  let tail = 0;
  while (tail < A.length - head && tail < B.length - head && A[A.length - 1 - tail] === B[B.length - 1 - tail]) tail++;
  const x = A.slice(head, A.length - tail);
  const y = B.slice(head, B.length - tail);
  const n = x.length;
  const m = y.length;
  const matches: [number, number][] = [];
  if (n && m) {
    const max = n + m;
    const off = max;
    let v = new Int32Array(2 * max + 2);
    const trace: Int32Array[] = [];
    let done = false;
    for (let d = 0; d <= max && !done; d++) {
      trace.push(v.slice());
      const nv = v.slice();
      for (let k = -d; k <= d; k += 2) {
        let xi = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
        let yi = xi - k;
        while (xi < n && yi < m && x[xi] === y[yi]) {
          xi++;
          yi++;
        }
        nv[off + k] = xi;
        if (xi >= n && yi >= m) {
          done = true;
          break;
        }
      }
      v = nv;
    }
    // Walk back through the trace to collect the diagonal (matching) moves.
    let xi = n;
    let yi = m;
    for (let d = trace.length - 1; d >= 0 && (xi > 0 || yi > 0); d--) {
      const tv = trace[d];
      const k = xi - yi;
      const down = k === -d || (k !== d && tv[off + k - 1] < tv[off + k + 1]);
      const pk = down ? k + 1 : k - 1;
      const px = tv[off + pk];
      const py = px - pk;
      while (xi > px && yi > py && xi > 0 && yi > 0 && x[xi - 1] === y[yi - 1]) {
        matches.push([xi - 1, yi - 1]);
        xi--;
        yi--;
      }
      if (d > 0) {
        xi = px;
        yi = py;
      } else {
        while (xi > 0 && yi > 0) {
          matches.push([xi - 1, yi - 1]);
          xi--;
          yi--;
        }
      }
    }
    matches.reverse();
  }
  const hunks: Hunk[] = [];
  let pa = 0;
  let pb = 0;
  for (const [i, j] of [...matches, [n, m] as [number, number]]) {
    if (i > pa || j > pb) hunks.push({ b0: pa + head, b1: i + head, s0: pb + head, s1: j + head, side });
    pa = i + 1;
    pb = j + 1;
  }
  return hunks;
}

const FM_OPEN = /^---[ \t]*\r?\n/;
/** The `updated:` line of a note's front matter: its offsets and value, or null. */
function updatedLine(text: string): { start: number; end: number; value: string } | null {
  if (!FM_OPEN.test(text)) return null;
  const lines = splitLines(text);
  let pos = lines[0].length;
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^(---|\.\.\.)[ \t]*\r?\n?$/.test(l)) return null;
    const m = /^updated:[ \t]*(.*?)[ \t]*(\r?\n)?$/.exec(l);
    if (m) return { start: pos, end: pos + l.length - (m[2]?.length ?? 0), value: m[1] };
    pos += l.length;
  }
  return null;
}
const withUpdated = (text: string, value: string): string => {
  const u = updatedLine(text);
  return u ? text.slice(0, u.start) + `updated: ${value}` + text.slice(u.end) : text;
};

export function merge3(base: string | null, mine: string, theirs: string): MergeResult {
  if (base !== null) {
    // `updated` (A): only one side moved it => that side's; both => the later (ISO text compares in time order).
    const [bu, mu, tu] = [updatedLine(base)?.value, updatedLine(mine)?.value, updatedLine(theirs)?.value];
    if (mu !== undefined || tu !== undefined) {
      const mc = mu !== undefined && mu !== bu;
      const tc = tu !== undefined && tu !== bu;
      const value = mc && tc ? (mu! > tu! ? mu! : tu!) : mc ? mu! : tc ? tu! : (bu ?? mu ?? tu)!;
      base = withUpdated(base, value);
      mine = withUpdated(mine, value);
      theirs = withUpdated(theirs, value);
    }
  }
  const segments: MergeSegment[] = [];
  let overlaps = 0;
  let nonOverlapping = 0;
  const pushText = (t: string) => {
    if (!t) return;
    const last = segments[segments.length - 1];
    if (last && last.kind === "text") last.text += t;
    else segments.push({ kind: "text", text: t });
  };
  const M = splitLines(mine);
  const T = splitLines(theirs);

  if (base === null) {
    // Two-way: what both have is kept, every difference is asked.
    let p = 0;
    for (const h of diffLines(M, T, "theirs")) {
      pushText(M.slice(p, h.b0).join(""));
      segments.push({ kind: "overlap", index: overlaps++, base: "", mine: M.slice(h.b0, h.b1).join(""), theirs: T.slice(h.s0, h.s1).join("") });
      p = h.b1;
    }
    pushText(M.slice(p).join(""));
  } else {
    const B = splitLines(base);
    const mh = diffLines(B, M, "mine");
    const th = diffLines(B, T, "theirs");
    const all = [...mh, ...th].sort((a, b) => a.b0 - b.b0 || a.b1 - b.b1);
    // Planner (A), choice (b): hunks that share a base line or merely touch overlap: edits on neighbouring lines, an insert
    // at the start or end of the other side's change, two inserts at one point. One unchanged base line keeps them apart.
    const touches = (a: Hunk, b: Hunk) => a.b0 <= b.b1 && b.b0 <= a.b1;
    // Clusters: hunks joined (transitively) where hunks of the two sides touch.
    const clusters: Hunk[][] = [];
    for (const h of all) {
      const c = clusters[clusters.length - 1];
      if (c && c.some((o) => o.side !== h.side && touches(o, h))) c.push(h);
      else clusters.push([h]);
    }
    const sideText = (lines: string[], hunks: Hunk[], inC: Hunk[], lo: number, hi: number): string => {
      if (inC.length) {
        const first = inC[0];
        const last = inC[inC.length - 1];
        return lines.slice(first.s0 - (first.b0 - lo), last.s1 + (hi - last.b1)).join("");
      }
      let delta = 0;
      for (const h of hunks) if (h.b1 <= lo) delta += h.s1 - h.s0 - (h.b1 - h.b0);
      return lines.slice(lo + delta, hi + delta).join("");
    };
    let p = 0;
    for (const c of clusters) {
      const lo = Math.min(...c.map((h) => h.b0));
      const hi = Math.max(...c.map((h) => h.b1));
      pushText(B.slice(p, lo).join(""));
      const cm = c.filter((h) => h.side === "mine");
      const ct = c.filter((h) => h.side === "theirs");
      const m = sideText(M, mh, cm, lo, hi);
      const t = sideText(T, th, ct, lo, hi);
      if (!cm.length || !ct.length) {
        nonOverlapping += c.length;
        pushText(cm.length ? m : t);
      } else if (m === t) {
        nonOverlapping++; // the identical change on both sides: applied once, no overlap
        pushText(m);
      } else {
        segments.push({ kind: "overlap", index: overlaps++, base: B.slice(lo, hi).join(""), mine: m, theirs: t });
      }
      p = hi;
    }
    pushText(B.slice(p).join(""));
  }

  const eolIn = /\r\n/.test(mine + theirs) ? "\r\n" : "\n";
  return {
    segments,
    overlaps,
    nonOverlapping,
    text(picks = []) {
      return segments
        .map((s) => {
          if (s.kind === "text") return s.text;
          const pick = picks[s.index] ?? "theirs";
          if (pick === "mine") return s.mine;
          if (pick === "theirs") return s.theirs;
          // "both": mine's lines, then theirs'; a last line of mine without its line end gets one.
          return s.mine && s.theirs && !s.mine.endsWith("\n") ? s.mine + eolIn + s.theirs : s.mine + s.theirs;
        })
        .join("");
    },
  };
}
