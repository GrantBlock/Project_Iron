// T6: Settings → Claude Code project folders, auto-filled where Shatter can find them (Grant 2026-12-11): Claude
// Code keeps the folders it has been used in as the keys of `projects` in `<home>/.claude.json` (A). Only folders that
// still exist are offered. Read only; `fs` and `path` are passed in.
export interface ClaudeCodeFoldersDeps {
  fs: { existsSync(p: string): boolean; readFileSync(p: string, encoding: "utf8"): string; statSync(p: string): { isDirectory(): boolean } };
  path: { join(...parts: string[]): string };
  home: () => string;
}

export const CLAUDE_CONFIG_FILE = ".claude.json";
const MAX_FOLDERS = 50;

/** The Claude Code project folders found on this PC, sorted; [] when there is no readable `.claude.json`. */
export function findClaudeCodeFolders(deps: ClaudeCodeFoldersDeps): string[] {
  try {
    const file = deps.path.join(deps.home(), CLAUDE_CONFIG_FILE);
    if (!deps.fs.existsSync(file)) return [];
    const parsed: unknown = JSON.parse(deps.fs.readFileSync(file, "utf8"));
    const projects = parsed && typeof parsed === "object" ? (parsed as { projects?: unknown }).projects : null;
    if (!projects || typeof projects !== "object" || Array.isArray(projects)) return [];
    const out: string[] = [];
    for (const key of Object.keys(projects)) {
      if (!key || key.length > 1024) continue;
      try {
        if (deps.fs.statSync(key).isDirectory()) out.push(key);
      } catch {
        /* a folder that is gone is not offered */
      }
    }
    return [...new Set(out)].sort().slice(0, MAX_FOLDERS);
  } catch {
    return [];
  }
}
