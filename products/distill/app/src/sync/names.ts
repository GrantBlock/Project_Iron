// SPDX-License-Identifier: AGPL-3.0-only
// T8: the file names the conflict choices produce (test/T8-CONTRACT.md "src/sync/names.ts"). Library-relative paths.
// A copy: `<name> (copy from <pc> <YYYY-MM-DD>).md` beside the note (A: no brackets around the device name, design
// screen 7, contract question 1). The replaced version of an Overwrite: `.distill/trash/<date>/<path>`, a taken one
// numbered ` 2`, ` 3` as T4's trash. Dates are the UTC day, as the store's trash.
import { numberedName } from "../store/paths";

const day = (date: Date | string): string => (typeof date === "string" ? date.slice(0, 10) : date.toISOString().slice(0, 10));
const lowerSet = (taken: Iterable<string>) => new Set([...taken].map((t) => t.toLowerCase()));

export function copyPathFor(path: string, pc: string, date: Date | string, taken: Iterable<string>): string {
  const slash = path.lastIndexOf("/");
  const folder = slash >= 0 ? path.slice(0, slash + 1) : "";
  const stem = path.slice(slash + 1).replace(/\.md$/i, "");
  const device = pc.replace(/[\\/:*?"<>|]/g, "-").trim() || "unknown";
  const d = day(date);
  const used = lowerSet(taken);
  for (let n = 1; ; n++) {
    const p = `${folder}${stem} (copy from ${device} ${d}${n === 1 ? "" : ` ${n}`}).md`;
    if (!used.has(p.toLowerCase())) return p;
  }
}

export function trashPathFor(path: string, date: Date | string, taken: Iterable<string>): string {
  const base = `.distill/trash/${day(date)}/`;
  const used = lowerSet(taken);
  for (let n = 1; ; n++) {
    const p = base + (n === 1 ? path : numberedName(path, n));
    if (!used.has(p.toLowerCase())) return p;
  }
}
