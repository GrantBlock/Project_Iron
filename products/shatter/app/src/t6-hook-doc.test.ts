// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// T6 acceptance (Lydia, written before the code): the session-end hook sample, `docs/claude-code-hook.md` in the app
// folder (ticket "Build": sample only; Grant adds it to the 3 project folders).
//
// What the app must provide:
//   - docs/claude-code-hook.md with at least one fenced ```json block that is valid JSON and is a `.claude/settings.json`
//     fragment: hooks.SessionEnd = [{ hooks: [{ type: "command", command: "<...shatter save-summary...>" }] }] (Claude
//     Code's hook format). The command runs `shatter save-summary` with `--session` and a `.md` file argument (A: the
//     summary file the session wrote; the doc says how it is made).
//   - The text names `.claude/settings.json`, `SessionEnd`, `shatter save-summary`, and says it is a sample.
//   - Public repository: no key, token, e-mail address, or user path (C:\Users\<name>, /home/<name>).

const doc = fileURLToPath(new URL("../docs/claude-code-hook.md", import.meta.url));

function jsonBlocks(md: string): unknown[] {
  const out: unknown[] = [];
  for (const m of md.matchAll(/```json\s*\n([\s\S]*?)```/g)) out.push(JSON.parse(m[1]));
  return out;
}
type Hook = { hooks?: { SessionEnd?: { hooks?: { type?: string; command?: string }[] }[] } };

describe("T6 docs/claude-code-hook.md", () => {
  it("exists", () => {
    expect(existsSync(doc)).toBe(true);
  });

  it("names the settings file, the SessionEnd event and the command, and says it is a sample", () => {
    const md = readFileSync(doc, "utf8");
    expect(md).toContain(".claude/settings.json");
    expect(md).toContain("SessionEnd");
    expect(md).toContain("shatter save-summary");
    expect(md).toMatch(/sample/i);
  });

  it("has a valid settings.json fragment whose SessionEnd hook runs `shatter save-summary`", () => {
    const md = readFileSync(doc, "utf8");
    const blocks = jsonBlocks(md) as Hook[];
    const hook = blocks.find((b) => b?.hooks?.SessionEnd);
    expect(hook, "a ```json block with hooks.SessionEnd").toBeTruthy();
    const entries = hook!.hooks!.SessionEnd!;
    expect(entries.length).toBeGreaterThan(0);
    const commands = entries.flatMap((e) => (e.hooks ?? []).map((h) => ({ type: h.type, command: h.command ?? "" })));
    const mine = commands.filter((c) => /\bshatter\s+save-summary\b/.test(c.command));
    expect(mine.length).toBeGreaterThan(0);
    for (const c of mine) {
      expect(c.type).toBe("command");
      expect(c.command).toMatch(/--session\s+\S+/);
      expect(c.command).toMatch(/\.md\b/);
    }
  });

  it("holds no secret, e-mail address or user path (public repository)", () => {
    const md = readFileSync(doc, "utf8");
    expect(md).not.toMatch(/\b(sk-[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{12,})/);
    expect(md).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    expect(md).not.toMatch(/C:\\Users\\(?!<|%|\[)[^\\\s]+|\/home\/(?!<|\[)[^/\s]+/);
  });
});
