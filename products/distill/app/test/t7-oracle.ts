// SPDX-License-Identifier: AGPL-3.0-only
// T7 (Lydia, test support): an independent, slow, obviously-correct reading of the search rules of test/T7-CONTRACT.md "Matching". The tests
// compare the app's answers with it; no expected count of a generated or large set is typed. Node side only. It uses T2's parser for the
// fields (title, aliases, tags, body) and nothing from `src/search/`.
import { collectTags, parseNote, splitText, titleOf } from "../src/model";
import { parseAliases } from "../src/model/parse";

const enc = (s: string) => new TextEncoder().encode(s);

/** Tokens: maximal runs of Unicode letters and digits, lower-cased. */
export const tokensOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export interface Doc { library: string; scope: "local" | "shared"; path: string; text: string }
export interface Fields { title: string; aliases: string[]; tags: string[]; body: string; bodyStartLine: number; updated: string | null }

const memo = new Map<string, Fields>();
export function fieldsOf(path: string, text: string): Fields {
  const k = `${path}\u0000${text}`;
  const hit = memo.get(k);
  if (hit) return hit;
  const f = fieldsOfUncached(path, text);
  memo.set(k, f);
  return f;
}
function fieldsOfUncached(path: string, text: string): Fields {
  const note = parseNote(enc(text));
  const sp = splitText(text);
  const updated = note.frontMatter?.updated;
  return {
    title: titleOf(note, path),
    aliases: parseAliases(note),
    tags: collectTags(note).map((t) => t.toLowerCase()),
    body: note.body,
    // The whole-file line (1-based) of the first body line, minus one: body line k (0-based) is file line bodyStartLine + k + 1.
    bodyStartLine: (sp.text.slice(0, sp.bodyStart).match(/\n/g) ?? []).length,
    updated: typeof updated === "string" ? updated : updated instanceof Date ? updated.toISOString() : null,
  };
}

/** Every query token must be a prefix of some token of the title, an alias, a tag or the body (any field). */
export function matchesQuery(f: Fields, queryTokens: string[]): boolean {
  const pool = tokensOf([f.title, ...f.aliases, ...f.tags, f.body].join("\n"));
  return queryTokens.every((q) => pool.some((t) => t.startsWith(q)));
}

export interface Line { line: number; text: string }
/** The body lines that hold a word starting with any query token, file order, whole-file line numbers, no line end. */
export function matchingLines(f: Fields, queryTokens: string[]): Line[] {
  const out: Line[] = [];
  f.body.split("\n").forEach((raw, k) => {
    const text = raw.replace(/\r$/, "");
    if (tokensOf(text).some((t) => queryTokens.some((q) => t.startsWith(q)))) out.push({ line: f.bodyStartLine + k + 1, text });
  });
  return out;
}

/** The ranges [start, end) of a line to highlight: each word that starts with a query token, as long as the longest such token. */
export function rangesOf(text: string, queryTokens: string[]): [number, number][] {
  const out: [number, number][] = [];
  const re = /[\p{L}\p{N}]+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const word = m[0].toLowerCase();
    const best = queryTokens.filter((q) => word.startsWith(q)).sort((a, b) => b.length - a.length)[0];
    if (best) out.push([m.index, m.index + best.length]);
  }
  return out;
}

export interface Filters { scope?: "local" | "shared"; library?: string; folder?: string; tag?: string; updatedFrom?: string; updatedTo?: string }

export function passesFilters(d: Doc, f: Fields, flt: Filters): boolean {
  if (flt.scope && d.scope !== flt.scope) return false;
  if (flt.library && d.library !== flt.library) return false;
  if (flt.folder && !d.path.startsWith(flt.folder.replace(/\/+$/, "") + "/")) return false;
  if (flt.tag) {
    const t = flt.tag.replace(/^#/, "").toLowerCase();
    if (!f.tags.some((x) => x === t || x.startsWith(t + "/"))) return false;
  }
  if (flt.updatedFrom || flt.updatedTo) {
    if (!f.updated) return false;
    const day = f.updated.slice(0, 10);
    if (flt.updatedFrom && day < flt.updatedFrom) return false;
    if (flt.updatedTo && day > flt.updatedTo) return false;
  }
  return true;
}

/** The set of `library:path` keys that a search must return (order is not the oracle's business except where a test says so). */
export function expectedKeys(docs: Doc[], query: string, flt: Filters = {}): string[] {
  const hashTags = (query.match(/(^|\s)#[^\s#]+/g) ?? []).map((t) => t.trim().slice(1).toLowerCase());
  const words = tokensOf(query.replace(/(^|\s)#[^\s#]+/g, " "));
  const tagTerms = hashTags.length;
  if (words.length === 0 && tagTerms === 0 && !Object.values(flt).some(Boolean)) return [];
  return docs
    .filter((d) => {
      const f = fieldsOf(d.path, d.text);
      if (!passesFilters(d, f, flt)) return false;
      for (const t of hashTags) if (!f.tags.some((x) => x === t || x.startsWith(t + "/"))) return false;
      return words.length === 0 || matchesQuery(f, words);
    })
    .map((d) => `${d.library}:${d.path}`)
    .sort();
}
