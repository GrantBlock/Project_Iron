// SPDX-License-Identifier: AGPL-3.0-only
// Burst data model (SPEC "Data model"): zod schemas shared by the app and the fake Netting server.
// All times are ISO-8601 UTC strings ending in Z (no offsets).
import { z } from "zod";

/** ISO-8601 UTC timestamp, e.g. 2026-12-14T10:44:00Z or 2026-12-14T10:44:00.000Z. */
export const IsoUtcSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/, "ISO-8601 UTC time (Z)")
  .refine((s) => !Number.isNaN(Date.parse(s)), "valid date");

/** IANA time zone name, e.g. America/Chicago. */
export const TzSchema = z.string().min(1).refine((tz) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "IANA time zone");

export const ScopeSchema = z.enum(["local", "shared"]);
export const DeviceKindSchema = z.enum(["pc", "server", "cloud", "phone"]);
export const AgentKindSchema = z.enum(["iron", "claude-code", "netting-job", "frag"]);
export const ScheduleTypeSchema = z.enum(["recurring", "once", "manual"]);
export const ScheduleSourceTypeSchema = z.enum(["iron-manifest", "claude-trigger", "task-scheduler", "systemd", "hook"]);
export const RunStatusSchema = z.enum([
  "planned",
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "skipped",
  "missed",
  "parked",
]);
export const RunTriggerSchema = z.enum(["schedule", "manual", "retry", "wake"]);
export const RunEventTypeSchema = z.enum(["queued", "started", "heartbeat", "log", "output", "status", "ended"]);
export const ConflictSeveritySchema = z.enum(["info", "warning", "error"]);

export const DeviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: DeviceKindSchema,
  headscaleNode: z.string().optional(),
  os: z.string(),
  online: z.boolean(),
  lastSeen: IsoUtcSchema,
});

export const AgentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: AgentKindSchema,
  role: z.string().optional(),
  team: z.string().optional(),
  defaultDeviceId: z.string().optional(),
  colour: z.string().min(1),
  scope: ScopeSchema,
  source: z.object({ type: z.string().min(1), ref: z.string() }),
  enabled: z.boolean(),
});

export const ScheduleSchema = z.object({
  id: z.string().min(1),
  agentId: z.string().min(1),
  title: z.string(),
  type: ScheduleTypeSchema,
  cron: z.string().optional(),
  rrule: z.string().optional(),
  runAt: IsoUtcSchema.optional(),
  tz: TzSchema,
  expectedDurationMin: z.number().positive().optional(),
  deviceId: z.string().min(1),
  account: z.string().optional(),
  source: z.object({ type: ScheduleSourceTypeSchema, ref: z.string() }),
  paused: z.boolean(),
  scope: ScopeSchema,
});

export const OutputRefSchema = z.object({
  joltPath: z.string().min(1),
  scope: ScopeSchema,
  kind: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export const RunSchema = z.object({
  id: z.string().min(1),
  scheduleId: z.string().optional(),
  agentId: z.string().min(1),
  deviceId: z.string().min(1),
  account: z.string().optional(),
  status: RunStatusSchema,
  trigger: RunTriggerSchema,
  plannedStart: IsoUtcSchema.optional(),
  startedAt: IsoUtcSchema.optional(),
  endedAt: IsoUtcSchema.optional(),
  durationMs: z.number().int().nonnegative().optional(),
  exitCode: z.number().int().optional(),
  summary: z.string().optional(),
  logRef: z.string(),
  outputs: z.array(OutputRefSchema),
  sessionRef: z.string().optional(),
  links: z
    .object({ issue: z.string().optional(), pullRequest: z.string().optional(), branch: z.string().optional() })
    .optional(),
  scope: ScopeSchema,
});

export const RunEventSchema = z.object({
  runId: z.string().min(1),
  seq: z.number().int().nonnegative(),
  ts: IsoUtcSchema,
  type: RunEventTypeSchema,
  payload: z.record(z.unknown()),
});

export const EventSchema = z.object({
  id: z.string().min(1),
  calendarId: z.string().min(1),
  title: z.string(),
  start: IsoUtcSchema,
  end: IsoUtcSchema,
  allDay: z.boolean(),
  rrule: z.string().optional(),
  location: z.string().optional(),
  notes: z.string().optional(),
});

export const ConflictSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  runIds: z.array(z.string().min(1)),
  window: z.object({ start: IsoUtcSchema, end: IsoUtcSchema }),
  rule: z.string().min(1),
  severity: ConflictSeveritySchema,
});

/** A planned occurrence expanded from a schedule (not stored; SPEC "Rules"). */
export const OccurrenceSchema = z.object({
  scheduleId: z.string().min(1),
  agentId: z.string().min(1),
  deviceId: z.string().min(1),
  plannedStart: IsoUtcSchema,
  plannedEnd: IsoUtcSchema,
});

export type Scope = z.infer<typeof ScopeSchema>;
export type RunStatus = z.infer<typeof RunStatusSchema>;
export type Device = z.infer<typeof DeviceSchema>;
export type Agent = z.infer<typeof AgentSchema>;
export type Schedule = z.infer<typeof ScheduleSchema>;
export type OutputRef = z.infer<typeof OutputRefSchema>;
export type Run = z.infer<typeof RunSchema>;
export type RunEvent = z.infer<typeof RunEventSchema>;
export type Event = z.infer<typeof EventSchema>;
export type Conflict = z.infer<typeof ConflictSchema>;
export type Occurrence = z.infer<typeof OccurrenceSchema>;

// ---------- Integration contract calls (B07, ISSUES row 4: Draft (not yet approved by Grant)) ----------
/** POST /api/integrations/jolt/open */
export const JoltOpenSchema = z.object({ joltPath: z.string().min(1) }).strict();
/** POST /api/integrations/shatter/open */
export const ShatterOpenSchema = z.object({ sessionRef: z.string().min(1) }).strict();
/** POST /api/integrations/distill/append */
export const DistillAppendSchema = z.object({ runId: z.string().min(1), summary: z.string().min(1) }).strict();
export const INTEGRATION_SCHEMAS = {
  "/api/integrations/jolt/open": JoltOpenSchema,
  "/api/integrations/shatter/open": ShatterOpenSchema,
  "/api/integrations/distill/append": DistillAppendSchema,
} as const;
export type IntegrationPath = keyof typeof INTEGRATION_SCHEMAS;
