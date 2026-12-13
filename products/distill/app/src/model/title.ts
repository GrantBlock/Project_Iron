// SPDX-License-Identifier: AGPL-3.0-only
// Note title rules and file-safe names.
import type { Note } from "./note";
import { parseHeadings } from "./parse";

export function titleOf(note: Note, fileName: string): string {
  const t = note.frontMatter?.title;
  if (typeof t === "string" && t.trim() !== "") return t.trim();
  const h1 = parseHeadings(note).find((h) => h.level === 1);
  if (h1) return h1.text;
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return base.replace(/\.md$/i, "");
}

const RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
// eslint-disable-next-line no-control-regex
const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f]/g;
const trimDotsSpaces = (s: string) => s.replace(/^[. ]+|[. ]+$/g, "");

/** A file-safe name for a title, without `.md`. */
export function fileNameFor(title: string): string {
  let s = trimDotsSpaces(title.replace(ILLEGAL, ""));
  const chars = Array.from(s);
  if (chars.length > 120) s = trimDotsSpaces(chars.slice(0, 120).join(""));
  const dot = s.indexOf(".");
  const stem = dot < 0 ? s : s.slice(0, dot);
  if (RESERVED.test(stem)) s = stem + "_" + s.slice(stem.length);
  return s === "" ? "Untitled" : s;
}
