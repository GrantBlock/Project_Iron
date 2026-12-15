// SPDX-License-Identifier: AGPL-3.0-only
// T10: the pure side of Distill's AI (test/T10-CONTRACT.md "Names used by Vitest"): the five actions, which service answers, the
// request body, the AI notes file (`<note>.assets/ai-notes.md`, plain Markdown, newest first), the `> [!ai]` callout of Insert into
// note, and Suggest title and tags' cut to five tags. No I/O, no clock except the Date passed in.

export type AiAction = "summarize" | "extract-actions" | "condense-frag" | "suggest" | "distill-selection" | "transcript";
export type AiService = "core" | "claude";
export type AiMode = AiService | "none";

/** The menu's order and the design's labels. */
export const AI_ACTIONS: readonly { id: AiAction; label: string }[] = Object.freeze([
  { id: "summarize", label: "Summarize" },
  { id: "extract-actions", label: "Extract actions" },
  { id: "condense-frag", label: "Condense Frag session" },
  { id: "suggest", label: "Suggest title and tags" },
  { id: "distill-selection", label: "Distill selection" },
]);
/** T16 (A): a transcript is an AI notes entry with its own action, never in the menu. */
const ENTRY_ONLY: readonly { id: AiAction; label: string }[] = [{ id: "transcript", label: "Transcript" }];
const LABELS = new Map<string, AiAction>([...AI_ACTIONS, ...ENTRY_ONLY].map((a) => [a.label, a.id]));
export const actionLabel = (id: AiAction): string => [...AI_ACTIONS, ...ENTRY_ONLY].find((a) => a.id === id)?.label ?? id;

export const SERVICE_LABEL: Record<AiService, string> = { core: "Netting core", claude: "Claude" };
const SERVICES = new Map<string, AiService>([
  ["Netting core", "core"],
  ["Claude", "claude"],
]);

/** One function decides (T10-2): a reachable host wins, else the device's Claude connection, else no AI. */
export function aiAvailability(s: { host: boolean; claude: boolean }): { mode: AiMode; label: string | null } {
  if (s.host) return { mode: "core", label: SERVICE_LABEL.core };
  if (s.claude) return { mode: "claude", label: SERVICE_LABEL.claude };
  return { mode: "none", label: null };
}

export interface AiRequest { action: AiAction; noteId: string; selection?: string; input: string }
/** The body of `POST /ai/run`: `selection` only when it is a non-empty string. */
export function aiRequest(i: { action: AiAction; noteId: string; selection?: string; input: string }): AiRequest {
  return typeof i.selection === "string" && i.selection !== "" ? { action: i.action, noteId: i.noteId, selection: i.selection, input: i.input } : { action: i.action, noteId: i.noteId, input: i.input };
}

/** (A) The front matter id when it is a non-empty string, else `<library>:<path>`. */
export function noteIdOf(i: { id?: unknown; library: string; path: string }): string {
  return typeof i.id === "string" && i.id !== "" ? i.id : `${i.library}:${i.path}`;
}

/** "A/B.md" -> "A/B.assets/ai-notes.md". */
export function aiNotesPath(notePath: string): string {
  return `${notePath.replace(/\.md$/i, "")}.assets/ai-notes.md`;
}

const two = (n: number) => String(n).padStart(2, "0");
/** Local time, "YYYY-MM-DD HH:MM". */
export function aiTime(d: Date): string {
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export interface AiEntry { action: AiAction; service: AiService; time: string; text: string; from?: string }

export const ENTRY_MARKER = "<!-- ai-note -->";
const lf = (s: string) => s.replace(/\r\n?/g, "\n");
const cleanText = (s: string) => lf(s).replace(/\n+$/, "");
const heading = (e: AiEntry) => `${actionLabel(e.action)} · ${SERVICE_LABEL[e.service]} · ${e.time}`;
/** The original of a Distill selection as a JSON string; "-->" never ends the comment early. */
// Review r2 must-fix: U+2028 / U+2029 are written as JSON escapes, so the line holds no separator but "\n" ever does.
const fromLine = (from: string) => `<!-- ai-from: ${JSON.stringify(lf(from)).replace(/-->/g, "--\\u003e").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")} -->`;

/**
 * Review r1 should-fix 1: a text line that looks like the marker (in any spacing, or already escaped) gets one more leading "\\", so an
 * answer can never start, forge or split an entry; `unescapeText` takes exactly one off again, so the text comes back as it was.
 */
const MARKERISH = /^\\*[ \t]*<!--[ \t]*ai-note[ \t]*-->/;
const escapeText = (t: string) => t.split("\n").map((l) => (MARKERISH.test(l) ? `\\${l}` : l)).join("\n");
const unescapeText = (t: string) => t.split("\n").map((l) => (l.startsWith("\\") && MARKERISH.test(l) ? l.slice(1) : l)).join("\n");

export function formatEntry(e: AiEntry): string {
  return `${ENTRY_MARKER}\n## ${heading(e)}\n${e.from !== undefined ? fromLine(e.from) + "\n" : ""}\n${escapeText(cleanText(e.text))}\n`;
}

/** Newest first: the new entry, a blank line, then the file as it was. */
export function addEntry(file: string, e: AiEntry): string {
  return file.trim() === "" ? formatEntry(e) : `${formatEntry(e)}\n${file}`;
}

interface Segment { start: number; end: number; entry: AiEntry | null }
const HEAD_RE = /^## (.+?) · (Netting core|Claude) · (.+)$/;
const FROM_RE = /^<!-- ai-from: (".*") -->$/;

function parseChunk(chunk: string): AiEntry | null {
  const lines = lf(chunk).split("\n");
  // lines[0] is the marker
  const h = HEAD_RE.exec(lines[1] ?? "");
  if (!h) return null;
  const action = LABELS.get(h[1]!);
  const service = SERVICES.get(h[2]!);
  if (!action || !service) return null;
  let i = 2;
  let from: string | undefined;
  const f = FROM_RE.exec(lines[i] ?? "");
  if (f) {
    try {
      const v = JSON.parse(f[1]!) as unknown;
      if (typeof v === "string") from = v;
    } catch {
      /* a damaged from line: the entry stays, without its original */
    }
    i++;
  }
  if ((lines[i] ?? "") === "") i++;
  const text = unescapeText(lines.slice(i).join("\n").replace(/\n+$/, ""));
  const e: AiEntry = { action, service, time: h[3]!.trim(), text };
  if (from !== undefined) e.from = from;
  return e;
}

/** Where each entry starts and ends in the file (a line that is exactly the marker starts one). */
function segments(file: string): Segment[] {
  // Review r2 must-fix: only "\n" (with an optional "\r") ends a line here; a regex's multiline ^ and $ would also break at U+2028 / U+2029.
  const starts: number[] = [];
  for (let at = 0; at <= file.length; ) {
    const nl = file.indexOf("\n", at);
    const end = nl < 0 ? file.length : nl;
    const line = file.slice(at, end);
    if (line === ENTRY_MARKER || line === `${ENTRY_MARKER}\r`) starts.push(at);
    if (nl < 0) break;
    at = nl + 1;
  }
  return starts.map((s, i) => {
    const end = i + 1 < starts.length ? starts[i + 1]! : file.length;
    return { start: s, end, entry: parseChunk(file.slice(s, end)) };
  });
}

/** The entries in file order (newest first). A chunk whose heading is not an entry heading is skipped (A). */
export function parseAiNotes(file: string): AiEntry[] {
  return segments(file).flatMap((s) => (s.entry ? [s.entry] : []));
}

/** Drop entry `index` (as parseAiNotes counts); every other byte stays. Out of range: unchanged. */
export function removeEntry(file: string, index: number): string {
  const segs = segments(file).filter((s) => s.entry);
  if (!Number.isInteger(index) || index < 0 || index >= segs.length) return file;
  const s = segs[index]!;
  if (s.end < file.length) return file.slice(0, s.start) + file.slice(s.end);
  // The last entry: the blank line that separated it from the one before goes with it.
  let head = file.slice(0, s.start);
  if (/\r?\n\r?\n$/.test(head)) head = head.replace(/\r?\n$/, "");
  return head;
}

/** Insert into note (SPEC O7): a `> [!ai]` callout; Distill selection inserts the rewrite only. No trailing newline. */
export function aiCallout(e: AiEntry): string {
  const body = cleanText(e.text)
    .split("\n")
    .map((l) => (l === "" ? ">" : `> ${l}`));
  return [`> [!ai] ${heading(e)}`, ...body].join("\n");
}

/** Distill selection needs a selection, Condense Frag session a Frag note (A); the others always run. */
export function actionAllowed(a: AiAction, c: { selection: string; fragSource: boolean }): { ok: true } | { ok: false; reason: string } {
  if (a === "distill-selection" && c.selection.trim() === "") return { ok: false, reason: "Select text in the note first" };
  if (a === "condense-frag" && !c.fragSource) return { ok: false, reason: "Only for a note made from a Frag session" };
  return { ok: true };
}

/** The design's reply format: "Title: ..." and "Tags: #a #b" (commas tolerated). */
export function parseSuggestion(text: string): { title: string | null; tags: string[] } {
  const t = /^[ \t]*Title:[ \t]*(.*?)[ \t]*$/im.exec(text);
  const g = /^[ \t]*Tags:[ \t]*(.*?)[ \t]*$/im.exec(text);
  const title = t && t[1] !== "" ? t[1]! : null;
  const tags = g
    ? g[1]!
        .split(/[\s,]+/)
        .map((x) => x.replace(/^#+/, ""))
        .filter((x) => x !== "")
    : [];
  return { title, tags };
}

/** The tags in use first (case-insensitive, the reply's spelling), reply order inside each group, no duplicates or case twins, at most `max`. */
export function orderTags(tags: string[], inUse: Iterable<string>, max = 5): string[] {
  const used = new Set([...inUse].map((x) => x.toLowerCase()));
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const t of tags) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    unique.push(t);
  }
  return [...unique.filter((t) => used.has(t.toLowerCase())), ...unique.filter((t) => !used.has(t.toLowerCase()))].slice(0, Math.max(0, max));
}

/** The entry text of Suggest title and tags: "Title: <t>\nTags: #a ..." normalised; a reply with neither line comes back unchanged. */
export function suggestionText(reply: string, inUse: Iterable<string>): string {
  const s = parseSuggestion(reply);
  if (s.title === null && s.tags.length === 0) return reply;
  const tags = orderTags(s.tags, inUse);
  const lines: string[] = [];
  if (s.title !== null) lines.push(`Title: ${s.title}`);
  if (tags.length) lines.push(`Tags: ${tags.map((t) => `#${t}`).join(" ")}`);
  return lines.join("\n");
}
