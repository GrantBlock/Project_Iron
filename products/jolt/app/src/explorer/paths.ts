// SPDX-License-Identifier: AGPL-3.0-only
// T3: Shared (Netting) paths and their activePath form (test/T3-CONTRACT.md section 2): "/" is netting://shared/,
// "/Projects/Jolt" is netting://shared/Projects/Jolt. Folder names are never URL-encoded.

export const SCHEME = "netting://shared/";
export const ROOT = "/";

// T4: a location is a Shared path ("/a/b") or a folder of a PC: "<pc>:/a/b" (This PC, or another device), the activePath form
// of test/T4-CONTRACT.md section 1. The helpers below take either; a PC location keeps its "<pc>:" prefix.
const PC_LOC = /^([^:/\\\s]+):(\/(?!\/).*)$/;

/** ["pc-1:", "/a/b"] for a PC location, ["", "/a/b"] for a Shared path. */
export function splitLoc(p: string): [string, string] {
  const m = PC_LOC.exec(p);
  return m ? [`${m[1]}:`, m[2]!] : ["", p];
}

/** The PC's name of a PC location, or null for a Shared path. */
export const pcOf = (p: string): string | null => {
  const [pre] = splitLoc(p);
  return pre ? pre.slice(0, -1) : null;
};

/** The path inside its side: "pc-1:/a" -> "/a", "/a" -> "/a". */
export const innerOf = (p: string): string => splitLoc(p)[1];

/** "/a/b" -> "netting://shared/a/b"; "/" -> "netting://shared/"; a PC location is its own activePath. */
export const toActive = (path: string): string => (pcOf(path) !== null ? path : SCHEME + path.replace(/^\/+/, ""));

/** "netting://shared/a/b" -> "/a/b"; a Shared path or a PC location is returned as it is. */
export function fromActive(key: string): string {
  if (key.startsWith(SCHEME)) return "/" + key.slice(SCHEME.length);
  return key;
}

/** The root of the side a location is on: "/" or "<pc>:/". */
export const rootOf = (p: string): string => `${splitLoc(p)[0]}${ROOT}`;
export const isRoot = (p: string): boolean => splitLoc(p)[1] === ROOT;

export const nameOf = (path: string): string => {
  const [pre, r] = splitLoc(path);
  if (pre && r === ROOT) return pre.slice(0, -1);
  return r.slice(r.lastIndexOf("/") + 1);
};
export const parentOf = (path: string): string => {
  const [pre, r] = splitLoc(path);
  return pre + (r.slice(0, r.lastIndexOf("/")) || ROOT);
};
export const join = (folder: string, name: string): string => {
  const [pre, r] = splitLoc(folder);
  return pre + (r === ROOT ? `/${name}` : `${r}/${name}`);
};
/** True when `p` is `dir` or below it (on the same side). */
export const under = (p: string, dir: string): boolean => {
  const [a, ra] = splitLoc(p);
  const [b, rb] = splitLoc(dir);
  return a === b && (ra === rb || ra.startsWith(rb === ROOT ? ROOT : `${rb}/`));
};
/** The folders from the root down to `path`, without the root: "/a/b" -> ["/a", "/a/b"]. */
export function ancestors(path: string): string[] {
  const [pre, r] = splitLoc(path);
  const out: string[] = [];
  let acc = "";
  for (const part of r.split("/").filter(Boolean)) {
    acc += `/${part}`;
    out.push(pre + acc);
  }
  return out;
}

/** A location the app may open: a Shared path, or "<pc>:" + a Shared-shaped path. */
export function isLocation(p: unknown): p is string {
  if (typeof p !== "string") return false;
  const [pre, r] = splitLoc(p);
  if (pre && pre.length > 65) return false;
  return isSharedPath(r);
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
