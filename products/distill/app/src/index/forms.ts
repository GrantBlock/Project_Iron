// SPDX-License-Identifier: AGPL-3.0-only
// How a link names a note (T6): the shortest unique wiki form and the relative Markdown path.
import { folderOf, pathKey } from "./links";

/**
 * The shortest text after `[[` that names `path` and no other note of `paths`: the file name when it is unique, else the
 * shortest folder suffix that is (`Archive/Meeting`), at least `minFolders` folder parts; `/Full/path` when no suffix is.
 */
export function uniqueForm(paths: Iterable<string>, path: string, minFolders = 0): string {
  const keys = [...paths].map(pathKey);
  const segs = path.replace(/\.md$/i, "").split("/");
  for (let k = Math.min(minFolders, segs.length - 1); k < segs.length; k++) {
    const form = segs.slice(segs.length - 1 - k).join("/");
    const f = form.toLowerCase();
    const n = keys.filter((x) => x === f || x.endsWith("/" + f)).length;
    if (n === 1) return form;
  }
  return "/" + segs.join("/");
}

/** `to` relative to the folder of `from` (`../Projects/Pump.md`). */
export function relativePath(from: string, to: string): string {
  const f = folderOf(from) === "" ? [] : folderOf(from).split("/");
  const t = to.split("/");
  let i = 0;
  while (i < f.length && i < t.length - 1 && f[i] === t[i]) i++;
  return [...f.slice(i).map(() => ".."), ...t.slice(i)].join("/");
}

/** A path as a Markdown link destination: spaces and the characters that would end it percent-encoded. */
export function encodeMdPath(path: string, angle: boolean): string {
  const pct = (c: string) => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");
  return angle ? path.replace(/[<>]/g, pct) : path.replace(/[ %()<>#?\t]/g, pct);
}
