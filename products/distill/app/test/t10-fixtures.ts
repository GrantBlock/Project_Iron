// SPDX-License-Identifier: AGPL-3.0-only
// Invented notes and helpers for the T10 tests (Lydia). Node side only. Contract: test/T10-CONTRACT.md. The AI is the fake one (test/fake-ai): no model,
// no real network, no real key. Every name, tag and number below is made up.
import { FAKE_SUGGESTED_TAGS, fakeAiText, tighten, type FakeAiAction, type FakeAiBody } from "./fake-ai";
import { LOCAL, SHARED, t4Seed } from "./t4-fixtures";
import type { T4Seed } from "./t4-fake-bridge";

export { LOCAL, SHARED, FAKE_SUGGESTED_TAGS, fakeAiText, tighten };
export type { FakeAiAction, FakeAiBody };

/** A manual note (no `ai:` line at all = manual, SPEC O7): T4's "Line 3 guides". */
export const MANUAL = "Line 3 guides.md";
export const MANUAL_ID = `${LOCAL.id}:${MANUAL}`;
/** An AI-enabled note with a front matter id. */
export const ENABLED = "Projects/Jam review.md";
export const ENABLED_ID = "01JF3Z8K6Q2W9X7V4T0RMB5A1E";
export const ENABLED_TEXT = [
  "---",
  `id: ${ENABLED_ID}`,
  "ai: enabled",
  "tags: [conveyor, line3]",
  "---",
  "# Jam review",
  "",
  "Jams start at roller 14 where the side guide steps in about 3/8 in.",
  "",
  "Speed is not the cause: jams happen at 38 and 42 ft/min alike.",
  "",
].join("\n");
/** A Frag-sourced note (Condense Frag session is offered here only, A). */
export const FRAG_NOTE = "Frag/Line 3 jam.md";
export const FRAG_NOTE_TEXT = ["---", "source:", "  app: frag", "  ref: L3-jam", "---", "# Line 3 jam", "", "Summary from the session: the guide steps in at roller 14.", ""].join("\n");

/** Tags in use in the Local library (front matter of the notes above, `Notes/Tagged.md` and `Tasks/Plan B.md`): conveyor, line3, shutdown. */
export const TAGS_IN_USE = ["conveyor", "line3", "shutdown"];
/** What "Suggest title and tags" must show for FAKE_SUGGESTED_TAGS: at most 5, the ones in use first (reply order inside each group). */

export const SUGGESTED_FIVE = ["conveyor", "line3", "shutdown", "zeta", "jam"];

/** Notes with tasks and highlights for the no-AI actions. Line numbers (1-based, front matter included) are computed by `lineOf`. */
export const PLAN_A = "Tasks/Plan A.md";
export const PLAN_A_TEXT = ["# Plan A", "", "- [ ] Order UHMW strip", "- [x] Done thing", "- [ ] Call the shop #urgent", "", "Closing line.", ""].join("\n");
export const PLAN_B = "Tasks/Plan B.md";
export const PLAN_B_TEXT = ["---", "tags: [shutdown]", "---", "# Plan B", "", "- [ ] Check wiring", ""].join("\n");
export const READING = "Notes/Reading.md";
export const READING_TEXT = [
  "# Reading",
  "",
  "The ==guide steps in 3/8 in== at roller 14.",
  "",
  "> Speed is not the cause.",
  "",
  "> [!note] A callout is not a quote",
  "",
  "Plain line.",
  "",
].join("\n");
export const TAGGED = "Notes/Tagged.md";
export const TAGGED_TEXT = ["---", "tags: [conveyor]", "---", "# Tagged", "", "Body.", ""].join("\n");

export const lineOf = (text: string, needle: string): number => {
  const i = text.split("\n").findIndex((l) => l.includes(needle));
  if (i < 0) throw new Error(`no line with ${needle}`);
  return i + 1;
};

/** The Local library's added notes. */
export const t10Local = (): Record<string, string> => ({
  [ENABLED]: ENABLED_TEXT,
  [FRAG_NOTE]: FRAG_NOTE_TEXT,
  [PLAN_A]: PLAN_A_TEXT,
  [PLAN_B]: PLAN_B_TEXT,
  [READING]: READING_TEXT,
  [TAGGED]: TAGGED_TEXT,
});
/** T4's seed with the T10 notes added to "Plant Notes". */
export function t10Seed(o: Parameters<typeof t4Seed>[0] = {}): T4Seed {
  const s = t4Seed(o);
  Object.assign(s.libraries.find((l) => l.id === LOCAL.id)!.files, t10Local());
  return s;
}

/** The fake Claude key of the T10 tests: obviously not a real key (no vendor prefix). It must appear nowhere in the app. */
export const T10_CLAUDE_KEY = "FAKE-CLAUDE-KEY-T10-NOT-A-REAL-KEY-QQQQ";
export const CLAUDE_ACCOUNT = "claude-api-key";

/** The service labels the page shows (contract "Labels"). */
export const LABEL_CORE = "Netting core";
export const LABEL_CLAUDE = "Claude";
export const ACTIONS_FIXTURE_CHECK = TAGS_IN_USE.every((t) => SUGGESTED_FIVE.includes(t)) && SUGGESTED_FIVE.length === 5;

/**
 * What T5's autosave does to a saved note's front matter (`stampForSave`): `updated` always, `created` when missing. A test that compares a saved note with its
 * seed byte for byte takes those two lines out of both first; the id, every other line and the body must still match exactly.
 */
export const unstamped = (text: string): string => text.replace(/^---\n([\s\S]*?)\n---\n/, (_m, fm: string) => `---\n${fm.split("\n").filter((l) => !/^(created|updated):/.test(l)).join("\n")}\n---\n`);
