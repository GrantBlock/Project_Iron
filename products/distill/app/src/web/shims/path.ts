// SPDX-License-Identifier: AGPL-3.0-only
// T13: `node:path` for the web build (vite.web.config.ts alias): the posix calls the shared main-process modules make, over memfs paths.
export const sep = "/";
const clean = (p: string) => {
  const abs = p.startsWith("/");
  const out: string[] = [];
  for (const s of p.split("/")) {
    if (!s || s === ".") continue;
    if (s === "..") out.pop();
    else out.push(s);
  }
  return (abs ? "/" : "") + out.join("/") || (abs ? "/" : ".");
};
export const join = (...parts: string[]): string => clean(parts.filter((x) => x !== "").join("/"));
export const dirname = (p: string): string => {
  const c = clean(p);
  const i = c.lastIndexOf("/");
  return i < 0 ? "." : i === 0 ? "/" : c.slice(0, i);
};
export const basename = (p: string): string => clean(p).split("/").pop() ?? "";
export default { sep, join, dirname, basename };
