// SPDX-License-Identifier: AGPL-3.0-only
// Path checks for authorized roots and relayed browsing (SPEC 2.2, C28; TEST-CONTRACT NT04).
// Paths are POSIX-style absolute strings as the Agent reports them (A).

/** True when the path is absolute and has no `.`/`..` segment, backslash, NUL or empty inner segment. */
export function isCleanAbsolute(p: string): boolean {
  if (typeof p !== "string" || p.length === 0 || p.length > 4096) return false;
  if (!p.startsWith("/") || p.includes("\\") || p.includes("\0")) return false;
  const segs = p.split("/").slice(1);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (/^(\.|%2e){1,2}$/i.test(s)) return false; // ".", "..", and their percent forms
    if (s === "" && i !== segs.length - 1) return false; // "//" inside
  }
  return true;
}

/** Drop one trailing slash (not from "/"). */
export function normalize(p: string): string {
  return p.length > 1 && p.endsWith("/") ? p.slice(0, -1) : p;
}

/** Equal to the root or below it on a segment boundary (`/data/a` does not contain `/data/ab`). */
export function within(root: string, p: string): boolean {
  const r = normalize(root), q = normalize(p);
  if (r === "/") return true;
  return q === r || q.startsWith(r + "/");
}
