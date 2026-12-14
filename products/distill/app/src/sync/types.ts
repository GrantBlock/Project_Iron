// SPDX-License-Identifier: AGPL-3.0-only
// T8: the shapes of sync, the offline queue and the conflict window (test/T8-CONTRACT.md "src/sync/types.ts"), as zod schemas
// and their types. Shared by the main process (src/native/ipc.ts), the desktop platform's reply checks, the renderer's
// conflict controller and the in-app conflict window.
import { z } from "zod";

export const syncStateName = z.enum(["no-host", "online", "syncing", "offline", "conflict"]);
export type SyncStateName = z.infer<typeof syncStateName>;

export const conflictInfo = z.object({
  library: z.string(),
  path: z.string(),
  mineRev: z.string(),
  theirsRev: z.string(),
  theirsPC: z.string(),
  detectedAt: z.string(),
  /** Round 2 (A, choice a): the host refused this PC's queued write for another reason than 409 (the note was moved or
   * deleted there): there is no host side, `theirsRev` is "" and only Save as a copy is offered. Present only then. */
  hostMissing: z.literal(true).optional(),
});
export type ConflictInfo = z.infer<typeof conflictInfo>;

export const syncSnapshot = z.object({ state: syncStateName, queued: z.number().int().min(0), conflicts: z.array(conflictInfo) });
export type SyncSnapshot = z.infer<typeof syncSnapshot>;

export const queuedWrite = z.object({
  id: z.string().min(1),
  /** The HOST path, e.g. "Shared/Plant/A.md". */
  path: z.string().min(1),
  baseRev: z.string(),
  /** The note's full text, UTF-8, exact. */
  body: z.string(),
  queuedAt: z.string(),
  attempts: z.number().int().min(0),
});
export type QueuedWrite = z.infer<typeof queuedWrite>;

export const conflictRequest = z.object({
  path: z.string(),
  mine: z.string(),
  /** null: the note is missing on the host (ConflictInfo.hostMissing); only Save as a copy can be chosen. */
  theirs: z.string().nullable(),
  baseRev: z.string(),
  /** The text at baseRev; null when unknown (the merge is then two-way: every difference is asked). */
  base: z.string().nullable(),
  theirsRev: z.string(),
  theirsPC: z.string(),
  thisPC: z.string(),
  library: z.string(),
  libraryName: z.string(),
  /** Distill's choice of copy name, already unique on the host. */
  suggestedCopyPath: z.string(),
});
export type ConflictRequest = z.infer<typeof conflictRequest>;

export const conflictResolution = z.union([
  // A copy is a note: its path ends in .md, as rename and move (review r1 should-fix 5).
  z.object({ choice: z.literal("copy"), copyPath: z.string().min(1).max(4096).regex(/\.md$/i) }).strict(),
  z.object({ choice: z.literal("merge"), text: z.string() }).strict(),
  z.object({ choice: z.literal("overwrite") }).strict(),
]);
export type ConflictResolution = z.infer<typeof conflictResolution>;

export const resolveResult = z.union([
  z.object({ ok: z.literal(true), rev: z.string(), copyPath: z.string().optional() }),
  z.object({ ok: z.literal(false), conflict: z.literal(true), serverRev: z.string() }),
]);
export type ResolveResult = z.infer<typeof resolveResult>;
