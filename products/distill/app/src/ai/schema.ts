// SPDX-License-Identifier: AGPL-3.0-only
// T10: the AI request as zod (test/T10-CONTRACT.md "The main process"), shared by `platform` (extra keys dropped) and the main process
// (strict: extra keys refused). Bounds (A): note id 1 to 200 characters, the input and the selection at most AI_TEXT_MAX characters each.
import { z } from "zod";

/** (A) [placeholder, Grant to pick] the most characters an AI input or selection may have. */
export const AI_TEXT_MAX = 1024 * 1024;
export const aiActionSchema = z.enum(["summarize", "extract-actions", "condense-frag", "suggest", "distill-selection"]);
const fields = {
  action: aiActionSchema,
  noteId: z.string().min(1).max(200),
  selection: z.string().max(AI_TEXT_MAX).optional(),
  input: z.string().max(AI_TEXT_MAX),
};
/** The page's side: unknown keys are dropped, never passed on. */
export const aiRunRequest = z.object(fields);
/** The main process's side: unknown keys are refused. */
export const aiRunRequestStrict = z.object(fields).strict();
