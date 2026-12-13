// SPDX-License-Identifier: Apache-2.0
// Entry path rules (zip-slip): relative, forward slashes only, no `.` / `..` / empty segments, no `:` (drive letters, NTFS
// streams), no NUL, and no segment ending in a dot or a space (Windows strips those, so `.. /x` would become `../x`).
import { JoltFormatError } from "./errors";

export const MANIFEST_PATH = "manifest.json";

/** True when `path` is a safe entry path (a file; no trailing slash). */
export function isSafePath(path: string): boolean {
  if (typeof path !== "string" || path.length === 0) return false;
  if (path.startsWith("/") || path.includes("\\") || path.includes("\u0000") || path.includes(":")) return false;
  for (const seg of path.split("/")) {
    if (seg === "" || seg === "." || seg === ".." || seg.endsWith(".") || seg.endsWith(" ")) return false;
  }
  return true;
}

export function checkPath(path: string): void {
  if (!isSafePath(path)) throw new JoltFormatError("unsafe_path", `unsafe entry path ${JSON.stringify(path)}`);
}

/** The key two paths share when they name one file on Windows (A: case-insensitive). */
export const pathKey = (path: string): string => path.toLowerCase();

/** Throws duplicate_path when a path repeats (ignoring case) or names manifest.json. */
export function checkUnique(paths: Iterable<string>, taken: Set<string> = new Set([pathKey(MANIFEST_PATH)])): Set<string> {
  for (const p of paths) {
    const k = pathKey(p);
    if (taken.has(k)) throw new JoltFormatError("duplicate_path", `duplicate entry path ${JSON.stringify(p)}`);
    taken.add(k);
  }
  return taken;
}

export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
