// SPDX-License-Identifier: AGPL-3.0-only
// Which links change when a note is renamed or moved (T6), and how: minimal, byte exact, only the link text.
// Pure: the app reads the files, applies the plan as one batch and can undo it (src/index/appIndex.ts).
import { createLinkIndex, entryOf, folderOf, type LinkIndex } from "./links";
import { encodeMdPath, relativePath, uniqueForm } from "./forms";
import type { LinkSpan } from "../model";

export interface RenameEdit { path: string; before: string; after: string; changes: number }
export interface RenamePlan { from: string; to: string; edits: RenameEdit[] }

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The new text of one wiki link (`[[...]]`, `![[...]]`): only the target part changes. */
function rewriteWiki(raw: string, paths: string[], to: string): string {
  const open = raw.indexOf("[[") + 2;
  const close = raw.length - 2;
  const inner = raw.slice(open, close);
  const bar = inner.indexOf("|");
  const ref = bar >= 0 ? inner.slice(0, bar) : inner;
  const hash = ref.indexOf("#");
  const tpart = hash >= 0 ? ref.slice(0, hash) : ref;
  const lead = /^\s*/.exec(tpart)![0];
  const trail = /\s*$/.exec(tpart)![0];
  const t = tpart.trim();
  const md = /\.md$/i.exec(t)?.[0] ?? "";
  const bare = t.slice(0, t.length - md.length);
  let form: string;
  if (bare.startsWith("/")) form = "/" + to.replace(/\.md$/i, "");
  else form = uniqueForm(paths, to, bare.split("/").length - 1);
  return raw.slice(0, open) + lead + form + md + trail + inner.slice(tpart.length) + raw.slice(close);
}

/** The new text of one Markdown link: the path relative to the linking note's folder; `#fragment` and `<...>` kept. */
function rewriteMarkdown(raw: string, linkingPath: string, to: string): string {
  const i = raw.indexOf("](") + 2;
  const angle = raw[i] === "<";
  const start = angle ? i + 1 : i;
  let end = start;
  if (angle) end = raw.indexOf(">", start);
  else while (end < raw.length && raw[end] !== ")" && !/\s/.test(raw[end])) end++;
  const dest = raw.slice(start, end);
  const hash = dest.indexOf("#");
  const frag = hash >= 0 ? dest.slice(hash) : "";
  const rel = folderOf(linkingPath) === "" ? to : relativePath(linkingPath, to);
  return raw.slice(0, start) + encodeMdPath(rel, angle) + frag + raw.slice(end);
}

/** Replace link spans in a file's text, line by line, keeping every other byte (CRLF, BOM). */
function applySpans(text: string, changes: { span: LinkSpan; text: string }[]): string {
  const bom = text.startsWith("﻿") ? 1 : 0;
  const lines = text.split("\n");
  const byLine = new Map<number, { span: LinkSpan; text: string }[]>();
  for (const c of changes) {
    const a = byLine.get(c.span.line) ?? [];
    a.push(c);
    byLine.set(c.span.line, a);
  }
  for (const [n, cs] of byLine) {
    let line = lines[n - 1];
    const shift = n === 1 ? bom : 0;
    for (const c of cs.sort((a, b) => b.span.col - a.span.col)) {
      const at = c.span.col + shift;
      if (line.slice(at, at + c.span.raw.length) !== c.span.raw) throw new Error(`link not found at ${n}:${c.span.col}`);
      line = line.slice(0, at) + c.text + line.slice(at + c.span.raw.length);
    }
    lines[n - 1] = line;
  }
  return lines.join("\n");
}

/** `files`: every note of one library by its current path (`from` among them). `to`: the note's new path. */
export function planRename(files: Record<string, string>, from: string, to: string, before?: LinkIndex): RenamePlan {
  const plan: RenamePlan = { from, to, edits: [] };
  if (from === to || !(from in files)) return plan;
  const was = before ?? createLinkIndex(files);
  const moved: Record<string, string> = {};
  for (const [p, t] of Object.entries(files)) if (p !== from) moved[p] = t;
  moved[to] = files[from];
  const next = createLinkIndex(moved);
  const paths = Object.keys(moved);
  for (const p of Object.keys(files).sort(cmp)) {
    const q = p === from ? to : p;
    const entry = entryOf(was, p);
    if (!entry) continue;
    const changes: { span: LinkSpan; text: string }[] = [];
    for (const span of entry.spans) {
      const r = was.resolve(p, span);
      if (r.status !== "resolved") continue;
      if (r.path !== from && p !== from) continue;
      const target = r.path === from ? to : r.path;
      const now = next.resolve(q, span);
      if (now.status === "resolved" && now.path === target) continue;
      const text = span.type === "wiki" ? rewriteWiki(span.raw, paths, target) : rewriteMarkdown(span.raw, q, target);
      if (text !== span.raw) changes.push({ span, text });
    }
    if (!changes.length) continue;
    const after = applySpans(files[p], changes);
    if (after !== files[p]) plan.edits.push({ path: q, before: files[p], after, changes: changes.length });
  }
  plan.edits.sort((a, b) => cmp(a.path, b.path));
  return plan;
}
