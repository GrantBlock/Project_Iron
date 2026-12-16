// SPDX-License-Identifier: Apache-2.0
// The kit's own zod schemas: copies of the Jolt SPEC "Data model" (the same rules as the Jolt app's, kept apart so this
// package stands alone and imports nothing from the app). A masked or blocked clip with `content` or `blobRef` is invalid.
import { z } from "zod";

export const IsoDateSchema = z.iso.datetime({ offset: true });

export const SOURCE_APPS = ["collide", "shatter", "frag", "jolt", "hoard", "claude-app", "chatgpt-app", "claude-code", "other-app"] as const;
export const SourceAppSchema = z.enum(SOURCE_APPS);
export type SourceApp = z.infer<typeof SourceAppSchema>;

export const ScopeSchema = z.enum(["local", "shared"]);
export type Scope = z.infer<typeof ScopeSchema>;

export const ItemSchema = z.object({
  id: z.string().min(1),
  scope: ScopeSchema,
  name: z.string().min(1),
  kind: z.enum(["file", "folder"]),
  mime: z.string(),
  size: z.number().int().nonnegative(),
  sha256: z.string(),
  path: z.string().min(1),
  sourceDevice: z.string(),
  sourceApp: SourceAppSchema,
  createdAt: IsoDateSchema,
  modifiedAt: IsoDateSchema,
  version: z.number().int().nonnegative().optional(),
  trashed: z.boolean(),
  tags: z.array(z.string()),
  sessionRef: z.string().optional(),
  format: z.enum(["jolt", "plain"]),
  ownerApp: z.enum(["collide", "frag"]).optional(),
});
export type Item = z.infer<typeof ItemSchema>;

export const ClipTypeSchema = z.enum(["text", "markdown", "image", "file", "snip"]);
export type ClipType = z.infer<typeof ClipTypeSchema>;

export const FilterSchema = z.object({
  status: z.enum(["clean", "masked", "blocked"]),
  reason: z.enum(["os-private", "app-denylist", "secret-pattern", "size-limit"]).optional(),
  rule: z.string().optional(),
});

export const ClipSchema = z
  .object({
    id: z.string().min(1),
    deviceId: z.string().min(1),
    sourceApp: SourceAppSchema,
    capturedAt: IsoDateSchema,
    type: ClipTypeSchema,
    content: z.string().optional(),
    blobRef: z.string().optional(),
    preview: z.string(),
    size: z.number().int().nonnegative(),
    sha256: z.string(),
    filter: FilterSchema,
  })
  .refine((c) => c.filter.status === "clean" || c.content === undefined, { message: "a masked or blocked clip never carries content", path: ["content"] })
  .refine((c) => c.filter.status === "clean" || c.blobRef === undefined, { message: "a masked or blocked clip never carries a blob", path: ["blobRef"] });
export type Clip = z.infer<typeof ClipSchema>;

export const PinnedClipSchema = z
  .object({
    id: z.string().min(1),
    clipId: z.string().min(1),
    type: ClipTypeSchema,
    content: z.string().optional(),
    blobRef: z.string().optional(),
    sourceDevice: z.string().min(1),
    sourceApp: SourceAppSchema,
    capturedAt: IsoDateSchema,
    pinnedBy: z.string().min(1),
    pinnedAt: IsoDateSchema,
    label: z.string().optional(),
    sessionRef: z.string().optional(),
  })
  .refine((p) => p.content !== undefined || p.blobRef !== undefined, { message: "a pin has content or a blobRef", path: ["content"] });
export type PinnedClip = z.infer<typeof PinnedClipSchema>;

export const PickSourceSchema = z.enum(["recent", "clipboard", "local", "shared"]);
export type PickSource = z.infer<typeof PickSourceSchema>;

export const PickRequestSchema = z.object({
  requestId: z.string().min(1),
  hostApp: SourceAppSchema,
  purpose: z.string(),
  mode: z.enum(["pick", "save"]),
  accept: z.array(z.string()),
  sources: z.array(PickSourceSchema),
  multiple: z.boolean(),
  sessionRef: z.string().optional(),
  saveAs: z.object({ name: z.string().min(1), mime: z.string(), blobRef: z.string() }).optional(),
  /** Where Jolt's request tab opens: a Shared path (`/Snips`) or a This PC folder (`pc-1:/Documents`); absent: the Shared root. */
  start: z.string().optional(),
});
export type PickRequest = z.infer<typeof PickRequestSchema>;

export const ErrorBodySchema = z.object({ code: z.string(), message: z.string() });

export const PickEntrySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("item"), item: ItemSchema }),
  z.object({ kind: z.literal("clip"), clip: z.union([ClipSchema, PinnedClipSchema]) }),
]);

export const PickResultSchema = z.object({
  requestId: z.string().min(1),
  status: z.enum(["ok", "cancelled", "error"]),
  items: z.array(PickEntrySchema).optional(),
  localPath: z.string().optional(),
  error: ErrorBodySchema.optional(),
});
export type PickResult = z.infer<typeof PickResultSchema>;

export const RegisterResponseSchema = z.object({ app: SourceAppSchema, token: z.string().min(16) });
export const ListResponseSchema = z.object({ items: z.array(z.union([ItemSchema, PinnedClipSchema, ClipSchema])) });
export const OkSchema = z.object({ ok: z.literal(true) });

/** The Agent's SSE events a host app may see (Jolt-internal `jolt.*` events are not among them). */
export const JoltEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("clip.captured"), clip: ClipSchema }),
  z.object({ type: z.literal("clip.deleted"), id: z.string() }),
  z.object({ type: z.literal("item.changed"), path: z.string().optional() }),
  z.object({ type: z.literal("core.status"), coreReachable: z.boolean() }),
]);
export type JoltEvent = z.infer<typeof JoltEventSchema>;

/** A clip that is not clean (masked or blocked): never handed to a host app. */
export const isRefusedClip = (v: unknown): boolean =>
  typeof v === "object" && v !== null && "filter" in v && (v as { filter?: { status?: unknown } }).filter?.status !== "clean";
