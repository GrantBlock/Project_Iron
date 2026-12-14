#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// NT12: Netting hook for Claude Code (SessionStart, Stop). Posts one run-event to the local Netting Agent,
// which forwards it to core with the PC's device token. Opt-in per project: a `.netting-opt-in` file in cwd or a
// parent up to the git root. Never fails the session: every error exits 0, quietly, within a short timeout.
// Env: NETTING_AGENT_URL (the local Agent), NETTING_APP_TOKEN (the Agent's app token). No defaults (A).
// seq comes from the hook event (A): SessionStart = 1, Stop = 2, so a replay sends the same (runId, seq).
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const TIMEOUT_MS = 2000;
const SUMMARY_MAX = 2000;
const EVENTS = { SessionStart: { type: "started", seq: 1, status: "running" }, Stop: { type: "ended", seq: 2, status: "succeeded" } };

function optedIn(cwd) {
  let dir = resolve(cwd);
  for (;;) {
    if (existsSync(join(dir, ".netting-opt-in"))) return true;
    if (existsSync(join(dir, ".git"))) return false;
    const up = dirname(dir);
    if (up === dir) return false;
    dir = up;
  }
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  let input;
  try { input = JSON.parse(await readStdin()); } catch { return; }
  if (!input || typeof input !== "object") return;
  const kind = EVENTS[input.hook_event_name];
  const sid = input.session_id;
  if (!kind || typeof sid !== "string" || sid.length === 0) return;
  if (!optedIn(typeof input.cwd === "string" ? input.cwd : process.cwd())) return;
  const url = process.env.NETTING_AGENT_URL;
  const token = process.env.NETTING_APP_TOKEN;
  if (!url || !token) return;
  const payload = { status: kind.status, hookEvent: input.hook_event_name };
  if (kind.type === "ended" && typeof input.last_assistant_message === "string" && input.last_assistant_message) {
    payload.summary = input.last_assistant_message.slice(0, SUMMARY_MAX);
  }
  const body = { runId: sid, seq: kind.seq, ts: new Date().toISOString(), type: kind.type, payload };
  try {
    const res = await fetch(url.replace(/\/+$/, "") + "/api/v1/agent/run-events", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.arrayBuffer().catch(() => {});
  } catch { /* Agent down or slow: the session goes on */ }
}

main().catch(() => {}).finally(() => process.exit(0));
