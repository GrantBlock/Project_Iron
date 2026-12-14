// @vitest-environment node
// T7 acceptance (Lydia, written before the code): "Copy session as Markdown" (improvement 13).
//
// What the app must provide, module `src/native/shortcuts/markdown.ts`:
//   sessionMarkdown(session: Session, parts: {
//       shortcuts: Shortcut[];
//       clips: { name: string; type: string; origin: ClipOrigin; sourcePC: string; flagged: boolean }[];   // the communal (pinned) clips, newest first
//       summaries: { name: string; body: string }[];                                                       // oldest first
//   }): string
//   Pure, deterministic (no clock), LF line endings, ends with exactly one "\n". Layout (A):
//     # <session name>
//     <blank>
//     - State: <wip|usable|archived>
//     - Tags: a, b                       (line omitted when there are no tags)
//     - Last activity: <session.lastActivity as given>
//     <blank>
//     ## Shortcuts                       (section omitted when there are none)
//     - <label> (<type>): <target>
//     ## Clipboard                       (omitted when none; flagged (masked) clips are never listed)
//     - <name> (<type>, <origin label>, <sourcePC>)         origin label = ORIGIN_LABEL from clip.ts
//     ## Summaries                       (omitted when none)
//     ### <summary name>
//     <body>                             headings in a body are demoted by 3 levels (max 6) so they sit below "###":
//                                        "# X" → "#### X", "## X" → "##### X", "### X" and deeper → "###### X".
//   Sections in the order Shortcuts, Clipboard, Summaries. Clip text, file contents and anything secret-looking are
//   never exported (only names and labels above).
import { describe, expect, it } from "vitest";
import { sessionMarkdown } from "./markdown";
import { buildSession } from "../session";

const session = { ...buildSession({ name: "Packaging line", tags: ["hmi", "line-2"], state: "usable" }, "packaging-line", Date.UTC(2026, 11, 11, 9), "id1"), lastActivity: "2026-12-11T09:00:00.000Z" };
const shortcuts = [
  { id: "a", label: "Line HMI", type: "web" as const, target: "http://pc-2:8080/hmi", opensIn: "viewing-area" as const },
  { id: "b", label: "Repo", type: "claude-code" as const, target: "/home/grant/proj", opensIn: "external" as const },
];
const clips = [
  { name: "snip 25", type: "snip", origin: "collide" as const, sourcePC: "pc-2", flagged: false },
  { name: "api key", type: "text", origin: "other-app" as const, sourcePC: "pc-1", flagged: true },
];
const summaries = [{ name: "2026-12-11-1", body: "# Result\n\n- Fillet 3 mm.\n\n## Next\n\nCheck clearance." }];

describe("sessionMarkdown", () => {
  const md = sessionMarkdown(session, { shortcuts, clips, summaries });
  const lines = md.split("\n");

  it("starts with the session's facts", () => {
    expect(lines.slice(0, 6)).toEqual(["# Packaging line", "", "- State: usable", "- Tags: hmi, line-2", "- Last activity: 2026-12-11T09:00:00.000Z", ""]);
  });

  it("lists shortcuts, clips (never a masked one) and summaries, in that order", () => {
    expect(md).toContain("## Shortcuts\n- Line HMI (web): http://pc-2:8080/hmi\n- Repo (claude-code): /home/grant/proj\n");
    expect(md).toContain("## Clipboard\n- snip 25 (snip, Collide, pc-2)\n");
    expect(md).not.toContain("api key");
    expect(md.indexOf("## Shortcuts")).toBeLessThan(md.indexOf("## Clipboard"));
    expect(md.indexOf("## Clipboard")).toBeLessThan(md.indexOf("## Summaries"));
    expect(md).toContain("## Summaries\n### 2026-12-11-1\n");
  });

  it("demotes the headings inside a summary body below ###", () => {
    expect(lines).toContain("#### Result");
    expect(lines).toContain("##### Next");
    expect(lines).not.toContain("# Result");
    expect(lines).toContain("- Fillet 3 mm.");
    expect(sessionMarkdown(session, { shortcuts: [], clips: [], summaries: [{ name: "s", body: "### Deep\n\n###### Deepest" }] })).toMatch(/\n###### Deep\n[\s\S]*\n###### Deepest\n$/);
  });

  it("omits empty sections and the Tags line; one trailing newline; LF only; deterministic", () => {
    const bare = sessionMarkdown({ ...session, tags: [] }, { shortcuts: [], clips: [], summaries: [] });
    expect(bare).toBe("# Packaging line\n\n- State: usable\n- Last activity: 2026-12-11T09:00:00.000Z\n");
    expect(md.endsWith("\n") && !md.endsWith("\n\n")).toBe(true);
    expect(md).not.toContain("\r");
    expect(sessionMarkdown(session, { shortcuts, clips, summaries })).toBe(md);
  });
});
