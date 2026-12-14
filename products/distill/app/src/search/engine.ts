// SPDX-License-Identifier: AGPL-3.0-only
// The full-text index (T7, test/T7-CONTRACT.md "src/search/engine.ts" and "Matching"): pure, no disk, no Electron, no worker.
// In-house (ISSUES: `minisearch` is named in PLAN.md but not installed, and the contract's strict rules are a few hundred lines).
// Fields: title (T2 `titleOf`), aliases, tags (front matter and inline, lower case), headings (any level) and the body. A note
// matches when every query word is a prefix of a word of some field; `#tag` words are tag filters. Ranked by the strongest field
// (title, alias, tag, heading, body), then the number of field and word matches, then title and path. Quick open matches titles,
// aliases and paths by strength (exact, starts with, contains, letters in order).
import { collectTags, parseAliases, parseHeadings, parseNote, titleOf } from "../model";

export const SEARCH_INDEX_VERSION = 1;
export const MAX_MATCH_LINES = 5 as const;

export type Range = [number, number];
export interface NoteKey {
  library: string;
  path: string;
}
export interface NoteSource extends NoteKey {
  scope: "local" | "shared";
}
export interface SearchFilters {
  scope?: "local" | "shared";
  library?: string;
  folder?: string;
  tag?: string;
  updatedFrom?: string;
  updatedTo?: string;
}
export interface MatchLine {
  line: number;
  text: string;
  ranges: Range[];
}
export interface SearchHit {
  library: string;
  path: string;
  scope: "local" | "shared";
  title: string;
  titleRanges: Range[];
  matches: MatchLine[];
  matchCount: number;
}
export interface QuickHit {
  library: string;
  path: string;
  scope: "local" | "shared";
  title: string;
  via: "title" | "alias" | "path" | "recent";
  matched: string;
  ranges: Range[];
  recent: boolean;
}
export interface SearchIndex {
  update(source: NoteSource, text: string | Uint8Array | null): void;
  move(library: string, from: string, to: string): void;
  removeLibrary(library: string): void;
  size(): number;
  has(key: NoteKey): boolean;
  search(query: string, filters?: SearchFilters): SearchHit[];
  quickOpen(query: string, opts?: { recent?: NoteKey[]; limit?: number }): { hits: QuickHit[]; create: string | null };
  snapshot(): unknown;
  serialize(): string;
  /** Not in the contract (the app's own): the library ids that have notes in the index. */
  libraryIds(): string[];
  /** Not in the contract: the paths of one library's notes. */
  paths(library: string): string[];
  /** Not in the contract: the scope of an indexed note, or null. */
  scopeOf(key: NoteKey): "local" | "shared" | null;
}

// ---- fields --------------------------------------------------------------------------------------------------------
const TITLE = 1;
const ALIAS = 2;
const TAG = 4;
const HEADING = 8;
const BODY = 16;
const TOKEN = /[\p{L}\p{N}]+/gu;
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { ignoreBOM: true });

/** Tokens: maximal runs of Unicode letters and digits, lower-cased. */
export const tokensOf = (s: string): string[] => s.toLowerCase().match(TOKEN) ?? [];

/** What a note's text gives the index; kept in the cache so a load needs no YAML parse. */
interface Derived {
  title: string;
  aliases: string[];
  tags: string[];
  headings: string[];
  /** `YYYY-MM-DD` (UTC) of the front matter `updated`, or null. */
  day: string | null;
  /** Offset of the body in the text without its BOM. */
  bodyOffset: number;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const UTC_STAMP = /^\d{4}-\d{2}-\d{2}T[^+-]*(Z|[+-]00:?00)?$/i;
function dayOf(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (DATE_ONLY.test(s) || UTC_STAMP.test(s)) return s.slice(0, 10);
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

function derive(path: string, bytes: Uint8Array, text: string): Derived {
  const note = parseNote(bytes);
  const plain = text.startsWith("﻿") ? text.slice(1) : text;
  const safe = <T,>(fn: () => T[]): T[] => {
    try {
      return fn();
    } catch {
      return [];
    }
  };
  const aliases = safe(() => parseAliases(note).filter((a) => typeof a === "string"));
  const tags = safe(() => [...new Set(collectTags(note).map((t) => t.toLowerCase()))]);
  const headings = safe(() => parseHeadings(note).map((h) => h.text));
  return { title: titleOf(note, path), aliases, tags, headings, day: dayOf(note.frontMatter?.updated), bodyOffset: Math.max(0, plain.length - note.body.length) };
}

interface Entry extends Derived {
  id: number;
  library: string;
  path: string;
  scope: "local" | "shared";
  /** The note's text as decoded (a BOM kept). */
  text: string;
  titleL: string;
  aliasesL: string[];
  pathStem: string;
  pathStemL: string;
  baseL: string;
  tokens: Map<string, number>;
  bodyStartLine: number;
  lines: string[] | null;
}

const keyOf = (library: string, path: string) => `${library}\u0000${path}`;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const popcount = (n: number) => {
  let c = 0;
  for (let x = n; x; x &= x - 1) c++;
  return c;
};
const lowestBit = (n: number) => n & -n;

function makeEntry(id: number, src: NoteSource, text: string, d: Derived): Entry {
  const plain = text.startsWith("﻿") ? text.slice(1) : text;
  const pathStem = src.path.replace(/\.md$/i, "");
  const tokens = new Map<string, number>();
  const add = (s: string, bit: number) => {
    for (const t of tokensOf(s)) tokens.set(t, (tokens.get(t) ?? 0) | bit);
  };
  add(d.title, TITLE);
  for (const a of d.aliases) add(a, ALIAS);
  for (const t of d.tags) add(t, TAG);
  for (const h of d.headings) add(h, HEADING);
  add(plain.slice(d.bodyOffset), BODY);
  let nl = 0;
  for (let i = 0; i < d.bodyOffset; i++) if (plain.charCodeAt(i) === 10) nl++;
  return {
    ...d,
    id,
    library: src.library,
    path: src.path,
    scope: src.scope,
    text,
    titleL: d.title.toLowerCase(),
    aliasesL: d.aliases.map((a) => a.toLowerCase()),
    pathStem,
    pathStemL: pathStem.toLowerCase(),
    baseL: (src.path.split("/").pop() ?? src.path).toLowerCase(),
    tokens,
    bodyStartLine: nl,
    lines: null,
  };
}

/** The ranges [start, end) to highlight in `text`: each word that starts with a query token, as long as the longest such token. */
function rangesOf(text: string, words: string[]): Range[] {
  const out: Range[] = [];
  if (!words.length) return out;
  TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  const re = new RegExp(TOKEN.source, TOKEN.flags);
  while ((m = re.exec(text))) {
    const w = m[0].toLowerCase();
    let best = 0;
    for (const q of words) if (q.length > best && w.startsWith(q)) best = q.length;
    if (best) out.push([m.index, m.index + best]);
  }
  return out;
}

/** The query split into words and `#tag` filters (a `#` after a space or at the start, up to the next space). */
function parseQuery(query: string): { words: string[]; tags: string[] } {
  const HASH = /(^|\s)#[^\s#]+/g;
  const tags = (query.match(HASH) ?? []).map((t) => t.trim().slice(1).toLowerCase());
  const words = [...new Set(tokensOf(query.replace(HASH, " ")))];
  return { words, tags };
}

interface Flt {
  scope?: "local" | "shared";
  library?: string;
  folder?: string;
  tag?: string;
  from?: string;
  to?: string;
  any: boolean;
}
function normFilters(f: SearchFilters | undefined): Flt {
  const o: Flt = { any: false };
  if (!f) return o;
  if (f.scope === "local" || f.scope === "shared") o.scope = f.scope;
  if (f.library) o.library = f.library;
  const folder = typeof f.folder === "string" ? f.folder.replace(/\/+$/, "") : "";
  if (folder) o.folder = folder + "/";
  const tag = typeof f.tag === "string" ? f.tag.trim().replace(/^#/, "").toLowerCase() : "";
  if (tag) o.tag = tag;
  if (f.updatedFrom) o.from = f.updatedFrom;
  if (f.updatedTo) o.to = f.updatedTo;
  // Any filter value given counts (as the contract's oracle: a folder of only "/" still asks for something).
  o.any = Object.values(f).some(Boolean);
  return o;
}
const hasTag = (e: Entry, t: string) => e.tags.some((x) => x === t || x.startsWith(t + "/"));
function passes(e: Entry, f: Flt, tags: string[]): boolean {
  if (f.scope && e.scope !== f.scope) return false;
  if (f.library && e.library !== f.library) return false;
  if (f.folder && !e.path.startsWith(f.folder)) return false;
  if (f.tag && !hasTag(e, f.tag)) return false;
  if (f.from || f.to) {
    if (!e.day) return false;
    if (f.from && e.day < f.from) return false;
    if (f.to && e.day > f.to) return false;
  }
  for (const t of tags) if (!hasTag(e, t)) return false;
  return true;
}

function bodyLines(e: Entry): string[] {
  if (!e.lines) {
    const plain = e.text.startsWith("﻿") ? e.text.slice(1) : e.text;
    e.lines = plain.slice(e.bodyOffset).split("\n");
  }
  return e.lines;
}
function matchLines(e: Entry, words: string[]): { matches: MatchLine[]; matchCount: number } {
  const matches: MatchLine[] = [];
  let matchCount = 0;
  const lines = bodyLines(e);
  for (let k = 0; k < lines.length; k++) {
    const raw = lines[k]!;
    const lower = raw.toLowerCase();
    if (!words.some((w) => lower.includes(w))) continue;
    const text = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!tokensOf(text).some((t) => words.some((q) => t.startsWith(q)))) continue;
    matchCount++;
    if (matches.length < MAX_MATCH_LINES) matches.push({ line: e.bodyStartLine + k + 1, text, ranges: rangesOf(text, words) });
  }
  return { matches, matchCount };
}

// ---- Quick open ----------------------------------------------------------------------------------------------------
const FIELD_RANK = { title: 0, alias: 1, path: 2 } as const;
type QField = keyof typeof FIELD_RANK;
interface QBest {
  strength: number;
  field: QField;
  matched: string;
  ranges: Range[];
}
/**
 * `[at, at + n)` in the lower-cased `sl` as a range of the original `s` (review r1 nit 1): a letter whose lower case is longer
 * (dotted `İ` is `i` + a combining dot) shifts every offset after it.
 */
function originalRange(s: string, sl: string, at: number, n: number): Range {
  if (s.length === sl.length) return [at, at + n];
  let li = 0;
  let start = -1;
  for (let i = 0; i < s.length; ) {
    const ch = String.fromCodePoint(s.codePointAt(i)!);
    if (start < 0 && li >= at) start = i;
    if (li >= at + n) return [start, i];
    li += ch.toLowerCase().length;
    i += ch.length;
  }
  return [start < 0 ? s.length : start, s.length];
}
function strengthOf(sl: string, q: string, qChars: string): { strength: number; at: number } | null {
  if (sl === q) return { strength: 0, at: 0 };
  if (sl.startsWith(q)) return { strength: 1, at: 0 };
  const at = sl.indexOf(q);
  if (at >= 0) return { strength: 2, at };
  if (!qChars) return null;
  let i = 0;
  for (let j = 0; j < sl.length && i < qChars.length; j++) if (sl[j] === qChars[i]) i++;
  return i === qChars.length ? { strength: 3, at: -1 } : null;
}
function bestOf(e: Entry, q: string, qChars: string): QBest | null {
  let best: QBest | null = null;
  const tryOne = (s: string, sl: string, field: QField) => {
    const r = strengthOf(sl, q, qChars);
    if (!r) return;
    // (A, ISSUES) a path ranks as "contains" at best: the folder part helps find a note, the title is what a person types first.
    const strength = field === "path" ? Math.max(r.strength, 2) : r.strength;
    const cand: QBest = { strength, field, matched: s, ranges: r.at >= 0 ? [originalRange(s, sl, r.at, q.length)] : [] };
    if (!best || strength < best.strength || (strength === best.strength && (FIELD_RANK[field] < FIELD_RANK[best.field] || (field === best.field && s.length < best.matched.length)))) best = cand;
  };
  tryOne(e.title, e.titleL, "title");
  e.aliases.forEach((a, i) => tryOne(a, e.aliasesL[i]!, "alias"));
  tryOne(e.pathStem, e.pathStemL, "path");
  return best;
}

// ---- the index -----------------------------------------------------------------------------------------------------
class Index implements SearchIndex {
  private entries = new Map<string, Entry>();
  private byId = new Map<number, Entry>();
  private postings = new Map<string, Map<number, number>>();
  private vocab: string[] | null = [];
  private nextId = 1;

  update(source: NoteSource, text: string | Uint8Array | null): void {
    const k = keyOf(source.library, source.path);
    if (text === null) {
      const old = this.entries.get(k);
      if (old) this.drop(old);
      return;
    }
    const bytes = typeof text === "string" ? enc.encode(text) : text;
    const str = typeof text === "string" ? text : dec.decode(text);
    const old = this.entries.get(k);
    if (old && old.text === str && old.scope === source.scope) return;
    this.put(source, str, derive(source.path, bytes, str));
  }
  /** Add (or replace) with derived data already known (a cache load). */
  put(source: NoteSource, text: string, d: Derived) {
    const k = keyOf(source.library, source.path);
    const old = this.entries.get(k);
    if (old) this.drop(old);
    const e = makeEntry(this.nextId++, { library: source.library, path: source.path, scope: source.scope }, text, d);
    this.entries.set(k, e);
    this.byId.set(e.id, e);
    for (const [t, mask] of e.tokens) {
      let p = this.postings.get(t);
      if (!p) {
        p = new Map();
        this.postings.set(t, p);
        this.vocab = null;
      }
      p.set(e.id, mask);
    }
  }
  private drop(e: Entry) {
    this.entries.delete(keyOf(e.library, e.path));
    this.byId.delete(e.id);
    for (const t of e.tokens.keys()) {
      const p = this.postings.get(t);
      if (!p) continue;
      p.delete(e.id);
      if (p.size === 0) {
        this.postings.delete(t);
        this.vocab = null;
      }
    }
  }
  move(library: string, from: string, to: string): void {
    const e = this.entries.get(keyOf(library, from));
    if (!e || from === to) return;
    this.drop(e);
    this.update({ library, path: to, scope: e.scope }, e.text);
  }
  removeLibrary(library: string): void {
    for (const e of [...this.entries.values()]) if (e.library === library) this.drop(e);
  }
  size(): number {
    return this.entries.size;
  }
  has(key: NoteKey): boolean {
    return this.entries.has(keyOf(key.library, key.path));
  }
  libraryIds(): string[] {
    return [...new Set([...this.entries.values()].map((e) => e.library))].sort(cmp);
  }
  paths(library: string): string[] {
    const out: string[] = [];
    for (const e of this.entries.values()) if (e.library === library) out.push(e.path);
    return out.sort(cmp);
  }
  scopeOf(key: NoteKey): "local" | "shared" | null {
    return this.entries.get(keyOf(key.library, key.path))?.scope ?? null;
  }

  private sortedVocab(): string[] {
    if (!this.vocab) this.vocab = [...this.postings.keys()].sort(cmp);
    return this.vocab;
  }
  /** entry id -> the fields (bits) in which some word starting with `prefix` stands. */
  private prefixHits(prefix: string): Map<number, number> {
    const v = this.sortedVocab();
    let lo = 0;
    let hi = v.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (v[mid]! < prefix) lo = mid + 1;
      else hi = mid;
    }
    const out = new Map<number, number>();
    for (let i = lo; i < v.length && v[i]!.startsWith(prefix); i++) {
      for (const [id, mask] of this.postings.get(v[i]!)!) out.set(id, (out.get(id) ?? 0) | mask);
    }
    return out;
  }

  search(query: string, filters?: SearchFilters): SearchHit[] {
    const { words, tags } = parseQuery(typeof query === "string" ? query : "");
    const f = normFilters(filters);
    if (!words.length && !tags.length && !f.any) return [];
    const ranked: { e: Entry; cls: number; score: number }[] = [];
    if (words.length) {
      const per = words.map((w) => this.prefixHits(w)).sort((a, b) => a.size - b.size);
      const [first, ...rest] = per;
      for (const [id, m0] of first!) {
        let mask = m0;
        let score = popcount(m0);
        let ok = true;
        for (const p of rest) {
          const m = p.get(id);
          if (m === undefined) {
            ok = false;
            break;
          }
          mask |= m;
          score += popcount(m);
        }
        if (!ok) continue;
        const e = this.byId.get(id)!;
        if (!passes(e, f, tags)) continue;
        ranked.push({ e, cls: lowestBit(mask), score });
      }
      ranked.sort((a, b) => a.cls - b.cls || b.score - a.score || cmp(a.e.titleL, b.e.titleL) || cmp(a.e.path, b.e.path) || cmp(a.e.library, b.e.library));
    } else {
      for (const e of this.entries.values()) if (passes(e, f, tags)) ranked.push({ e, cls: 0, score: 0 });
      ranked.sort((a, b) => cmp(a.e.titleL, b.e.titleL) || cmp(a.e.path, b.e.path) || cmp(a.e.library, b.e.library));
    }
    // Round 2 (review r1 should-fix 2): a hit's match lines are worked out when they are first read (the panel draws the first
    // `RENDER_LIMIT` hits), not for every hit: the count of hits needs only the match, and a big note is scanned only if shown.
    return ranked.map(({ e }) => {
      let lines: { matches: MatchLine[]; matchCount: number } | null = null;
      const get = () => (lines ??= words.length ? matchLines(e, words) : { matches: [], matchCount: 0 });
      return {
        library: e.library,
        path: e.path,
        scope: e.scope,
        title: e.title,
        titleRanges: rangesOf(e.title, words),
        get matches() {
          return get().matches;
        },
        get matchCount() {
          return get().matchCount;
        },
      };
    });
  }

  quickOpen(query: string, opts: { recent?: NoteKey[]; limit?: number } = {}): { hits: QuickHit[]; create: string | null } {
    const limit = opts.limit ?? 20;
    const trimmed = (typeof query === "string" ? query : "").trim();
    const recentRank = new Map<string, number>();
    for (const r of opts.recent ?? []) {
      const k = keyOf(r.library, r.path);
      if (!recentRank.has(k) && this.entries.has(k)) recentRank.set(k, recentRank.size);
    }
    const hitOf = (e: Entry, via: QuickHit["via"], matched: string, ranges: Range[]): QuickHit => ({ library: e.library, path: e.path, scope: e.scope, title: e.title, via, matched, ranges, recent: recentRank.has(keyOf(e.library, e.path)) });
    if (!trimmed) {
      const hits: QuickHit[] = [];
      for (const k of recentRank.keys()) {
        const e = this.entries.get(k)!;
        hits.push(hitOf(e, "recent", e.title, []));
      }
      const rest = [...this.entries.values()].filter((e) => !recentRank.has(keyOf(e.library, e.path)));
      rest.sort((a, b) => cmp(a.titleL, b.titleL) || cmp(a.path, b.path) || cmp(a.library, b.library));
      for (const e of rest) {
        if (hits.length >= limit) break;
        hits.push(hitOf(e, "title", e.title, []));
      }
      return { hits: hits.slice(0, limit), create: null };
    }
    const q = trimmed.toLowerCase();
    const qChars = q.replace(/\s+/g, "");
    const found: { e: Entry; b: QBest; r: number }[] = [];
    let taken = false;
    for (const e of this.entries.values()) {
      if (!taken && (e.titleL === q || e.aliasesL.includes(q) || e.baseL === q || e.baseL.replace(/\.md$/i, "") === q)) taken = true;
      const b = bestOf(e, q, qChars);
      if (b) found.push({ e, b, r: recentRank.get(keyOf(e.library, e.path)) ?? Number.MAX_SAFE_INTEGER });
    }
    found.sort(
      (x, y) =>
        x.b.strength - y.b.strength ||
        FIELD_RANK[x.b.field] - FIELD_RANK[y.b.field] ||
        x.r - y.r ||
        x.b.matched.length - y.b.matched.length ||
        cmp(x.e.titleL, y.e.titleL) ||
        cmp(x.e.path, y.e.path) ||
        cmp(x.e.library, y.e.library),
    );
    return { hits: found.slice(0, limit).map(({ e, b }) => hitOf(e, b.field, b.matched, b.ranges)), create: taken ? null : trimmed };
  }

  private sortedEntries(): Entry[] {
    return [...this.entries.values()].sort((a, b) => cmp(a.library, b.library) || cmp(a.path, b.path));
  }
  snapshot(): unknown {
    return this.sortedEntries().map((e) => [e.library, e.path, e.scope, e.text]);
  }
  serialize(): string {
    return JSON.stringify({
      version: SEARCH_INDEX_VERSION,
      notes: this.sortedEntries().map((e) => [e.library, e.path, e.scope, e.text, e.title, e.aliases, e.tags, e.headings, e.day, e.bodyOffset]),
    });
  }
}

export function createSearchIndex(): SearchIndex {
  return new Index();
}

const isStr = (x: unknown): x is string => typeof x === "string";
const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every(isStr);

/** The cache text back to an index; null (never a throw) for anything but a good file of this version. */
export function loadSearchIndex(serialized: string): SearchIndex | null {
  try {
    if (typeof serialized !== "string" || serialized === "") return null;
    const o: unknown = JSON.parse(serialized);
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const rec = o as Record<string, unknown>;
    if (typeof rec.version !== "number" || rec.version !== SEARCH_INDEX_VERSION) return null;
    if (!Array.isArray(rec.notes)) return null;
    const ix = new Index();
    const seen = new Set<string>();
    for (const n of rec.notes) {
      if (!Array.isArray(n) || n.length !== 10) return null;
      const [library, path, scope, text, title, aliases, tags, headings, day, bodyOffset] = n as unknown[];
      if (!isStr(library) || !library || !isStr(path) || !path || (scope !== "local" && scope !== "shared") || !isStr(text) || !isStr(title)) return null;
      if (!isStrArr(aliases) || !isStrArr(tags) || !isStrArr(headings) || (day !== null && !(isStr(day) && DATE_ONLY.test(day)))) return null;
      const plainLen = text.startsWith("﻿") ? text.length - 1 : text.length;
      if (typeof bodyOffset !== "number" || !Number.isInteger(bodyOffset) || bodyOffset < 0 || bodyOffset > plainLen) return null;
      const k = keyOf(library, path);
      if (seen.has(k)) return null;
      seen.add(k);
      ix.put({ library, path, scope }, text, { title, aliases, tags, headings, day, bodyOffset });
    }
    return ix;
  } catch {
    return null;
  }
}
