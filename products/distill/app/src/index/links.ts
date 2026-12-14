// SPDX-License-Identifier: AGPL-3.0-only
// The per-library link index (T6): notes by path, title, aliases, headings, outgoing links with their lines, tags with counts.
// Pure and rebuildable from the files at any time; the app keeps one per library from store events (src/index/appIndex.ts).
// Resolution follows Obsidian (test/T6-CONTRACT.md "Resolution"): path, file name, alias; duplicates by nearest folder.
import { collectTags, parseAliases, parseHeadings, parseLinkSpans, parseNote, splitText, titleOf, type Heading, type LinkSpan, type Note } from "../model";
import { lineAnchor } from "../ai/collect";

export interface LinkRef { target: string; heading?: string | null; block?: string | null; type?: "wiki" | "markdown" }
export interface IndexedLink { line: number; lineText: string; type: "wiki" | "markdown"; embed: boolean; raw: string; target: string; heading: string | null; block: string | null; label: string | null }
export interface IndexedNote { path: string; id: string | null; title: string; aliases: string[]; tags: string[]; headings: Heading[]; links: IndexedLink[] }
export type Resolution =
  | { status: "resolved"; path: string; via: "name" | "alias" | "path"; anchor: "none" | "found" | "missing"; line: number | null }
  | { status: "unresolved" };
export interface Backlink { from: string; line: number; lineText: string }
export interface Counts { notes: number; links: number; unresolved: number; tags: Record<string, number> }
export interface LinkIndex {
  update(path: string, source: string | Uint8Array | null): void;
  move(from: string, to: string): void;
  notes(): IndexedNote[];
  note(path: string): IndexedNote | undefined;
  resolve(from: string, link: LinkRef): Resolution;
  backlinks(path: string): Backlink[];
  tagCounts(): Record<string, number>;
  counts(): Counts;
  edges(): { from: string; to: string | null; line: number }[];
  snapshot(): unknown;
}
export interface LibraryIndex { id: string; index: LinkIndex }

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { ignoreBOM: true });
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const lower = (s: string): string => s.toLowerCase();

/** A link to a file that is not a note: an extension (1 to 5 letters or digits, at least one letter) other than `md`. */
export function isAttachmentTarget(target: string): boolean {
  const base = target.split("/").pop() ?? target;
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(base.trim());
  return !!m && /[A-Za-z]/.test(m[1]) && lower(m[1]) !== "md";
}

export const stemOf = (path: string): string => (path.split("/").pop() ?? path).replace(/\.md$/i, "");
export const folderOf = (path: string): string => path.split("/").slice(0, -1).join("/");
export const pathKey = (path: string): string => lower(path.replace(/\.md$/i, ""));
const folderParts = (path: string): string[] => path.split("/").slice(0, -1);
const normHeading = (s: string): string => lower(s.trim().replace(/\s+/g, " "));

/** Normalise `a/./b/../c` to `a/c`; `null` when it climbs above the root. */
export function normalizePath(p: string): string | null {
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(seg);
  }
  return out.join("/");
}

interface Entry { note: IndexedNote; key: string; stem: string; blocks: Map<string, number>; spans: LinkSpan[]; bytes: Uint8Array }

/** Parse one note file into what the index holds. `spans` keep the link columns for rename (not part of the snapshot). */
export function indexNote(path: string, source: string | Uint8Array): Entry {
  const bytes = typeof source === "string" ? enc.encode(source) : source;
  const note: Note = parseNote(bytes);
  const text = splitText(dec.decode(bytes));
  const lines = text.text.split("\n").map((l) => l.replace(/\r$/, ""));
  const spans = parseLinkSpans(note).filter((l) => !isAttachmentTarget(l.target));
  const links: IndexedLink[] = spans.map((l) => ({ line: l.line, lineText: lines[l.line - 1] ?? "", type: l.type, embed: l.embed, raw: l.raw, target: l.target, heading: l.heading, block: l.block, label: l.label }));
  const blocks = new Map<string, number>();
  const bodyFrom = text.hasFm ? text.text.slice(0, text.bodyStart).split("\n").length - 1 : 0;
  lines.forEach((l, i) => {
    if (i < bodyFrom) return;
    const m = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/.exec(l);
    if (m && !blocks.has(lower(m[1]))) blocks.set(lower(m[1]), i + 1);
  });
  const fileName = path.split("/").pop() ?? path;
  const indexed: IndexedNote = {
    path,
    id: note.id,
    title: titleOf(note, fileName),
    aliases: parseAliases(note),
    tags: collectTags(note).map(lower),
    headings: parseHeadings(note),
    links,
  };
  return { note: indexed, key: pathKey(path), stem: lower(stemOf(path)), blocks, spans, bytes };
}

/** Sort candidates as the contract's rule 6: own folder, longest common folder path, fewest folders, path order. */
function nearest(from: string, paths: string[]): string {
  if (paths.length === 1) return paths[0];
  const own = folderOf(from);
  const fp = folderParts(from);
  const common = (p: string): number => {
    const pp = folderParts(p);
    let i = 0;
    while (i < fp.length && i < pp.length && fp[i] === pp[i]) i++;
    return i;
  };
  return paths.slice().sort((a, b) => {
    const sa = folderOf(a) === own ? 1 : 0;
    const sb = folderOf(b) === own ? 1 : 0;
    if (sa !== sb) return sb - sa;
    const ca = common(a);
    const cb = common(b);
    if (ca !== cb) return cb - ca;
    const da = folderParts(a).length;
    const db = folderParts(b).length;
    if (da !== db) return da - db;
    return cmp(a, b);
  })[0];
}

class Index implements LinkIndex {
  private entries = new Map<string, Entry>();
  private maps: { byKey: Map<string, string>; byName: Map<string, string[]>; byAlias: Map<string, string[]> } | null = null;
  private resolved: Map<string, (string | null)[]> | null = null;

  constructor(files?: Record<string, string | Uint8Array>) {
    if (files) for (const [p, s] of Object.entries(files)) this.entries.set(p, indexNote(p, s));
  }

  private dirty(): void {
    this.maps = null;
    this.resolved = null;
  }

  update(path: string, source: string | Uint8Array | null): void {
    if (source === null) {
      if (this.entries.delete(path)) this.dirty();
      return;
    }
    this.entries.set(path, indexNote(path, source));
    this.dirty();
  }

  move(from: string, to: string): void {
    const e = this.entries.get(from);
    if (!e || from === to) return;
    this.entries.delete(from);
    this.entries.set(to, indexNote(to, e.bytes));
    this.dirty();
  }

  entry(path: string): Entry | undefined {
    return this.entries.get(path);
  }

  paths(): string[] {
    return [...this.entries.keys()].sort(cmp);
  }

  notes(): IndexedNote[] {
    return this.paths().map((p) => this.entries.get(p)!.note);
  }

  note(path: string): IndexedNote | undefined {
    return this.entries.get(path)?.note;
  }

  private lookup() {
    if (this.maps) return this.maps;
    const byKey = new Map<string, string>();
    const byName = new Map<string, string[]>();
    const byAlias = new Map<string, string[]>();
    const push = (m: Map<string, string[]>, k: string, p: string) => {
      const a = m.get(k);
      if (a) {
        if (!a.includes(p)) a.push(p);
      } else m.set(k, [p]);
    };
    for (const p of this.paths()) {
      const e = this.entries.get(p)!;
      if (!byKey.has(e.key)) byKey.set(e.key, p);
      push(byName, e.stem, p);
      for (const a of e.note.aliases) if (a.trim() !== "") push(byAlias, lower(a.trim()), p);
    }
    this.maps = { byKey, byName, byAlias };
    return this.maps;
  }

  /** Which note a link reaches, without the anchor. */
  private target(from: string, link: LinkRef): { path: string; via: "name" | "alias" | "path" } | null {
    let t = link.target.trim();
    if (t === "") return this.entries.has(from) ? { path: from, via: "path" } : null;
    t = t.replace(/\.md$/i, "");
    const { byKey, byName, byAlias } = this.lookup();
    if (t.startsWith("/")) {
      const n = normalizePath(t);
      const p = n === null ? undefined : byKey.get(lower(n));
      return p ? { path: p, via: "path" } : null;
    }
    if (link.type === "markdown") {
      const segs = t.split("/");
      const dotted = segs.some((s) => s === "." || s === "..");
      const own = folderOf(from);
      const rel = normalizePath(own ? `${own}/${t}` : t);
      const p1 = rel === null ? undefined : byKey.get(lower(rel));
      if (p1) return { path: p1, via: "path" };
      const root = normalizePath(t);
      const p2 = dotted || root === null ? undefined : byKey.get(lower(root));
      if (p2) return { path: p2, via: "path" };
      if (dotted) return null;
    }
    if (t.includes("/")) {
      const k = lower(t);
      const c = this.paths().filter((p) => {
        const key = this.entries.get(p)!.key;
        return key === k || key.endsWith("/" + k);
      });
      return c.length ? { path: nearest(from, c), via: "path" } : null;
    }
    const names = byName.get(lower(t));
    if (names?.length) return { path: nearest(from, names), via: "name" };
    const aliases = byAlias.get(lower(t));
    if (aliases?.length) return { path: nearest(from, aliases), via: "alias" };
    return null;
  }

  resolve(from: string, link: LinkRef): Resolution {
    const hit = this.target(from, link);
    if (!hit) return { status: "unresolved" };
    const e = this.entries.get(hit.path)!;
    let anchor: "none" | "found" | "missing" = "none";
    let line: number | null = null;
    if (link.block) {
      const l = e.blocks.get(lower(link.block.trim()));
      anchor = l === undefined ? "missing" : "found";
      line = l ?? null;
    } else if (link.heading !== null && link.heading !== undefined && link.heading.trim() !== "") {
      const want = normHeading(link.heading.replace(/(^|[ \t]+)#+[ \t]*$/, ""));
      const h = e.note.headings.find((x) => normHeading(x.text) === want);
      // T10 (A, ISSUES 74): a fragment that names no heading and is `L<n>` is line n of the file (Collect actions' links back).
      const n = h ? null : lineAnchor(link.heading);
      anchor = h || n !== null ? "found" : "missing";
      line = h ? h.line : n;
    }
    return { status: "resolved", path: hit.path, via: hit.via, anchor, line };
  }

  private targets(): Map<string, (string | null)[]> {
    if (this.resolved) return this.resolved;
    const out = new Map<string, (string | null)[]>();
    for (const p of this.paths()) {
      out.set(p, this.entries.get(p)!.note.links.map((l) => this.target(p, l)?.path ?? null));
    }
    this.resolved = out;
    return out;
  }

  backlinks(path: string): Backlink[] {
    const out: Backlink[] = [];
    const t = this.targets();
    for (const p of this.paths()) {
      if (p === path) continue;
      const n = this.entries.get(p)!.note;
      const to = t.get(p)!;
      let last = -1;
      n.links.forEach((l, i) => {
        if (to[i] !== path || l.line === last) return;
        last = l.line;
        out.push({ from: p, line: l.line, lineText: l.lineText });
      });
    }
    return out;
  }

  tagCounts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const p of this.paths()) for (const tag of new Set(this.entries.get(p)!.note.tags)) out[tag] = (out[tag] ?? 0) + 1;
    return out;
  }

  counts(): Counts {
    let links = 0;
    let unresolved = 0;
    for (const to of this.targets().values()) {
      links += to.length;
      unresolved += to.filter((x) => x === null).length;
    }
    return { notes: this.entries.size, links, unresolved, tags: this.tagCounts() };
  }

  edges(): { from: string; to: string | null; line: number }[] {
    const out: { from: string; to: string | null; line: number }[] = [];
    const t = this.targets();
    for (const p of this.paths()) {
      const to = t.get(p)!;
      this.entries.get(p)!.note.links.forEach((l, i) => out.push({ from: p, to: to[i], line: l.line }));
    }
    return out;
  }

  snapshot(): unknown {
    return JSON.parse(JSON.stringify({ notes: this.notes(), edges: this.edges() }));
  }
}

export function createLinkIndex(notes?: Record<string, string | Uint8Array>): LinkIndex {
  return new Index(notes);
}

/** The internal entry of a note (its link columns), for `planRename`; `undefined` for an index not made here. */
export function entryOf(index: LinkIndex, path: string): Entry | undefined {
  return index instanceof Index ? index.entry(path) : undefined;
}

export function resolveAcross(libs: LibraryIndex[], from: { library: string; path: string }, link: LinkRef): Resolution & { library?: string } {
  const own = libs.find((l) => l.id === from.library);
  if (own) {
    const r = own.index.resolve(from.path, link);
    if (r.status === "resolved") return { ...r, library: own.id };
  }
  if (link.target.trim() === "") return { status: "unresolved" };
  for (const l of libs) {
    if (l === own) continue;
    const r = l.index.resolve(from.path, link);
    if (r.status === "resolved") return { ...r, library: l.id };
  }
  return { status: "unresolved" };
}

export function countsAcross(libs: LibraryIndex[]): Counts {
  const out: Counts = { notes: 0, links: 0, unresolved: 0, tags: {} };
  for (const lib of libs) {
    const c = lib.index.counts();
    out.notes += c.notes;
    out.links += c.links;
    for (const [k, v] of Object.entries(c.tags)) out.tags[k] = (out.tags[k] ?? 0) + v;
    if (c.unresolved === 0) continue;
    for (const n of lib.index.notes()) {
      for (const l of n.links) {
        if (lib.index.resolve(n.path, l).status === "resolved") continue;
        if (resolveAcross(libs, { library: lib.id, path: n.path }, l).status === "unresolved") out.unresolved++;
      }
    }
  }
  return out;
}

export function backlinksAcross(libs: LibraryIndex[], target: { library: string; path: string }): { library: string; from: string; line: number; lineText: string }[] {
  const out: { library: string; from: string; line: number; lineText: string }[] = [];
  for (const lib of libs) {
    if (lib.id === target.library) {
      for (const b of lib.index.backlinks(target.path)) out.push({ library: lib.id, ...b });
      continue;
    }
    for (const n of lib.index.notes()) {
      let last = -1;
      for (const l of n.links) {
        if (l.line === last) continue;
        if (lib.index.resolve(n.path, l).status === "resolved") continue;
        const r = resolveAcross(libs, { library: lib.id, path: n.path }, l);
        if (r.status === "resolved" && r.library === target.library && r.path === target.path) {
          last = l.line;
          out.push({ library: lib.id, from: n.path, line: l.line, lineText: l.lineText });
        }
      }
    }
  }
  return out;
}
