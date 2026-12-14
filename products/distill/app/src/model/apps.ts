// SPDX-License-Identifier: AGPL-3.0-only
// The Netting app ids Distill names in data (T9): the app a note is handed to through the Agent's `apps/open` (O12, one way). Kept in the
// model with the front matter's `source.app` names (schema.ts), not in UI strings.
export const HANDOFF_APP = "collide" as const;
export type HandoffApp = typeof HANDOFF_APP;
