// SPDX-License-Identifier: AGPL-3.0-only
// Coder tests (Hrongar, B11): the hook's pure mapping and the opt-in walk.
// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error plain .mjs without type declarations
import { optedIn, toRunEvent } from "./burst-hook.mjs";

const now = new Date("2026-12-16T15:31:00.123Z");

it("maps SessionStart and Stop to started (seq 1) and ended (seq 2) with whole-second UTC ts", () => {
  expect(toRunEvent({ hook_event_name: "SessionStart", session_id: "s1", cwd: "/x/proj", source: "startup" }, now)).toEqual({
    runId: "s1", seq: 1, ts: "2026-12-16T15:31:00Z", type: "started",
    payload: { status: "running", hookEvent: "SessionStart", project: "proj", source: "startup" },
  });
  expect(toRunEvent({ hook_event_name: "Stop", session_id: "s1", cwd: "/x/proj" }, now)).toMatchObject({ seq: 2, type: "ended", payload: { status: "succeeded" } });
});

it("ignores other hook events and payloads without a session id", () => {
  expect(toRunEvent({ hook_event_name: "PreToolUse", session_id: "s1" }, now)).toBeNull();
  expect(toRunEvent({ hook_event_name: "Stop" }, now)).toBeNull();
  expect(toRunEvent(null, now)).toBeNull();
});

describe("opt-in walk", () => {
  const roots: string[] = [];
  afterEach(() => roots.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
  const repo = () => {
    const d = mkdtempSync(join(tmpdir(), "burst-optin-"));
    roots.push(d);
    return d;
  };

  it("finds .burst-opt-in in a parent folder up to the git root", () => {
    const root = repo();
    mkdirSync(join(root, ".git"));
    writeFileSync(join(root, ".burst-opt-in"), "");
    const sub = join(root, "packages", "a");
    mkdirSync(sub, { recursive: true });
    expect(optedIn(sub)).toBe(true);
    expect(optedIn(root)).toBe(true);
  });

  it("stops at the git root: an opt-in file above the repo does not count", () => {
    const outer = repo();
    writeFileSync(join(outer, ".burst-opt-in"), "");
    const inner = join(outer, "repo", "src");
    mkdirSync(inner, { recursive: true });
    mkdirSync(join(outer, "repo", ".git"));
    expect(optedIn(inner)).toBe(false);
    expect(optedIn("")).toBe(false);
  });
});
