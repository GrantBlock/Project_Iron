// SPDX-License-Identifier: AGPL-3.0-only
// B12 review r1: one containment check for the main process, shared by the burst:// handler (distFile) and the
// session's webRequest filter (file: URLs). Pure and parameterised by a `path` implementation, so path.win32 and
// path.posix are both unit-tested on any machine. On Windows the compare is case-insensitive (drive letter and folder
// case can differ between __dirname and a URL).
import type nodePath from "node:path";
import { fileURLToPath } from "node:url";

export type PathImpl = Pick<typeof nodePath, "resolve" | "relative" | "isAbsolute" | "sep">;

const isWin = (p: PathImpl) => p.sep === "\\";

/** True when `file` is strictly inside the folder `root` (not `root` itself), after resolving `..` and `.`. */
export function isInside(root: string, file: string, p: PathImpl): boolean {
  let r = p.resolve(root);
  let f = p.resolve(file);
  if (isWin(p)) {
    r = r.toLowerCase();
    f = f.toLowerCase();
  }
  const rel = p.relative(r, f);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${p.sep}`) && !p.isAbsolute(rel);
}

/** True when `url` is a file: URL naming a file inside `root` (Windows drive paths and UNC hosts handled). */
export function fileUrlInside(url: string, root: string, p: PathImpl): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "file:") return false;
    return isInside(root, fileURLToPath(u, { windows: isWin(p) }), p);
  } catch {
    return false;
  }
}

/** The file inside `root` a burst://app/<path> URL names ("/" is index.html), or null if it leaves `root`. */
export function distFileFor(url: string, root: string, p: PathImpl): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  const rel = pathname === "/" || pathname === "" ? "index.html" : pathname.replace(/^\/+/, "");
  const file = p.resolve(root, rel);
  return isInside(root, file, p) ? file : null;
}
