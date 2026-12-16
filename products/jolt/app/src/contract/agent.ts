// SPDX-License-Identifier: AGPL-3.0-only
// T2: requests, answers and SSE events of the Netting Agent endpoints (SPEC "Netting Agent"). test/CONTRACT-TESTS.md.
import { z } from "zod";
import { ClipSchema, ClipTypeSchema, DeviceSchema, IsoDateSchema, ItemSchema, PickResultSchema, PickSourceSchema, PinnedClipSchema, ScopeSchema, SourceAppSchema } from "./models";

export const AgentStatusSchema = z.object({
  agentVersion: z.string(),
  device: DeviceSchema,
  tailnetUp: z.boolean(),
  coreReachable: z.boolean(),
  /** T9: whether this PC is enrolled with Netting core (optional so older Agents keep parsing; the fake always sends it). */
  enrolled: z.boolean().optional(),
  /** T9: `<host>:<port>` of the core this Agent talks to (shown read-only in Settings). */
  coreAddress: z.string().optional(),
});
/** T9: the synthetic one-time enrolment code (A: 4+4 characters without 0/O/1/I, valid 10 minutes; the real one is J9). */
export const ENROL_CODE_RE = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
export const EnrolCodeSchema = z.object({ code: z.string().regex(ENROL_CODE_RE), expiresAt: IsoDateSchema });
/** T9: the fake Agent's test control POST /v1/enrol/test/enrolled. */
export const EnrolTestRequestSchema = z.object({ enrolled: z.boolean() });
/** T9: GET/PUT /v1/settings/clips: clips kept 5..15 and the size limit in bytes, 50 to 250 MB (1 MB = 1 048 576 bytes),
 *  a whole number of MB (A: the page sends whole MB; test/contract/t9-settings refuses 100.5 MB). */
export const CLIP_LIMIT_BYTES = { min: 52_428_800, max: 262_144_000 } as const;
export const ClipLimitsSchema = z.object({
  historyMax: z.number().int().min(5).max(15),
  maxBytes: z
    .number()
    .int()
    .min(CLIP_LIMIT_BYTES.min)
    .max(CLIP_LIMIT_BYTES.max)
    .refine((n) => n % 1_048_576 === 0, { message: "a whole number of MB (1 MB = 1 048 576 bytes)" }),
});
export const ClipsResponseSchema = z.object({ clips: z.array(ClipSchema) });
/** T8: a folder an app may `put` into without UI (Shared: a Netting path; Local: an absolute folder in a Local root). */
export const GrantSchema = z.object({ scope: ScopeSchema, folder: z.string().min(1) });
export type Grant = z.infer<typeof GrantSchema>;
/** T8: `grants` omitted: no restriction (T2); `[]`: nothing granted. */
export const AppRegisterRequestSchema = z.object({ app: SourceAppSchema, grants: z.array(GrantSchema).optional() });
export const AppRegisterResponseSchema = z.object({ app: SourceAppSchema, token: z.string().min(16) });
export const LocalRootsResponseSchema = z.object({ roots: z.array(z.object({ id: z.string().min(1), name: z.string(), path: z.string().min(1) })) });
export const LocalListResponseSchema = z.object({
  path: z.string().min(1),
  items: z.array(ItemSchema.refine((i) => i.scope === "local", { message: "a local item" })),
});
/** T8: also clean clips (`type=clip`). */
export const JoltListResponseSchema = z.object({ items: z.array(z.union([ItemSchema, PinnedClipSchema, ClipSchema])) });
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
/** T8: pin / unpin through the Agent (A, test/T8-CONTRACT.md section 3). */
export const JoltPinRequestSchema = z.object({ clipId: z.string().min(1), label: z.string().optional(), sessionRef: z.string().optional() });
export const JoltUnpinRequestSchema = z.object({ pinnedId: z.string().min(1) });

/** T8: a request in the Agent's queue, as Jolt sees it (GET /v1/jolt/requests): the PickRequest plus the token's app; a
 *  save's `saveAs` never carries the bytes. */
export const JoltQueuedRequestSchema = z.object({
  requestId: z.string().min(1),
  hostApp: SourceAppSchema,
  app: SourceAppSchema,
  purpose: z.string(),
  mode: z.enum(["pick", "save"]),
  accept: z.array(z.string()),
  sources: z.array(PickSourceSchema),
  multiple: z.boolean(),
  sessionRef: z.string().optional(),
  saveAs: z.object({ name: z.string().min(1), mime: z.string(), blobRef: z.string() }).optional(),
  /** R2-2: the request tab's start folder, as the host sent it. */
  start: z.string().optional(),
});
export type JoltQueuedRequest = z.infer<typeof JoltQueuedRequestSchema>;
export const JoltRequestsResponseSchema = z.object({ requests: z.array(JoltQueuedRequestSchema) });
/** T8: where a save is written (POST /v1/jolt/requests/:id/save). R2-3: `folder` = the folder on screen at Save here (a Shared
 *  path, or for Local an absolute OS path inside the Local root); absent: Shared `/Inbox`, Local `<root>/Jolt` (T8). */
export const JoltSaveTargetSchema = z.object({ name: z.string(), scope: ScopeSchema, folder: z.string().optional() });
export const JoltSaveResultSchema = PickResultSchema;
/** T8: a pending registration (GET /v1/apps/registrations). */
export const JoltRegistrationSchema = z.object({ id: z.string().min(1), app: SourceAppSchema, grants: z.array(GrantSchema).optional() });
export type JoltRegistration = z.infer<typeof JoltRegistrationSchema>;
export const JoltRegistrationsResponseSchema = z.object({ registrations: z.array(JoltRegistrationSchema) });
export const JoltLogEntrySchema = z.object({
  at: IsoDateSchema,
  app: SourceAppSchema,
  action: z.enum(["register", "pick", "save", "put", "list", "open", "pin", "unpin"]),
  itemId: z.string().optional(),
  outcome: z.enum(["ok", "cancelled", "error"]).optional(),
});
export type JoltLogEntry = z.infer<typeof JoltLogEntrySchema>;

export const AgentEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("clip.captured"), clip: ClipSchema }),
  z.object({ type: z.literal("clip.deleted"), id: z.string() }),
  z.object({ type: z.literal("item.changed"), path: z.string().optional() }),
  z.object({ type: z.literal("core.status"), coreReachable: z.boolean() }),
  // T7: core's pin and peer-clip events, relayed unchanged.
  z.object({ type: z.literal("pin.added"), pin: PinnedClipSchema }),
  z.object({ type: z.literal("pin.removed"), id: z.string().min(1) }),
  z.object({ type: z.literal("peer.clips.changed"), deviceId: z.string().min(1) }),
  // T8: Jolt-internal events (the client kit drops them): a host's pick or save waits, closes; a registration waits,
  // closes; a host asked to show an item.
  z.object({ type: z.literal("jolt.pick.requested"), requestId: z.string().min(1), hostApp: SourceAppSchema, purpose: z.string(), mode: z.enum(["pick", "save"]) }),
  z.object({ type: z.literal("jolt.pick.closed"), requestId: z.string().min(1) }),
  z.object({ type: z.literal("jolt.registration.requested"), id: z.string().min(1), app: SourceAppSchema, grants: z.array(GrantSchema).optional() }),
  z.object({ type: z.literal("jolt.registration.closed"), id: z.string().min(1) }),
  z.object({ type: z.literal("jolt.open.requested"), item: ItemSchema }),
]);

export type AgentStatus = z.infer<typeof AgentStatusSchema>;
export type ClipsResponse = z.infer<typeof ClipsResponseSchema>;
export type AppRegisterResponse = z.infer<typeof AppRegisterResponseSchema>;
export type LocalRootsResponse = z.infer<typeof LocalRootsResponseSchema>;
export type LocalListResponse = z.infer<typeof LocalListResponseSchema>;
export type JoltListResponse = z.infer<typeof JoltListResponseSchema>;
export type FilterSettings = z.infer<typeof FilterSettingsSchema>;
export type EnrolCode = z.infer<typeof EnrolCodeSchema>;
export type ClipLimits = z.infer<typeof ClipLimitsSchema>;
export type AgentEvent = z.infer<typeof AgentEventSchema>;
