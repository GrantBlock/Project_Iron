// SPDX-License-Identifier: AGPL-3.0-only
// What `[[` offers in the editor (T6): notes by file name, titles and aliases, then headings after `#`.
import { folderOf, stemOf, type LinkIndex } from "./links";
import { uniqueForm } from "./forms";

export interface Suggestion { kind: "note" | "title" | "alias" | "heading"; label: string; detail: string; insert: string; path: string }

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const KIND = { note: 0, title: 1, alias: 2, heading: 3 } as const;

/** `typed` = the text after `[[` up to the cursor; `from` = the linking note's path. */
export function completeLink(index: LinkIndex, typed: string, from: string): Suggestion[] {
  if (typed.includes("|")) return [];
  const hash = typed.indexOf("#");
  if (hash >= 0) {
    const notePart = typed.slice(0, hash);
    const q = typed.slice(hash + 1).trim().toLowerCase();
    const r = index.resolve(from, { target: notePart, type: "wiki" });
    if (r.status !== "resolved") return [];
    const n = index.note(r.path)!;
    return n.headings
      .filter((h) => h.text.toLowerCase().includes(q))
      .map((h) => ({ kind: "heading" as const, label: h.text, detail: `${"#".repeat(h.level)} · ${n.title}`, insert: `${notePart}#${h.text}`, path: n.path }));
  }
  const q = typed.trim().toLowerCase();
  const notes = index.notes();
  const paths = notes.map((n) => n.path);
  const out: (Suggestion & { starts: boolean })[] = [];
  const match = (label: string) => q === "" || label.toLowerCase().includes(q);
  for (const n of notes) {
    const stem = stemOf(n.path);
    const form = uniqueForm(paths, n.path);
    const folder = folderOf(n.path);
    if (match(stem)) out.push({ kind: "note", label: stem, detail: folder === "" ? "/" : folder, insert: form, path: n.path, starts: stem.toLowerCase().startsWith(q) });
    if (q === "") continue;
    const seen = new Set([stem.toLowerCase()]);
    if (!seen.has(n.title.toLowerCase())) {
      seen.add(n.title.toLowerCase());
      if (match(n.title)) out.push({ kind: "title", label: n.title, detail: `title of ${n.path}`, insert: `${form}|${n.title}`, path: n.path, starts: n.title.toLowerCase().startsWith(q) });
    }
    for (const a of n.aliases) {
      const al = a.trim();
      if (al === "" || seen.has(al.toLowerCase())) continue;
      seen.add(al.toLowerCase());
      if (match(al)) out.push({ kind: "alias", label: al, detail: `alias of ${n.path}`, insert: `${form}|${al}`, path: n.path, starts: al.toLowerCase().startsWith(q) });
    }
  }
  out.sort((a, b) => (a.starts !== b.starts ? (a.starts ? -1 : 1) : KIND[a.kind] - KIND[b.kind] || cmp(a.label, b.label) || cmp(a.path, b.path)));
  return out.map(({ starts, ...s }) => (void starts, s));
}
