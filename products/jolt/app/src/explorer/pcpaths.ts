// SPDX-License-Identifier: AGPL-3.0-only
// T4: this PC's paths. The Agent works with OS paths under a root; Jolt shows `<pc>:/…` with "/".
// test/T4-CONTRACT.md section 2.

/** The protected folders (SPEC Security), relative to the Local root. The Agent data folder name is a placeholder (A). */
export const PROTECTED_REL = [".ssh", "AppData/Roaming/Microsoft/Credentials", "AppData/Local/Netting Agent"] as const;

function isWindowsRoot(root: string): boolean {
  return /^[a-zA-Z]:\\/.test(root) || (root.includes("\\") && !root.includes("/"));
}

function trimSep(root: string, sep: string): string {
  let r = root;
  while (r.length > 1 && r.endsWith(sep) && !/^[a-zA-Z]:\\$/.test(r)) r = r.slice(0, -1);
  return r;
}

/** `<pc>:/` + the path below the root with "/", or null outside the root. */
export function displayPath(pc: string, root: string, os: string): string | null {
  const win = isWindowsRoot(root);
  const sep = win ? "\\" : "/";
  const r = trimSep(root, sep);
  const p = trimSep(os, sep);
  const same = win ? (a: string, b: string) => a.toLowerCase() === b.toLowerCase() : (a: string, b: string) => a === b;
  if (same(p, r)) return `${pc}:/`;
  const head = p.slice(0, r.length + 1);
  if (!same(head, r + sep)) return null;
  const rest = p.slice(r.length + 1);
  if (rest === "") return `${pc}:/`;
  return `${pc}:/${win ? rest.split("\\").join("/") : rest}`;
}

/** The root joined with a `/`-separated relative path; null for `..`, NUL or `\`. */
export function osPath(root: string, rel: string): string | null {
  if (rel.includes("\0") || rel.includes("\\")) return null;
  const parts = rel.split("/").filter((s) => s !== "" && s !== ".");
  if (parts.some((s) => s === "..")) return null;
  const win = isWindowsRoot(root);
  const sep = win ? "\\" : "/";
  const r = trimSep(root, sep);
  if (parts.length === 0) return r;
  return r + sep + parts.join(sep);
}

/** `pc-2:/Documents` -> { device: "pc-2", path: "/Documents" }. */
export function parseDisplay(display: string): { device: string; path: string } | null {
  const m = /^([^:/\\\s]+):(\/(?!\/).*)$/.exec(display);
  if (!m) return null;
  return { device: m[1], path: m[2] };
}

/** True for a protected folder and everything below it (relative to the root, case-insensitive). */
export function isProtectedRel(rel: string): boolean {
  const norm = rel.replace(/\\/g, "/").split("/").filter((s) => s !== "").join("/").toLowerCase();
  if (norm === "") return false;
  return PROTECTED_REL.some((p) => {
    const lp = p.toLowerCase();
    return norm === lp || norm.startsWith(`${lp}/`);
  });
}
