#!/usr/bin/env node
// A fake `claude` (Claude Code CLI) for Frag's tests (T4, Lydia). No real `claude` is ever run. Point Frag at it with the
// env var FRAG_CLAUDE_BIN (honoured only by an app that is not packaged).
//
//   fake-claude auth status        exit 0 (signed in); exit 1 with "Not logged in" on stderr when FAKE_CLAUDE_SIGNED_OUT=1
//   fake-claude -p --output-format json [...]
//                                  reads the prompt from stdin, then prints Claude Code's `--output-format json` shape
//                                  { "type":"result", "is_error":false, "result":"<JSON string>", ... } where `result` is the
//                                  JSON string {"answer":"…","seen":[…],"assumed":[…]}, exit 0.
//   FAKE_CLAUDE_MODE (only for the -p call):
//     over-limit  stdout is an is_error result "5-hour limit reached ∙ resets 3pm", exit 1
//     timeout     reads stdin, then never answers (killed by the caller)
//     error       "fake claude failed" on stderr, exit 2
//     text        `result` is plain text, not JSON (the answer with empty lists)
//   The recorded answer (also asserted by e2e-electron/t4-engine.spec.ts) is RECORDED below.
/* global process, setInterval */
import { readFileSync } from "node:fs";

const RECORDED = {
  answer: "Fake Claude: the shot shows the Frag window.",
  seen: ["the Frag window", "an empty viewing area"],
  assumed: ["this is a test run"],
};
const args = process.argv.slice(2);

if (args[0] === "auth") {
  if (process.env.FAKE_CLAUDE_SIGNED_OUT === "1") {
    process.stderr.write("Not logged in\n");
    process.exit(1);
  }
  process.stdout.write("Logged in as fake@example.test\n");
  process.exit(0);
}

if (args.includes("-p") && args[args.indexOf("--output-format") + 1] === "json") {
  let prompt = "";
  try {
    prompt = readFileSync(0, "utf8");
  } catch {
    /* no stdin */
  }
  const mode = process.env.FAKE_CLAUDE_MODE ?? "";
  const result = (text, extra = {}) =>
    JSON.stringify({ type: "result", subtype: "success", is_error: false, duration_ms: 5, num_turns: 1, result: text, session_id: "fake-session", total_cost_usd: 0, ...extra });
  if (mode === "timeout") setInterval(() => {}, 1 << 30);
  else if (mode === "over-limit") {
    process.stdout.write(result("5-hour limit reached ∙ resets 3pm", { is_error: true, subtype: "error" }));
    process.exit(1);
  } else if (mode === "error") {
    process.stderr.write("fake claude failed\n");
    process.exit(2);
  } else {
    process.stdout.write(result(mode === "text" ? `Fake Claude (text): ${prompt.length} characters` : JSON.stringify(RECORDED)));
    process.exit(0);
  }
} else {
  process.stderr.write(`fake-claude: unsupported arguments: ${args.join(" ")}\n`);
  process.exit(64);
}
