// SPDX-License-Identifier: AGPL-3.0-only
// Attachment names and links (T5): pasted and dropped files go to `<note>.assets/` beside the note.

const pad = (n: number) => String(n).padStart(2, "0");
const splitExt = (name: string): [string, string] => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
};
/** `stem.ext`, or `stem-2.ext`, `stem-3.ext` … when taken. */
function numbered(name: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  if (!set.has(name)) return name;
  const [stem, ext] = splitExt(name);
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`;
    if (!set.has(candidate)) return candidate;
  }
}

/** "paste-2026-12-12-0912.png" in local time; a taken name gets -2, -3 (A: the first has no number). */
export function pasteImageName(now: Date, taken: Iterable<string>): string {
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return numbered(`paste-${stamp}.png`, taken);
}

// eslint-disable-next-line no-control-regex
const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f]/g;

/** A dropped file's own name: folder part and illegal characters removed, numbered when taken; never empty (A). */
export function assetFileName(name: string, taken: Iterable<string>): string {
  const base = (name.split(/[\\/]/).pop() ?? "").replace(ILLEGAL, "").replace(/^[. ]+|[. ]+$/g, "");
  return numbered(base === "" ? "file" : base, taken);
}

const stemOf = (notePath: string) => notePath.replace(/\.md$/i, "");
/** "Projects/Pump.md" => "Projects/Pump.assets". */
export const assetsFolderOf = (notePath: string): string => stemOf(notePath) + ".assets";
/** "![[Pump.assets/<file>]]": the Obsidian embed, relative to the note's folder (A). */
export function assetEmbed(notePath: string, assetName: string): string {
  const base = notePath.slice(notePath.lastIndexOf("/") + 1);
  return `![[${stemOf(base)}.assets/${assetName}]]`;
}
