// SPDX-License-Identifier: AGPL-3.0-only
// T2: requests, answers and SSE events of the Netting core endpoints (SPEC "Netting core"). test/CONTRACT-TESTS.md.
import { z } from "zod";
import { ClipSchema, DeviceSchema, IsoDateSchema, ItemSchema, PinnedClipSchema } from "./models";

/** A Shared (Netting) path: absolute, "/"-separated, no "." or ".." segment, no backslash. */
export const SharedPathSchema = z
  .string()
  .min(1)
  .refine((p) => p.startsWith("/") && !p.includes("\\") && !p.split("/").some((s) => s === ".." || s === "."), {
    message: "an absolute Shared path without . or .. segments",
  });

export const DevicesResponseSchema = z.object({ devices: z.array(DeviceSchema) });
export const FsListResponseSchema = z.object({ path: z.string(), items: z.array(ItemSchema) });
export const TrashResponseSchema = z.object({ id: z.string().min(1), item: ItemSchema.refine((i) => i.trashed, { message: "item.trashed is true" }) });
export const SearchResponseSchema = z.object({ q: z.string(), items: z.array(ItemSchema) });
export const PinsResponseSchema = z.object({ pins: z.array(PinnedClipSchema) });
export const PeerPullResponseSchema = z.object({ clip: ClipSchema });
/** T4: a folder of another PC through core (`GET /v1/peer/list`); an offline device answers its last-known list with `stale: true`. */
export const PeerListResponseSchema = z.object({
  path: z.string(),
  items: z.array(ItemSchema),
  stale: z.boolean().optional(),
  lastSeen: IsoDateSchema.optional(),
});
/** T7 (Draft, A): the clean, unpinned clips core knows for another PC (`GET /v1/peer/clips?device=`): metadata only, never
 *  content, blobRef or a preview; an offline device answers its last-known list with `stale: true`. */
export const PeerClipsResponseSchema = z.object({
  device: z.string().min(1),
  clips: z.array(ClipSchema),
  stale: z.boolean().optional(),
  lastSeen: IsoDateSchema.optional(),
});
export const QuotaSchema = z.object({ usedBytes: z.number().nonnegative(), limitBytes: z.number().positive() });

export const MkdirRequestSchema = z.object({ path: SharedPathSchema });
export const MoveRequestSchema = z.object({ from: SharedPathSchema, to: SharedPathSchema });
export const CopyRequestSchema = MoveRequestSchema;
export const FsTrashRequestSchema = z.object({ path: SharedPathSchema });
export const RestoreRequestSchema = z.object({ id: z.string().min(1) });
export const PinRequestSchema = z.object({
  clip: ClipSchema,
  pinnedBy: z.string().min(1),
  label: z.string().optional(),
  sessionRef: z.string().optional(),
  /** The blob of an image/file/snip clip, standard base64. */
  blobBase64: z.string().optional(),
});
export const PeerPullRequestSchema = z.object({ deviceId: z.string().min(1), clipId: z.string().min(1) });

export const CoreEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("fs.changed"), path: z.string() }),
  z.object({ type: z.literal("pin.added"), pin: PinnedClipSchema }),
  z.object({ type: z.literal("pin.removed"), id: z.string() }),
  z.object({ type: z.literal("device.online"), deviceId: z.string() }),
  z.object({ type: z.literal("device.offline"), deviceId: z.string() }),
  // T7 (Draft, A): a device's list of peer clips changed (a capture, a delete, a pin added or removed for one of them).
  z.object({ type: z.literal("peer.clips.changed"), deviceId: z.string().min(1) }),
]);

export type DevicesResponse = z.infer<typeof DevicesResponseSchema>;
export type FsListResponse = z.infer<typeof FsListResponseSchema>;
export type TrashResponse = z.infer<typeof TrashResponseSchema>;
export type SearchResponse = z.infer<typeof SearchResponseSchema>;
export type PinsResponse = z.infer<typeof PinsResponseSchema>;
export type PeerPullResponse = z.infer<typeof PeerPullResponseSchema>;
export type PeerListResponse = z.infer<typeof PeerListResponseSchema>;
export type PeerClipsResponse = z.infer<typeof PeerClipsResponseSchema>;
export type Quota = z.infer<typeof QuotaSchema>;
export type CoreEvent = z.infer<typeof CoreEventSchema>;
