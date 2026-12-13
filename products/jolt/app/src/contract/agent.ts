// SPDX-License-Identifier: AGPL-3.0-only
// T2: requests, answers and SSE events of the Netting Agent endpoints (SPEC "Netting Agent"). test/CONTRACT-TESTS.md.
import { z } from "zod";
import { ClipSchema, ClipTypeSchema, DeviceSchema, IsoDateSchema, ItemSchema, PinnedClipSchema, ScopeSchema, SourceAppSchema } from "./models";

export const AgentStatusSchema = z.object({
  agentVersion: z.string(),
  device: DeviceSchema,
  tailnetUp: z.boolean(),
  coreReachable: z.boolean(),
});
export const ClipsResponseSchema = z.object({ clips: z.array(ClipSchema) });
export const AppRegisterRequestSchema = z.object({ app: SourceAppSchema });
export const AppRegisterResponseSchema = z.object({ app: SourceAppSchema, token: z.string().min(16) });
export const LocalRootsResponseSchema = z.object({ roots: z.array(z.object({ id: z.string().min(1), name: z.string(), path: z.string().min(1) })) });
export const LocalListResponseSchema = z.object({
  path: z.string().min(1),
  items: z.array(ItemSchema.refine((i) => i.scope === "local", { message: "a local item" })),
});
export const JoltListResponseSchema = z.object({ items: z.array(z.union([ItemSchema, PinnedClipSchema])) });
export const FilterSettingsSchema = z.object({ denylist: z.array(z.string()), extraPatterns: z.array(z.string()) });

/** GET /v1/clips query (strings from the URL). */
export const ClipsQuerySchema = z.object({
  since: IsoDateSchema.optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d*$/, "a positive integer")
    .transform(Number)
    .optional(),
  type: ClipTypeSchema.optional(),
});

export const LocalWriteRequestSchema = z.object({ path: z.string().min(1), contentBase64: z.string() });
export const LocalRenameRequestSchema = z.object({
  path: z.string().min(1),
  newName: z
    .string()
    .min(1)
    .refine((n) => !/[\\/]/.test(n) && n !== "." && n !== "..", { message: "a name, not a path" }),
});
export const LocalTrashRequestSchema = z.object({ path: z.string().min(1) });

export const JoltPutRequestSchema = z.object({
  name: z.string().min(1),
  scope: ScopeSchema,
  folder: z.string().optional(),
  contentBase64: z.string(),
  sessionRef: z.string().optional(),
});
/** GET /v1/jolt/list query (strings from the URL). */
export const JoltListQuerySchema = z.object({
  sourceApp: SourceAppSchema.optional(),
  sessionRef: z.string().optional(),
  scope: ScopeSchema.optional(),
  type: z.enum(["item", "clip", "pinned"]).optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d*$/, "a positive integer")
    .transform(Number)
    .optional(),
});
export const JoltOpenRequestSchema = z.object({ itemId: z.string().min(1) });

export const AgentEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("clip.captured"), clip: ClipSchema }),
  z.object({ type: z.literal("clip.deleted"), id: z.string() }),
  z.object({ type: z.literal("item.changed"), path: z.string().optional() }),
  z.object({ type: z.literal("core.status"), coreReachable: z.boolean() }),
]);

export type AgentStatus = z.infer<typeof AgentStatusSchema>;
export type ClipsResponse = z.infer<typeof ClipsResponseSchema>;
export type AppRegisterResponse = z.infer<typeof AppRegisterResponseSchema>;
export type LocalRootsResponse = z.infer<typeof LocalRootsResponseSchema>;
export type LocalListResponse = z.infer<typeof LocalListResponseSchema>;
export type JoltListResponse = z.infer<typeof JoltListResponseSchema>;
export type FilterSettings = z.infer<typeof FilterSettingsSchema>;
export type AgentEvent = z.infer<typeof AgentEventSchema>;
