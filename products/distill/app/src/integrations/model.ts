// SPDX-License-Identifier: AGPL-3.0-only
// T9 integrations, the pure part (test/T9-CONTRACT.md "Names used by Vitest"): Jolt links (O4), the clips' listing rules and
// names, and the Frag blocks. No DOM, no bridge, no disk.
import { assetEmbed, imageExtension } from "../editor/assets";

/** `jolt://<scope>/<path>`: each path segment percent-encoded ("(" and ")" too, so the Markdown link never ends early), "/" kept. */
export function joltTarget(scope: "local" | "shared", path: string): string {
  const enc = (s: string) => encodeURIComponent(s).replace(/\(/g, "%28").replace(/\)/g, "%29");
  return `jolt://${scope}/${path.split("/").map(enc).join("/")}`;
}

/** `[name](target)`: "[" and "]" in the name escaped, a line break a space, so the link stays one link (T4's finder reads it). */
export function joltLink(pick: { scope: "local" | "shared"; path: string; name: string }): string {
  const label = pick.name.replace(/\r\n?|\n/g, " ").replace(/\\/g, "\\\\").replace(/([[\]])/g, "\\$1");
  return `[${label}](${joltTarget(pick.scope, pick.path)})`;
}

/** The clips Distill may list: every clip whose `secret` is anything but absent or false is dropped (A, defence in depth). Order kept. */
export function listableClips<T extends { secret?: unknown }>(clips: T[]): T[] {
  return clips.filter((c) => c.secret === undefined || c.secret === false);
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "clip-YYYY-MM-DD-HHMM.<ext>" in local time; a taken name gets -2, -3 (the first has no number); the extension as T5's paste. */
export function clipImageName(now: Date, taken: Iterable<string>, mime?: string): string {
  const stem = `clip-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const ext = imageExtension(mime ?? "image/png");
  const set = new Set(taken);
  if (!set.has(`${stem}.${ext}`)) return `${stem}.${ext}`;
  for (let n = 2; ; n++) if (!set.has(`${stem}-${n}.${ext}`)) return `${stem}-${n}.${ext}`;
}

/** The card's age: "now" (under a minute, in the future or a bad date), "12 min", "5 h", "2 d". */
export function clipAge(createdAt: string, now: number): string {
  const ms = now - Date.parse(createdAt);
  if (!Number.isFinite(ms) || ms < 60_000) return "now";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

const lines = (s: string) => s.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
/** A quote block: every line "> " + line, a blank line ">"; CRLF -> LF; trailing newlines dropped. */
export function summaryQuote(summary: string): string {
  return lines(summary)
    .split("\n")
    .map((l) => (l === "" ? ">" : `> ${l}`))
    .join("\n");
}

/** The shots' embeds (one per line), a blank line, the summary's quote; a missing part leaves no blank line; nothing at all is "". */
export function fragBlock(i: { notePath: string; shots: string[]; summary: string | null }): string {
  const parts: string[] = [];
  if (i.shots.length) parts.push(i.shots.map((s) => assetEmbed(i.notePath, s)).join("\n"));
  if (i.summary !== null && lines(i.summary) !== "") parts.push(summaryQuote(i.summary));
  return parts.join("\n\n");
}

/** The front matter's `source` for a Frag insert (SPEC "Note model"). */
export function fragSource(sessionId: string): { app: "frag"; ref: string } {
  return { app: "frag", ref: sessionId };
}

/** New note from a Frag session (A: the summary only, no shots): "# <title>", a blank line, the quote, a final newline. */
export function fragNoteBody(i: { title: string; summary: string }): string {
  // Review r1 should-fix 5: the host's title is one heading line; a line break in it becomes a space.
  const title = i.title.replace(/\r\n?|\n/g, " ");
  return lines(i.summary) === "" ? `# ${title}\n` : `# ${title}\n\n${summaryQuote(i.summary)}\n`;
}
