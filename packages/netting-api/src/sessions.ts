// SPDX-License-Identifier: Apache-2.0
// NT08 (TEST-CONTRACT NT08): the session bodies core validates by `kind` (A). Bodies are stored unchanged.
import { z } from "zod/v4";

const At = z.iso.datetime({ offset: true });
const ItemId = z.string().min(1).max(200);
/** A file name only: no folder, no `..`, no backslash path (LOCAL-SHARED 4). */
export const ShotFileName = z.string().min(1).max(255)
  .refine((s) => !/[\\/\0]/.test(s) && s !== "." && s !== ".." && !/^[A-Za-z]:/.test(s), { message: "File name only" });

/** LOCAL-SHARED 4: picture data never goes to the host. These keys are refused at any depth of a body (A). */
export const PICTURE_KEYS = ["image", "dataUrl", "localImagePath"] as const;
export function hasPictureData(v: unknown, depth = 0): boolean {
  if (depth > 64 || v === null || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some((x) => hasPictureData(x, depth + 1));
  for (const [k, x] of Object.entries(v)) {
    if ((PICTURE_KEYS as readonly string[]).includes(k)) return true;
    if (hasPictureData(x, depth + 1)) return true;
  }
  return false;
}
const noPictures = { message: "Picture data (image, dataUrl, localImagePath) never goes to the host" };

export const FragMessage = z.strictObject({ id: ItemId, role: z.enum(["user", "assistant"]), text: z.string(), at: At });
export const FragNote = z.strictObject({ id: ItemId, text: z.string(), at: At });
/** A shot never carries `image` or `dataUrl`: picture data stays on the device. */
export const FragShot = z.strictObject({ id: ItemId, fileName: ShotFileName, at: At });

export const FragSessionBody = z.looseObject({
  title: z.string(),
  summary: z.string().optional(),
  messages: z.array(FragMessage),
  notes: z.array(FragNote),
  shots: z.array(FragShot),
}).refine((b) => !hasPictureData(b), noPictures);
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
}).refine((b) => !hasPictureData(b), noPictures);
export type ShatterSessionBody = z.infer<typeof ShatterSessionBody>;
