// SPDX-License-Identifier: AGPL-3.0-only
// T6: Save to Shared turns a clip into a file in /Inbox (ticket T6 item 3, A; test/T6-CONTRACT.md section 5). The name comes
// from the first line of the text, else clip-<time in UTC>; always one safe file name (no separator, no character Windows
// forbids, no control character, no leading or trailing space or dot, never a reserved device name, never empty).
import type { Clip } from "../contract";
import { isStub } from "./stub";

/** Where Save to Shared puts its files (A: the prototype's "Saved to Shared / Inbox"). */
export const SAVE_FOLDER = "/Inbox";

const MAX_STEM = 60;
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]+/g;
// Zero-width and bidirectional controls (and the BOM) are removed outright, so a line cannot spoof an extension (review r1).
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
// Windows device names, also with superscript digits (COM¹), and the console devices CONIN$ / CONOUT$.
const RESERVED = /^(con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3]|conin\$|conout\$)$/i;

// T8: one check for a whole name (no rewriting): the same characters, device names and ends as above.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_ONE = /[\\/:*?"<>|\u0000-\u001f\u007f]/;
const INVISIBLE_ONE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;

/**
 * T8: true when `name` is one safe file name as it stands: not empty, not "." or "..", no separator, no character Windows
 * forbids (`: * ? " < > |`), no control, zero-width or bidi character, no trailing dot or space, and not a Windows device
 * name alone or before an extension ("con", "nul.txt", "COM1.log"). Callers refuse an unsafe name; they never change it.
 */
export function safeFileName(name: unknown): boolean {
  if (typeof name !== "string" || name === "" || name === "." || name === ".." || name.trim() === "") return false;
  if (FORBIDDEN_ONE.test(name) || INVISIBLE_ONE.test(name)) return false;
  if (/[. ]$/.test(name)) return false;
  return !RESERVED.test(name) && !RESERVED.test(name.split(".")[0]!.trim());
}

const extOf = (type: Clip["type"]): string => (type === "markdown" ? ".md" : type === "image" || type === "snip" ? ".png" : ".txt");
const trimEnds = (s: string): string => s.replace(/^[ .]+|[ .]+$/g, "");
const pad = (n: number): string => String(n).padStart(2, "0");

function timeStem(capturedAt: string): string {
  const d = new Date(capturedAt);
  if (!Number.isFinite(d.getTime())) return "clip-undated";
  return `clip-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function textStem(content: string | undefined, markdown: boolean): string {
  if (typeof content !== "string") return "";
  const line = content.split(/\r\n|\r|\n/).find((l) => l.replace(INVISIBLE, "").trim() !== "");
  if (line === undefined) return "";
  let s = line.replace(INVISIBLE, "").trim();
  if (markdown) s = s.replace(/^#{1,6}\s+/, "");
  s = s.replace(FORBIDDEN, " ").replace(/ {2,}/g, " ");
  s = trimEnds(s);
  s = trimEnds(Array.from(s).slice(0, MAX_STEM).join(""));
  // A reserved device name, also before an extension ("nul.txt"), is no name at all.
  if (RESERVED.test(s) || RESERVED.test(s.split(".")[0]!.trim())) return "";
  return s;
}

export function saveFileName(clip: Pick<Clip, "type" | "content" | "capturedAt">, taken: Iterable<string> = []): string {
  const ext = extOf(clip.type);
  const isText = clip.type !== "image" && clip.type !== "snip";
  const stem = (isText ? textStem(clip.content, clip.type === "markdown") : "") || timeStem(clip.capturedAt);
  const used = new Set<string>();
  for (const n of taken) used.add(String(n).toLowerCase());
  let name = `${stem}${ext}`;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${stem} (${i})${ext}`;
  return name;
}

/** Clean text or markdown with content, or a clean image or snip with its blob; never a file (A) and never a stub. */
export function canSaveToShared(clip: Clip): boolean {
  if (isStub(clip)) return false;
  if (clip.type === "text" || clip.type === "markdown") return typeof clip.content === "string";
  if (clip.type === "image" || clip.type === "snip") return typeof clip.blobRef === "string" && clip.blobRef !== "";
  return false;
}
