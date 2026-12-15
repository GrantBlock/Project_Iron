// SPDX-License-Identifier: AGPL-3.0-only
// Netting core API contract as Distill uses it (SPEC "Netting core APIs"). Base path and stale status: ISSUES 2.
import { z } from "zod";

export const BASE_PATH = "/v1";
export const STALE_STATUS = 409;
export const CLIENT_HEADER = "X-Distill-Client";
/** T8 (A, extends ISSUES 2): this PC's device name on every request; the host answers the last writer's name with it. */
export const PC_HEADER = "X-Distill-PC";

export const entry = z.object({ name: z.string(), path: z.string(), kind: z.enum(["file", "dir"]), rev: z.string().optional() });
export const listResponse = z.object({ entries: z.array(entry) });
export const putResponse = z.object({ rev: z.string() });
export const conflictResponse = z.object({ rev: z.string(), pc: z.string().optional() });
export const moveResponse = z.object({ path: z.string() });
export const deleteResponse = z.object({ trashPath: z.string() });
export const trashEntry = z.object({ trashPath: z.string(), originalPath: z.string(), deletedAt: z.string() });
export const trashResponse = z.object({ entries: z.array(trashEntry) });
export const changeEvent = z.object({
  cursor: z.number().int(),
  /** T16: `transcript.done` (the host finished a transcription job; `transcriptPath` is the transcript file, whose own `create` event also comes). */
  type: z.enum(["create", "change", "delete", "transcript.done"]),
  path: z.string(),
  transcriptPath: z.string().optional(),
  rev: z.string().optional(),
  client: z.string().optional(),
  /** T8: the device name of the writer, when the host knows it. */
  pc: z.string().optional(),
});
export const readyEvent = z.object({ cursor: z.number().int() });
export const moveRequest = z.object({ from: z.string(), to: z.string() });
export const mkdirRequest = z.object({ path: z.string() });
export const restoreRequest = z.object({ root: z.string(), trashPath: z.string() });
export type ChangeEvent = z.infer<typeof changeEvent>;
