// SPDX-License-Identifier: AGPL-3.0-only
// Library-relative path rules shared by both adapters.
import { StoreError } from "./types";

export const HIDDEN = new Set([".obsidian", ".distill"]);
export const TRASH = ".distill/trash";

/** Normalise a library-relative path; refuses traversal, absolute paths and drive letters. "" allowed when `allowRoot`. */
export function normPath(p: string, allowRoot = false): string {
  if (typeof p !== "string") throw new StoreError("bad-path");
  if (p.startsWith("/") || p.startsWith("\\") || /^[a-zA-Z]:/.test(p) || p.includes("\0")) throw new StoreError("bad-path");
  const parts = p.split(/[\\/]/).filter((s) => s !== "" && s !== ".");
  if (parts.some((s) => s === "..")) throw new StoreError("bad-path");
  // Windows: a trailing dot or space is dropped by the OS (so "a." is "a"), and ":" names an alternate data stream.
  if (parts.some((s) => /[. ]$/.test(s) || s.includes(":"))) throw new StoreError("bad-path");
  const out = parts.join("/");
  if (!out && !allowRoot) throw new StoreError("bad-path");
  return out;
}
/** Letter case is ignored: on Windows and default macOS volumes `.Obsidian/` is the same folder as `.obsidian/`. */
export const isProtected = (p: string): boolean => p.split("/")[0].toLowerCase() === ".obsidian";
export function writable(p: string): string {
  const n = normPath(p);
  if (isProtected(n)) throw new StoreError("protected");
  return n;
}
export const isHiddenName = (name: string): boolean => HIDDEN.has(name.toLowerCase());
export const isHiddenPath = (p: string): boolean => p.split("/").some(isHiddenName);
export const assetsOf = (p: string): string => p.replace(/\.md$/i, "") + ".assets";
export const parentOf = (p: string): string => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
/** The original path a `.distill/trash/<date>/<path>` trash path names; bad-path for any other shape. */
export function trashOriginal(t: string): string {
  const m = /^\.distill\/trash\/\d{4}-\d{2}-\d{2}\/(.+)$/.exec(t);
  if (!m) throw new StoreError("bad-path");
  return m[1];
}
export const dateStamp = (d: Date): string => d.toISOString().slice(0, 10);
export function renameTarget(path: string, newName: string): string {
  if (!newName || /[\\/]/.test(newName) || newName === "." || newName === "..") throw new StoreError("bad-path");
  const dir = parentOf(normPath(path));
  return dir ? `${dir}/${newName}` : newName;
}
