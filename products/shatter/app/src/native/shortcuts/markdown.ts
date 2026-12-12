// T7: "Copy session as Markdown" (improvement 13). Pure and deterministic: names and labels only, never clip text,
// file contents or a flagged (masked) clip. Layout (A): the session's facts, then Shortcuts, Clipboard, Summaries.
import { ORIGIN_LABEL, type ClipOrigin } from "../clip";
import type { Session } from "../session";
import type { Shortcut } from "../shortcut";

export interface MarkdownParts {
  shortcuts: readonly Pick<Shortcut, "label" | "type" | "target">[];
  /** The communal (pinned) clips, newest first. */
  clips: readonly { name: string; type: string; origin: ClipOrigin; sourcePC: string; flagged: boolean }[];
  /** Oldest first. */
  summaries: readonly { name: string; body: string }[];
}

const oneLine = (s: string) => s.replace(/\r\n?|\n/g, " ");

/** Headings in a summary body sit below "###": demoted by 3 levels, at most 6. */
function demote(body: string): string[] {
  return body
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      const m = /^(#{1,6})(\s.*|)$/.exec(line);
      return m ? `${"#".repeat(Math.min(6, m[1].length + 3))}${m[2]}` : line;
    });
}

export function sessionMarkdown(session: Pick<Session, "name" | "state" | "tags" | "lastActivity">, parts: MarkdownParts): string {
  const out: string[] = [`# ${oneLine(session.name)}`, "", `- State: ${session.state}`];
  if (session.tags.length) out.push(`- Tags: ${session.tags.join(", ")}`);
  out.push(`- Last activity: ${session.lastActivity}`, "");
  if (parts.shortcuts.length) {
    out.push("## Shortcuts");
    for (const s of parts.shortcuts) out.push(`- ${oneLine(s.label)} (${s.type}): ${oneLine(s.target)}`);
  }
  const clips = parts.clips.filter((c) => !c.flagged);
  if (clips.length) {
    out.push("## Clipboard");
    for (const c of clips) out.push(`- ${oneLine(c.name)} (${c.type}, ${ORIGIN_LABEL[c.origin] ?? c.origin}, ${oneLine(c.sourcePC)})`);
  }
  if (parts.summaries.length) {
    out.push("## Summaries");
    for (const s of parts.summaries) out.push(`### ${oneLine(s.name)}`, ...demote(s.body));
  }
  while (out.length && out[out.length - 1].trim() === "") out.pop();
  return `${out.join("\n")}\n`;
}
