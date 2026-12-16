import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// S2 acceptance (Lydia): Shatter never edits Collide (S2.md rule, Shatter CLAUDE.md). The branch's changes against shatter/run2
// have nothing under products/collide/. (Passes before the code too: it guards the Coder's work.)
// Runs from the app folder (pnpm test). CI note: the ref must exist locally; `git fetch origin shatter/run2` first if it does not.

const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8", cwd: process.cwd() }).trim();

describe("S2 scope", () => {
  it("git diff --name-only origin/shatter/run2...HEAD has nothing under products/collide/", () => {
    const changed = git("diff", "--name-only", "origin/shatter/run2...HEAD").split("\n").filter(Boolean);
    expect(changed.length, "the diff against origin/shatter/run2 is empty or unreadable").toBeGreaterThan(0);
    expect(changed.filter((f) => f.startsWith("products/collide/"))).toEqual([]);
  });
  it("the working tree has no uncommitted change under products/collide/ either", () => {
    expect(git("status", "--porcelain", "--", "../../collide").split("\n").filter(Boolean)).toEqual([]);
  });
});
