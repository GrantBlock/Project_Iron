// SPDX-License-Identifier: AGPL-3.0-only
// T3: Shared (Netting) paths and their activePath form (test/T3-CONTRACT.md section 2): "/" is netting://shared/,
// "/Projects/Jolt" is netting://shared/Projects/Jolt. Folder names are never URL-encoded.

export const SCHEME = "netting://shared/";
export const ROOT = "/";

/** "/a/b" -> "netting://shared/a/b"; "/" -> "netting://shared/". */
export const toActive = (path: string): string => SCHEME + path.replace(/^\/+/, "");

/** "netting://shared/a/b" -> "/a/b"; a Shared path is returned as it is. */
export function fromActive(key: string): string {
  if (key.startsWith(SCHEME)) return "/" + key.slice(SCHEME.length);
  return key;
}

export const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
export const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("/")) || ROOT;
export const join = (folder: string, name: string): string => (folder === ROOT ? `/${name}` : `${folder}/${name}`);
/** True when `p` is `dir` or below it. */
export const under = (p: string, dir: string): boolean => p === dir || p.startsWith(dir === ROOT ? ROOT : `${dir}/`);
/** The folders from the root down to `path`, without the root: "/a/b" -> ["/a", "/a/b"]. */
export function ancestors(path: string): string[] {
  const out: string[] = [];
  let acc = "";
  for (const part of path.split("/").filter(Boolean)) {
    acc += `/${part}`;
    out.push(acc);
  }
  return out;
}

/** A Shared path the app may send: absolute, "/"-separated, no empty, "." or ".." segment, no backslash or NUL. */
export function isSharedPath(p: unknown): p is string {
  if (typeof p !== "string" || p.length === 0 || p.length > 4096 || !p.startsWith("/")) return false;
  if (p === ROOT) return true;
  if (p.includes("\\") || p.includes("\0") || p.endsWith("/")) return false;
  return p
    .slice(1)
    .split("/")
    .every((s) => s !== "" && s !== "." && s !== "..");
}

/** A file or folder name the user typed: no slash, backslash or NUL, not "." or "..", at most 255 characters. */
export function nameProblem(name: string): string | null {
  const n = name.trim();
  if (n === "") return "Type a name.";
  if (/[\\/\0]/.test(n)) return "A name cannot contain / or \\.";
  if (n === "." || n === "..") return "That name is reserved.";
  if (n.length > 255) return "That name is too long (255 characters at most).";
  return null;
}

/** What the user typed in "Destination folder": a Shared path or a netting://shared/ address; null when it is neither. */
export function parseDestination(text: string): string | null {
  let p = text.trim();
  if (p.startsWith(SCHEME)) p = "/" + p.slice(SCHEME.length);
  if (!p.startsWith("/")) p = "/" + p;
  if (p.length > 1) p = p.replace(/\/+$/, "");
  return isSharedPath(p) ? p : null;
}
