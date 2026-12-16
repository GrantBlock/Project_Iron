// SPDX-License-Identifier: AGPL-3.0-only
// T2: the SPEC "Data model" as zod schemas. Each schema is also the app's type (z.infer). test/CONTRACT-TESTS.md, part 1.
import { z } from "zod";

/** ISO-8601 date-time, e.g. 2026-12-12T10:00:00.000Z (A: the SPEC is silent on the date format). */
export const IsoDateSchema = z.iso.datetime({ offset: true });

export const OsSchema = z.enum(["windows", "macos", "linux", "android", "ios"]);

export const DeviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  os: OsSchema,
  agentVersion: z.string(),
  lastSeen: IsoDateSchema,
  online: z.boolean(),
});
export type Device = z.infer<typeof DeviceSchema>;

export const EDITOR_APP = "collide";

export const SOURCE_APPS = [EDITOR_APP, "shatter", "frag", "jolt", "hoard", "claude-app", "chatgpt-app", "claude-code", "other-app"] as const;
export const SourceAppSchema = z.enum(SOURCE_APPS);
export type SourceApp = z.infer<typeof SourceAppSchema>;

export const ScopeSchema = z.enum(["local", "shared"]);
export type Scope = z.infer<typeof ScopeSchema>;

/** The MIME type of a .jolt file (SPEC ".jolt files"). */
export const JOLT_MIME = "application/vnd.netting.jolt+zip";

export const ItemSchema = z.object({
  id: z.string().min(1),
  scope: ScopeSchema,
  name: z.string().min(1),
  kind: z.enum(["file", "folder"]),
  mime: z.string(),
  size: z.number().int().nonnegative(),
  /** Empty for folders. */
  sha256: z.string(),
  /** Shared: the Netting path ("/Projects/x.png"); local: the absolute path on sourceDevice. */
  path: z.string().min(1),
  sourceDevice: z.string(),
  sourceApp: SourceAppSchema,
  createdAt: IsoDateSchema,
  modifiedAt: IsoDateSchema,
  /** Shared only: increments on every write. */
  version: z.number().int().nonnegative().optional(),
  trashed: z.boolean(),
  tags: z.array(z.string()),
  sessionRef: z.string().optional(),
  format: z.enum(["jolt", "plain"]),
  ownerApp: z.enum([EDITOR_APP, "frag"]).optional(),
});
export type Item = z.infer<typeof ItemSchema>;

export const CLIP_TYPES = ["text", "markdown", "image", "file", "snip"] as const;
export const ClipTypeSchema = z.enum(CLIP_TYPES);
export type ClipType = z.infer<typeof ClipTypeSchema>;

export const FilterSchema = z.object({
  status: z.enum(["clean", "masked", "blocked"]),
  reason: z.enum(["os-private", "app-denylist", "secret-pattern", "size-limit"]).optional(),
  /** The rule id, never the matched text. */
  rule: z.string().optional(),
});

export const ClipSchema = z
  .object({
    id: z.string().min(1),
    deviceId: z.string().min(1),
    sourceApp: SourceAppSchema,
    capturedAt: IsoDateSchema,
    type: ClipTypeSchema,
    /** text/markdown only; absent when filter.status is not "clean". */
    content: z.string().optional(),
    /** image/file/snip: an Agent-local blob. */
    blobRef: z.string().optional(),
    /** First 200 characters or a thumbnail ref, already filtered. */
    preview: z.string(),
    size: z.number().int().nonnegative(),
    sha256: z.string(),
    filter: FilterSchema,
  })
  .refine((c) => c.filter.status === "clean" || c.content === undefined, {
    message: "a masked or blocked clip never carries content",
    path: ["content"],
  })
  .refine((c) => c.filter.status === "clean" || c.blobRef === undefined, {
    message: "a masked or blocked clip never carries a blob",
    path: ["blobRef"],
  });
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

export const PickRequestSchema = z.object({
  requestId: z.string().min(1),
  hostApp: SourceAppSchema,
  purpose: z.string(),
  mode: z.enum(["pick", "save"]),
  /** MIME globs. */
  accept: z.array(z.string()),
  sources: z.array(PickSourceSchema),
  multiple: z.boolean(),
  sessionRef: z.string().optional(),
  saveAs: z.object({ name: z.string().min(1), mime: z.string(), blobRef: z.string() }).optional(),
  /** R2-2 (A): where the request tab opens: a Shared path (`/Snips`) or a This PC location (`pc-1:/Documents`); absent: the Shared root. */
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
  /** A temp copy on the host's PC, readable by the host app. */
  localPath: z.string().optional(),
  error: ErrorBodySchema.optional(),
});
export type PickResult = z.infer<typeof PickResultSchema>;

/** Every error answer of both fakes (and later the real core and Agent). */
export const ErrorSchema = z.object({ error: ErrorBodySchema });
export type ErrorBody = z.infer<typeof ErrorSchema>;

export const ConflictSchema = z.object({
  error: z.object({ code: z.literal("conflict"), message: z.string() }),
  current: ItemSchema,
});
export type Conflict = z.infer<typeof ConflictSchema>;

export const OkSchema = z.object({ ok: z.literal(true) });

/** What Jolt shows in its status pill (T2). */
export const NettingStatusSchema = z.enum(["connected", "connecting", "unreachable"]);
export type NettingStatus = z.infer<typeof NettingStatusSchema>;
