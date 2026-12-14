// SPDX-License-Identifier: AGPL-3.0-only
// Coder tests (Hrongar, B11): the hook's pure mapping.
// @vitest-environment node
import { expect, it } from "vitest";
// @ts-expect-error plain .mjs without type declarations
import { toRunEvent } from "./burst-hook.mjs";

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
