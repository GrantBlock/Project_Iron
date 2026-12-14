// SPDX-License-Identifier: Apache-2.0
// NT08 (TEST-CONTRACT NT08): the session bodies core validates by `kind` (A). Bodies are stored unchanged.
import { z } from "zod/v4";

const At = z.iso.datetime({ offset: true });
const ItemId = z.string().min(1).max(200);
/** A file name only: no folder, no `..`, no backslash path (LOCAL-SHARED 4). */
export const ShotFileName = z.string().min(1).max(255)
  .refine((s) => !/[\\/\0]/.test(s) && s !== "." && s !== ".." && !/^[A-Za-z]:/.test(s), { message: "File name only" });

export const FragMessage = z.object({ id: ItemId, role: z.enum(["user", "assistant"]), text: z.string(), at: At });
export const FragNote = z.object({ id: ItemId, text: z.string(), at: At });
/** A shot never carries `image` or `dataUrl`: picture data stays on the device. */
export const FragShot = z.strictObject({ id: ItemId, fileName: ShotFileName, at: At });

export const FragSessionBody = z.looseObject({
  title: z.string(),
  summary: z.string().optional(),
  messages: z.array(FragMessage),
  notes: z.array(FragNote),
  shots: z.array(FragShot),
});
export type FragSessionBody = z.infer<typeof FragSessionBody>;

export const ShatterSessionBody = z.looseObject({
  name: z.string(),
  state: z.enum(["wip", "usable", "archived"]),
  pinned: z.boolean(),
  lastActivity: At,
  tags: z.array(z.string()),
  nodes: z.array(z.unknown()),
  connections: z.array(z.unknown()),
  shortcuts: z.array(z.unknown()),
  shatterFile: z.string().optional(),
});
export type ShatterSessionBody = z.infer<typeof ShatterSessionBody>;
