// SPDX-License-Identifier: AGPL-3.0-only
// Copied unchanged from products/jolt/clip-filter/src/extra.ts (@netting/clip-filter), licensed Apache-2.0 (http://www.apache.org/licenses/LICENSE-2.0); used in core under AGPL-3.0-only, notice kept (A). Edit there first.
// User-supplied extra patterns (settings.extraPatterns), bounded (A). JavaScript regular expressions cannot be
// interrupted, so a pattern is checked before it runs and refused if it could backtrack badly; a refused pattern is
// treated like an invalid one and skipped, never thrown. Extra patterns are the user's responsibility.

/** Extra patterns only look at this many characters from the start of the clip (A). */
export const EXTRA_SCAN_CHARS = 4096;
/** Patterns longer than this are skipped (A). */
export const EXTRA_MAX_PATTERN_LENGTH = 256;
/** Upper bound on the backtracking work a pattern may imply on a full-length scan (A). */
const WORK_BUDGET = 1e8;

interface Frame {
  hasQuantifier: boolean;
  hasAlternation: boolean;
}

const BOUNDED = /^\{(\d+)(?:(,)(\d*))?\}/;

/**
 * True if `source` is safe to run on EXTRA_SCAN_CHARS characters. Refused:
 * - backreferences (`\1`…`\9`, `\k<name>`);
 * - a quantified group that contains a quantifier or an alternation, such as `(a+)+` or `(a|aa)*`;
 * - patterns whose quantifiers multiply to more work than WORK_BUDGET (each unbounded quantifier counts as the scan
 *   length, a bounded one as its maximum plus one; the scan itself starts at every position). In practice this allows
 *   one unbounded quantifier (`*`, `+`, `{n,}`) plus small bounded ones.
 */
export function isSafePattern(source: string): boolean {
  const stack: Frame[] = [{ hasQuantifier: false, hasAlternation: false }];
  let work = EXTRA_SCAN_CHARS;
  let i = 0;
  const n = source.length;

  /** Reads a quantifier at `i`, if any; returns its factor (0 = none) and moves `i` past it. */
  const quantifier = (): number => {
    const c = source[i];
    let factor = 0;
    if (c === "*" || c === "+") {
      factor = EXTRA_SCAN_CHARS;
      i++;
    } else if (c === "?") {
      factor = 2;
      i++;
    } else if (c === "{") {
      const m = BOUNDED.exec(source.slice(i));
      if (!m) return 0; // a literal brace
      factor = m[2] === undefined ? Number(m[1]) + 1 : m[3] === "" ? EXTRA_SCAN_CHARS : Number(m[3]) + 1;
      i += m[0].length;
    } else return 0;
    if (source[i] === "?") i++; // lazy form
    return Math.max(factor, 1);
  };

  const afterAtom = (): boolean => {
    const f = quantifier();
    if (f > 0) {
      stack[stack.length - 1].hasQuantifier = true;
      work *= f;
      if (work > WORK_BUDGET) return false;
    }
    return true;
  };

  while (i < n) {
    const c = source[i];
    if (c === "\\") {
      const next = source[i + 1];
      if (next === undefined) return false;
      if ((next >= "1" && next <= "9") || next === "k") return false; // backreference
      i += 2;
      if (!afterAtom()) return false;
    } else if (c === "[") {
      i++;
      if (source[i] === "^") i++;
      if (source[i] === "]") i++;
      while (i < n && source[i] !== "]") i += source[i] === "\\" ? 2 : 1;
      if (i >= n) return false;
      i++;
      if (!afterAtom()) return false;
    } else if (c === "(") {
      i++;
      if (source[i] === "?") {
        i++;
        if (source[i] === "<" && source[i + 1] !== "=" && source[i + 1] !== "!") {
          while (i < n && source[i] !== ">") i++; // named group
          i++;
        } else if (source[i] === "<") i += 2;
        else i++;
      }
      stack.push({ hasQuantifier: false, hasAlternation: false });
    } else if (c === ")") {
      if (stack.length < 2) return false;
      const group = stack.pop()!;
      i++;
      const f = quantifier();
      const parent = stack[stack.length - 1];
      if (f > 0) {
        if (group.hasQuantifier || group.hasAlternation) return false;
        work *= f;
        if (work > WORK_BUDGET) return false;
      }
      if (f > 0 || group.hasQuantifier) parent.hasQuantifier = true;
      if (group.hasAlternation) parent.hasAlternation = true;
    } else if (c === "|") {
      stack[stack.length - 1].hasAlternation = true;
      i++;
    } else if (c === "*" || c === "+" || c === "?") {
      return false; // nothing to repeat (or a quantifier on a quantifier)
    } else {
      i++;
      if (!afterAtom()) return false;
    }
  }
  return stack.length === 1;
}

/** The id of the first safe extra pattern that matches the start of `text`; unsafe or invalid ones are skipped (A). */
export function matchExtraPatterns(text: string, extra: unknown): string | undefined {
  if (!Array.isArray(extra) || extra.length === 0) return undefined;
  const head = text.length > EXTRA_SCAN_CHARS ? text.slice(0, EXTRA_SCAN_CHARS) : text;
  for (const p of extra) {
    if (!p || typeof p !== "object") continue;
    const { id, pattern } = p as { id?: unknown; pattern?: unknown };
    if (typeof id !== "string" || typeof pattern !== "string") continue;
    if (pattern.length > EXTRA_MAX_PATTERN_LENGTH || !isSafePattern(pattern)) continue;
    let re: RegExp;
    try {
      re = new RegExp(pattern);
    } catch {
      continue;
    }
    if (re.test(head)) return id;
  }
  return undefined;
}
