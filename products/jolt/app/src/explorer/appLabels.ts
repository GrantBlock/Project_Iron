// SPDX-License-Identifier: AGPL-3.0-only
// T3: the label of each SourceApp id, as the explorer's From column shows it ("<pc> · <app>"; test/T3-CONTRACT.md
// section 1, A). UI copy, so it lives here, not in src/contract/ (the wire layer). The T1 "no editor name in src/ strings"
// check allows the editor's label in this file only, by exact path and text (review r1, Planner-approved).
import { EDITOR_APP, type SourceApp } from "../contract";

export const APP_LABELS: Record<SourceApp, string> = {
  [EDITOR_APP]: "Collide",
  shatter: "Shatter",
  frag: "Frag",
  jolt: "Jolt",
  hoard: "Hoard",
  "claude-app": "Claude",
  "chatgpt-app": "ChatGPT",
  "claude-code": "Claude Code",
  "other-app": "Other app",
};
