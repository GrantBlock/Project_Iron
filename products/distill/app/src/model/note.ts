// SPDX-License-Identifier: AGPL-3.0-only
// Read and write a note file without losing a byte the user wrote. Only keys Distill changes are rewritten.
import { isMap, isScalar, isSeq, parseDocument, stringify } from "yaml";
import { newId, isValidId } from "./ids";
import { noteFrontMatterSchema } from "./schema";

export type Ai = "manual" | "enabled";
export interface NoteIssue { key: string; message: string }

export interface Note {
  raw: Uint8Array;
  frontMatter: Record<string, unknown> | null;
  body: string;
  id: string | null;
  ai: Ai;
  issues: NoteIssue[];
}

const BOM = "﻿";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

/** The parts of a note's text. `fmStart..fmEnd` is the YAML between the fences; `bodyStart` is where the body begins. */
export interface Split {
  bom: string;
  text: string; // text without BOM
  hasFm: boolean;
  fmStart: number;
  fmEnd: number;
  bodyStart: number;
  eol: string;
  data: Record<string, unknown> | null;
}

function lineEnd(text: string): string {
  const i = text.indexOf("\n");
  return i > 0 && text[i - 1] === "\r" ? "\r\n" : "\n";
}

export function splitText(full: string): Split {
  const bom = full.startsWith(BOM) ? BOM : "";
  const text = full.slice(bom.length);
  const none: Split = { bom, text, hasFm: false, fmStart: 0, fmEnd: 0, bodyStart: 0, eol: lineEnd(text), data: null };
  const first = /^---[ \t]*(\r?\n)/.exec(text);
  if (!first) return none;
  const fmStart = first[0].length;
  const re = /^(---|\.\.\.)[ \t]*(\r?\n|$)/gm;
  re.lastIndex = fmStart;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index < fmStart) continue;
    if (m.index !== 0 && text[m.index - 1] !== "\n") continue;
    const fmEnd = m.index;
    const yamlText = text.slice(fmStart, fmEnd);
    let data: Record<string, unknown>;
    try {
      const doc = parseDocument(yamlText);
      if (doc.errors.length) return none;
      if (doc.contents === null) data = {};
      else if (isMap(doc.contents)) data = (doc.toJS() as Record<string, unknown> | null) ?? {};
      else return none;
    } catch {
      return none;
    }
    return { bom, text, hasFm: true, fmStart, fmEnd, bodyStart: m.index + m[0].length, eol: first[1], data };
  }
  return none;
}

function build(raw: Uint8Array, full: string): Note {
  const s = splitText(full);
  const fm = s.data;
  const issues: NoteIssue[] = [];
  if (fm) {
    const r = noteFrontMatterSchema.safeParse(fm);
    if (!r.success) for (const i of r.error.issues) issues.push({ key: String(i.path[0] ?? ""), message: i.message });
  }
  return {
    raw,
    frontMatter: fm,
    body: s.hasFm ? s.text.slice(s.bodyStart) : s.text,
    id: fm && isValidId(fm.id) ? (fm.id as string) : null,
    ai: fm?.ai === "enabled" ? "enabled" : "manual",
    issues,
  };
}

export function parseNote(bytes: Uint8Array): Note {
  const raw = bytes.slice();
  return build(raw, decoder.decode(raw));
}

export function serializeNote(note: Note): Uint8Array {
  return note.raw.slice();
}

/**
 * A note's bytes and their decoded text, edited together. Edits are given as text offsets and applied to the bytes by
 * splicing, so every byte outside an edited range is kept as written, including bytes that are not valid UTF-8
 * (they decode to U+FFFD, which would not encode back to the same bytes).
 */
interface Doc { raw: Uint8Array; full: string }

const docOf = (note: Note): Doc => ({ raw: note.raw, full: decoder.decode(note.raw) });

/** Byte index just after the n-th LF (0 => 0). LF bytes always decode to "\n" one for one, so line starts line up. */
function lineStartByte(raw: Uint8Array, n: number): number {
  let i = 0;
  for (let seen = 0; seen < n; seen++) {
    const j = raw.indexOf(0x0a, i);
    if (j < 0) return raw.length;
    i = j + 1;
  }
  return i;
}

/** The byte offset for text offset `off`, measured from the nearer line boundary through text that holds no U+FFFD. */
function byteAt(d: Doc, off: number): number {
  const ls = d.full.lastIndexOf("\n", off - 1) + 1;
  let n = 0;
  for (let i = d.full.indexOf("\n"); i >= 0 && i < ls; i = d.full.indexOf("\n", i + 1)) n++;
  const lsB = lineStartByte(d.raw, n);
  const before = d.full.slice(ls, off);
  if (!before.includes("\uFFFD")) return lsB + encoder.encode(before).length;
  const nl = d.full.indexOf("\n", off);
  const le = nl < 0 ? d.full.length : nl;
  const leB = nl < 0 ? d.raw.length : lineStartByte(d.raw, n + 1) - 1;
  return leB - encoder.encode(d.full.slice(off, le)).length;
}

/** Replace text `start..end` with `text`, in both the bytes and the text. */
function splice(d: Doc, start: number, end: number, text: string): Doc {
  const a = byteAt(d, start), b = end === start ? a : byteAt(d, end);
  const mid = encoder.encode(text);
  const raw = new Uint8Array(a + mid.length + d.raw.length - b);
  raw.set(d.raw.subarray(0, a), 0);
  raw.set(mid, a);
  raw.set(d.raw.subarray(b), a + mid.length);
  return { raw, full: d.full.slice(0, start) + text + d.full.slice(end) };
}

const done = (d: Doc): Note => parseNote(d.raw);

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

function scalarText(v: unknown, flow: boolean): string {
  if (typeof v === "string" && flow && /[,[\]{}]/.test(v)) return JSON.stringify(v);
  return stringify(v, { lineWidth: 0 }).replace(/\n$/, "");
}

function keyText(k: string): string {
  return scalarText(k, true);
}

function valueLines(key: string, v: unknown, style: "flow" | "block" | null, indent: string, eol: string): string {
  const k = keyText(key);
  if (Array.isArray(v) && v.every((x) => x === null || typeof x !== "object")) {
    if (style === "block" && v.length) return k + ":" + v.map((x) => eol + indent + "- " + scalarText(x, false)).join("");
    return `${k}: [${v.map((x) => scalarText(x, true)).join(", ")}]`;
  }
  if (v !== null && typeof v === "object") {
    return stringify({ [key]: v }, { lineWidth: 0 }).replace(/\n$/, "").split("\n").join(eol);
  }
  return `${k}: ${scalarText(v, false)}`;
}

interface KeySpan { key: string; start: number; end: number; style: "flow" | "block" | null; indent: string }

/** Offsets (in the YAML text) of each top-level key's lines, trailing blank and comment lines excluded. */
function keySpans(yamlText: string): KeySpan[] {
  const doc = parseDocument(yamlText);
  if (!isMap(doc.contents)) return [];
  const items = doc.contents.items;
  const starts = items.map((p) => {
    const r = (p.key as { range?: [number, number, number] } | null)?.range;
    const off = r ? r[0] : 0;
    return yamlText.lastIndexOf("\n", off - 1) + 1;
  });
  return items.map((p, i) => {
    const start = starts[i];
    const next = i + 1 < starts.length ? starts[i + 1] : yamlText.length;
    const lines = yamlText.slice(start, next).split(/(?<=\n)/);
    while (lines.length > 1 && /^(\s*|#.*)\r?\n?$/.test(lines[lines.length - 1].replace(/\r?\n$/, ""))) lines.pop();
    let end = start + lines.join("").length;
    // the span covers the key's text without its final line end
    const tail = yamlText.slice(start, end);
    const nl = /\r?\n$/.exec(tail);
    if (nl) end -= nl[0].length;
    const v = p.value;
    let style: KeySpan["style"] = null;
    let indent = "  ";
    if (isSeq(v)) {
      style = v.flow ? "flow" : "block";
      const m = /\n([ \t]*)- /.exec(yamlText.slice(start, end));
      if (m) indent = m[1];
    }
    const key = isScalar(p.key) ? String(p.key.value) : String(p.key);
    return { key, start, end, style, indent };
  });
}

/** Set (or with `undefined`, remove) top-level front-matter keys, rewriting only those keys' lines. */
export function updateFrontMatter(note: Note, changes: Record<string, unknown>): Note {
  let d = docOf(note);
  const s = splitText(d.full);
  const base = s.bom.length; // text offsets below are in `s.text`; the BOM is first in `d.full`
  const entries = Object.entries(changes);
  if (!s.hasFm) {
    const add = entries.filter(([, v]) => v !== undefined);
    if (!add.length) return done(d);
    const eol = lineEnd(s.text);
    const block = "---" + eol + add.map(([k, v]) => valueLines(k, v, null, "  ", eol) + eol).join("") + "---" + eol;
    return done(splice(d, base, base, block));
  }
  const eol = s.eol;
  const yamlStart = base + s.fmStart;
  let yamlText = s.text.slice(s.fmStart, s.fmEnd);
  const current = s.data ?? {};
  for (const [key, v] of entries) {
    const has = Object.prototype.hasOwnProperty.call(current, key);
    if (has && deepEqual(current[key], v)) continue;
    if (!has && v === undefined) continue;
    const span = keySpans(yamlText).find((sp) => sp.key === key);
    let start: number, end: number, text: string;
    if (span) {
      start = span.start;
      end = span.end;
      if (v === undefined) {
        const nl = /^\r?\n/.exec(yamlText.slice(end));
        if (nl) end += nl[0].length;
        text = "";
      } else {
        text = valueLines(key, v, span.style ?? null, span.indent, eol);
      }
    } else {
      start = end = yamlText.length;
      text = (yamlText !== "" && !yamlText.endsWith("\n") ? eol : "") + valueLines(key, v, null, "  ", eol) + eol;
    }
    d = splice(d, yamlStart + start, yamlStart + end, text);
    yamlText = yamlText.slice(0, start) + text + yamlText.slice(end);
    current[key] = v;
  }
  return done(d);
}

/** Prepare a note for saving: id (ULID, kept), created (only if missing), updated (always). */
export function stampForSave(note: Note, now: string, makeId: () => string = newId): Note {
  const fm = note.frontMatter;
  if (!fm) return updateFrontMatter(note, { id: makeId(), created: now, updated: now });
  const changes: Record<string, unknown> = {};
  if (!isValidId(fm.id)) {
    const hadId = fm.id !== undefined && fm.id !== null;
    changes.id = makeId();
    if (hadId) changes["distill-old-id"] = typeof fm.id === "string" ? fm.id : String(fm.id);
  }
  if (fm.created === undefined) changes.created = now;
  changes.updated = now;
  return updateFrontMatter(note, changes);
}

/** Replace only the body; front-matter bytes (or their absence) and BOM unchanged. */
export function setBody(note: Note, body: string): Note {
  const d = docOf(note);
  const s = splitText(d.full);
  const start = s.bom.length + (s.hasFm ? s.bodyStart : 0);
  return done(splice(d, start, d.full.length, body));
}
