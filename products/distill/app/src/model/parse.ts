// SPDX-License-Identifier: AGPL-3.0-only
// Obsidian syntax in the body: links, embeds, tags, aliases, tasks, highlights, quotes, callouts, headings.
// Line numbers are 1-based in the whole file (front-matter lines count, BOM does not).
import type { Note } from "./note";
import { splitText } from "./note";

export interface Link { type: "wiki" | "markdown"; embed: boolean; target: string; heading: string | null; block: string | null; label: string | null; line: number; raw: string }
export interface TagRef { tag: string; line: number }
export interface Task { text: string; done: boolean; line: number }
export interface Heading { level: 1 | 2 | 3 | 4 | 5 | 6; text: string; line: number }
export interface Highlight { text: string; line: number }
export interface Quote { text: string; line: number; endLine: number }
export interface Callout { type: string; title: string; fold: "+" | "-" | null; body: string; line: number; endLine: number }

interface Line { n: number; text: string; code: boolean; masked: string }

const blank = (s: string) => s.replace(/[^\n]/g, " ");

/** Inline code spans replaced by spaces (columns kept). */
function maskInlineCode(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    if (s[i] === "`") {
      let j = i;
      while (s[j] === "`") j++;
      const fence = s.slice(i, j);
      const close = s.indexOf(fence, j);
      let k = close;
      while (k >= 0 && s[k + fence.length] === "`") k = s.indexOf(fence, k + fence.length + 1);
      if (k >= 0) {
        out += blank(s.slice(i, k + fence.length));
        i = k + fence.length;
        continue;
      }
      out += fence;
      i = j;
      continue;
    }
    out += s[i++];
  }
  return out;
}

function bodyOf(src: Note | string): { body: string; offset: number } {
  if (typeof src === "string") return { body: src, offset: 0 };
  const s = splitText(new TextDecoder("utf-8", { ignoreBOM: true }).decode(src.raw));
  if (!s.hasFm) return { body: s.text, offset: 0 };
  const before = s.text.slice(0, s.bodyStart);
  return { body: s.text.slice(s.bodyStart), offset: before.split("\n").length - 1 };
}

function scan(src: Note | string): Line[] {
  const { body, offset } = bodyOf(src);
  if (body === "") return [];
  const raw = body.split("\n").map((l) => l.replace(/\r$/, ""));
  if (raw.length > 1 && raw[raw.length - 1] === "" && body.endsWith("\n")) raw.pop();
  const out: Line[] = [];
  let fence: { ch: string; len: number } | null = null;
  let indented = false;
  let prevBlank = true;
  raw.forEach((text, i) => {
    let code = false;
    const isBlank = text.trim() === "";
    if (fence) {
      code = true;
      const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(text);
      if (m && m[1][0] === fence.ch && m[1].length >= fence.len) fence = null;
    } else {
      const m = /^ {0,3}(`{3,}|~{3,})/.exec(text);
      if (m && !(m[1][0] === "`" && text.slice(m.index + m[0].length).includes("`"))) {
        fence = { ch: m[1][0], len: m[1].length };
        code = true;
        indented = false;
      } else if (indented && (isBlank || /^( {4}|\t)/.test(text))) {
        code = !isBlank;
      } else if (prevBlank && !isBlank && /^( {4}|\t)/.test(text)) {
        indented = true;
        code = true;
      } else {
        indented = false;
      }
    }
    prevBlank = isBlank;
    out.push({ n: offset + i + 1, text, code, masked: code ? blank(text) : maskInlineCode(text) });
  });
  return out;
}

const WIKI = /(!?)\[\[([^[\]\n]*?)\]\]/g;
const MD = /(!?)\[([^[\]\n]*)\]\((<[^>\n]*>|[^)\s]*)(?:\s+"[^"\n]*")?\)/g;

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** A link and where it starts: `col` is the UTF-16 offset of `raw` in its line (the line as written, no line end; T6). */
export interface LinkSpan extends Link { col: number }

export function parseLinks(src: Note | string): Link[] {
  return parseLinkSpans(src).map(({ col, ...link }) => (void col, link));
}

/** `parseLinks` with each link's column, for edits that must touch only the link text (T6 rename). */
export function parseLinkSpans(src: Note | string): LinkSpan[] {
  const out: LinkSpan[] = [];
  for (const l of scan(src)) {
    if (l.code) continue;
    const found: { col: number; link: Link }[] = [];
    let masked = l.masked;
    for (const m of l.masked.matchAll(WIKI)) {
      const inner = m[2];
      const bar = inner.indexOf("|");
      const label = bar >= 0 ? inner.slice(bar + 1) : null;
      const ref = bar >= 0 ? inner.slice(0, bar) : inner;
      const hash = ref.indexOf("#");
      const target = (hash >= 0 ? ref.slice(0, hash) : ref).trim();
      const rest = hash >= 0 ? ref.slice(hash + 1) : null;
      const block = rest !== null && rest.startsWith("^") ? rest.slice(1) : null;
      const heading = rest !== null && block === null ? rest : null;
      found.push({ col: m.index, link: { type: "wiki", embed: m[1] === "!", target, heading, block, label, line: l.n, raw: l.text.slice(m.index, m.index + m[0].length) } });
      masked = masked.slice(0, m.index) + blank(m[0]) + masked.slice(m.index + m[0].length);
    }
    for (const m of masked.matchAll(MD)) {
      let t = m[3];
      if (t.startsWith("<") && t.endsWith(">")) t = t.slice(1, -1);
      if (/^[a-z][a-z0-9+.-]*:/i.test(t)) continue;
      const hash = t.indexOf("#");
      const path = hash >= 0 ? t.slice(0, hash) : t;
      if (path === "") continue;
      const heading = hash >= 0 ? decode(t.slice(hash + 1)) : null;
      found.push({ col: m.index, link: { type: "markdown", embed: m[1] === "!", target: decode(path), heading, block: null, label: m[2] === "" ? null : m[2], line: l.n, raw: l.text.slice(m.index, m.index + m[0].length) } });
    }
    found.sort((a, b) => a.col - b.col);
    for (const f of found) out.push({ ...f.link, col: f.col });
  }
  return out;
}

const URL_RE = /<[^>\s]*>|\b[a-z][a-z0-9+.-]*:\/\/[^\s<>)\]]*/gi;
const TAG_RE = /(?<=^|[\s([{,;"'])#([\p{L}\p{M}\p{N}_\-/]+)/gu;

function tagMask(masked: string): string {
  return masked
    .replace(URL_RE, blank)
    .replace(WIKI, blank)
    .replace(MD, (m) => { const i = m.indexOf("]("); return m.slice(0, i) + blank(m.slice(i)); });
}

export function parseTags(src: Note | string): TagRef[] {
  const out: TagRef[] = [];
  for (const l of scan(src)) {
    if (l.code) continue;
    for (const m of tagMask(l.masked).matchAll(TAG_RE)) {
      const tag = m[1].replace(/\/+$/, "");
      if (tag === "" || !/[^\d/]/.test(tag)) continue;
      out.push({ tag, line: l.n });
    }
  }
  return out;
}

const fmList = (v: unknown, comma: boolean): string[] => {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string");
  if (typeof v === "string") return comma ? v.split(",") : [v];
  return [];
};

export function collectTags(note: Note): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (t: string) => {
    const k = t.toLowerCase();
    if (t === "" || seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };
  for (const t of fmList(note.frontMatter?.tags, true)) add(t.trim().replace(/^#/, ""));
  for (const t of parseTags(note)) add(t.tag);
  return out;
}

export function parseAliases(note: Note): string[] {
  return fmList(note.frontMatter?.aliases, false);
}

export function parseTasks(src: Note | string): Task[] {
  const out: Task[] = [];
  for (const l of scan(src)) {
    if (l.code) continue;
    const m = /^\s*(?:>\s?)*\s*[-*+] \[([ xX])\] (.*)$/.exec(l.text);
    if (m) out.push({ text: m[2].trim(), done: m[1] !== " ", line: l.n });
  }
  return out;
}

export function parseHighlights(src: Note | string): Highlight[] {
  const out: Highlight[] = [];
  for (const l of scan(src)) {
    if (l.code) continue;
    for (const m of l.masked.matchAll(/==([^=]+)==/g)) out.push({ text: l.text.slice(m.index + 2, m.index + 2 + m[1].length), line: l.n });
  }
  return out;
}

export function parseHeadings(src: Note | string): Heading[] {
  const out: Heading[] = [];
  for (const l of scan(src)) {
    if (l.code) continue;
    const m = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/.exec(l.text);
    if (!m) continue;
    const text = (m[2] ?? "").replace(/(^|[ \t]+)#+[ \t]*$/, "").trim();
    if (text === "") continue;
    out.push({ level: m[1].length as Heading["level"], text, line: l.n });
  }
  return out;
}

const QUOTE = /^ {0,3}>/;
const strip = (s: string) => s.replace(/^ {0,3}> ?/, "");
const CALLOUT = /^\[!([^\]\s]+)\]([+-]?)(?:[ \t]+(.*))?$/;

function blocks(src: Note | string): Line[][] {
  const out: Line[][] = [];
  let cur: Line[] | null = null;
  for (const l of scan(src)) {
    if (!l.code && QUOTE.test(l.text)) {
      if (!cur) out.push((cur = []));
      cur.push(l);
    } else cur = null;
  }
  return out;
}

export function parseQuotes(src: Note | string): Quote[] {
  return blocks(src)
    .filter((b) => !CALLOUT.test(strip(b[0].text).trim()))
    .map((b) => ({ text: b.map((l) => strip(l.text)).join("\n"), line: b[0].n, endLine: b[b.length - 1].n }));
}

export function parseCallouts(src: Note | string): Callout[] {
  const out: Callout[] = [];
  for (const b of blocks(src)) {
    const m = CALLOUT.exec(strip(b[0].text).trim());
    if (!m) continue;
    out.push({
      type: m[1].toLowerCase(),
      title: (m[3] ?? "").trim(),
      fold: m[2] === "" ? null : (m[2] as "+" | "-"),
      body: b.slice(1).map((l) => strip(l.text)).join("\n"),
      line: b[0].n,
      endLine: b[b.length - 1].n,
    });
  }
  return out;
}
