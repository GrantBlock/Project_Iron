#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// B11: Claude Code hook -> Netting Agent RunEvents. Node 22, no dependencies. See README.md and CONTRACT-B11.md.
// Reads the hook JSON on stdin (SessionStart, Stop), and only for projects with `.burst-opt-in` in the payload's cwd
// or a parent folder up to the git root (a `.git` entry) or the filesystem root,
// posts one RunEvent to `${BURST_AGENT_URL}/api/run-events` with `Authorization: Bearer ${BURST_TOKEN}`.
// Never fails the session: always exits 0, writes problems to stderr, gives up on the server after REQUEST_TIMEOUT_MS.
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REQUEST_TIMEOUT_MS = 2500;
const HARD_STOP_MS = 4000; // whole script, including reading stdin
const OPT_IN_FILE = ".burst-opt-in";

/**
 * Hook event -> RunEvent type, a fixed seq and the run status it sets.
 * seq comes from the event, not a counter or the clock, so a repeated payload is the same (runId, seq) and the
 * Netting Agent applies it once. started < ended for one session. (A) A session's later Stops reuse seq 2.
 */
const MAP = {
  SessionStart: { type: "started", seq: 1, status: "running" },
  Stop: { type: "ended", seq: 2, status: "succeeded" },
};

const log = (msg) => process.stderr.write(`burst-hook: ${msg}\n`);

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}

/** Pure mapping, exported for reuse: returns the RunEvent to post, or null when there is nothing to send. */
export function toRunEvent(hook, now = new Date()) {
  if (!hook || typeof hook !== "object") return null;
  const m = MAP[hook.hook_event_name];
  if (!m || typeof hook.session_id !== "string" || !hook.session_id) return null;
  const payload = { status: m.status, hookEvent: hook.hook_event_name };
  if (typeof hook.cwd === "string" && hook.cwd) payload.project = basename(hook.cwd);
  if (typeof hook.source === "string") payload.source = hook.source; // SessionStart: startup | resume | clear | compact
  return { runId: hook.session_id, seq: m.seq, ts: now.toISOString().replace(/\.\d{3}Z$/, "Z"), type: m.type, payload };
}

/**
 * True when `.burst-opt-in` is in `cwd` or a parent folder. The walk stops at the git root (the first folder with a
 * `.git` entry, checked itself) or at the filesystem root, so a repo is never opted in by a folder above it.
 */
export function optedIn(cwd) {
  if (typeof cwd !== "string" || cwd === "") return false;
  let dir = resolve(cwd);
  for (;;) {
    if (existsSync(join(dir, OPT_IN_FILE))) return true;
    if (existsSync(join(dir, ".git"))) return false;
    const parent = dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

async function main() {
  const hook = JSON.parse((await readStdin()) || "null");
  if (!hook || !optedIn(hook.cwd)) return; // not opted in: post nothing
  const event = toRunEvent(hook);
  if (!event) return;
  const base = (process.env.BURST_AGENT_URL ?? "").replace(/\/+$/, "");
  if (!base) return log("BURST_AGENT_URL is not set; nothing posted");
  const headers = { "content-type": "application/json" };
  if (process.env.BURST_TOKEN) headers.authorization = `Bearer ${process.env.BURST_TOKEN}`;
  const res = await fetch(`${base}/api/run-events`, {
    method: "POST",
    headers,
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) log(`POST /api/run-events answered ${res.status}`);
  await res.body?.cancel().catch(() => {});
}

function isMain() {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

// Run only as a script, not when imported.
if (isMain()) {
  const guard = setTimeout(() => {
    log("timed out; exiting");
    process.exit(0);
  }, HARD_STOP_MS);
  guard.unref();
  main()
    .catch((err) => log(err && err.message ? err.message : String(err)))
    .finally(() => {
      process.exitCode = 0;
    });
}
