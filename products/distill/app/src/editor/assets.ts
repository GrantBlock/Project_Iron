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

/** A pasted image's extension from its MIME type: png, jpg (A: not .jpeg), webp, gif, …; png when unknown. */
export function imageExtension(type: string | undefined): string {
  const sub = /^image\/([a-z0-9.+-]+)$/i.exec(type ?? "")?.[1].toLowerCase() ?? "";
  if (sub === "jpeg" || sub === "pjpeg" || sub === "jpg") return "jpg";
  if (sub === "svg+xml") return "svg";
  return /^(png|webp|gif|bmp|avif)$/.test(sub) ? sub : "png";
}

/** "paste-2026-12-12-0912.png" in local time; a taken name gets -2, -3 (A: the first has no number). `type` is the
 * clipboard file's MIME type: `image/jpeg` => ".jpg", `image/webp` => ".webp" (review r1 item 5); default ".png". */
export function pasteImageName(now: Date, taken: Iterable<string>, type = "image/png"): string {
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return numbered(`paste-${stamp}.${imageExtension(type)}`, taken);
}

// Characters a file name cannot hold on Windows, and those that break an `![[embed]]` (`[`, `]`, `#`, `^`, `|`).
// eslint-disable-next-line no-control-regex
const ILLEGAL = /[\\/:*?"<>|[\]#^\u0000-\u001f]/g;
/** Windows device names (with any extension): CON, PRN, AUX, NUL, COM1-9, LPT1-9. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/** A dropped file's own name: folder part and illegal characters removed, numbered when taken; never empty (A). A
 * Windows device name gets a leading "_" ("CON.png" => "_CON.png", A). */
export function assetFileName(name: string, taken: Iterable<string>): string {
  let base = (name.split(/[\\/]/).pop() ?? "").replace(ILLEGAL, "").replace(/^[. ]+|[. ]+$/g, "");
  if (RESERVED.test(base)) base = `_${base}`;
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
