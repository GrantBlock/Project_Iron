// SPDX-License-Identifier: AGPL-3.0-only
// T3: the label of each SourceApp id, as the explorer's From column shows it ("<pc> · <app>"; test/T3-CONTRACT.md
// section 1, A). Kept beside the SourceApp ids it names (the T1 "no Collide in src/ strings" check skips src/contract/:
// the editor's own label is the one place its name is shown, next to "Open in Collide to edit").
import { EDITOR_APP, type SourceApp } from "./models";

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
