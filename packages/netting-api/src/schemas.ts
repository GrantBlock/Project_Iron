// SPDX-License-Identifier: Apache-2.0
// @netting/api: the zod models of SPEC §4. The same shapes, by hand, are in ../openapi.yaml (OpenAPI 3.1).
// No DOM and no Node APIs: this file runs in browsers, Electron, the Agent, core and tests.
import { z } from "zod/v4";

/** ISO-8601 date-time (UTC `Z` or an offset). */
const Timestamp = z.iso.datetime({ offset: true });
const Id = z.string().min(1);
const Bytes = z.number().int().min(0);
const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);
/** A field that may hold any JSON value but must be present. */
const AnyRequired = z.unknown().refine((v) => v !== undefined, { message: "Required" });

export const Scope = z.enum(["status", "files:read", "files:write", "clips", "sessions", "ai", "voice", "schedules", "remote", "ports", "admin"]);
export type Scope = z.infer<typeof Scope>;

export const SourceApp = z.enum(["shatter", "collide", "frag", "jolt", "distill", "burst", "hoard", "netting", "claude-app", "chatgpt-app", "claude-code", "other-app"]);
export type SourceApp = z.infer<typeof SourceApp>;

export const AiServiceConfig = z.object({
  kind: z.enum(["claude", "openai", "local"]),
  model: z.string().min(1),
  endpoint: z.string().optional(),
  /** A reference to the key in the host secret store, never the key. */
  credentialRef: z.string().min(1),
});
export type AiServiceConfig = z.infer<typeof AiServiceConfig>;

export const User = z.object({
  id: Id,
  name: z.string().min(1),
  role: z.enum(["admin", "member"]),
  quotaBytes: Bytes,
  aiService: AiServiceConfig,
  createdAt: Timestamp,
});
export type User = z.infer<typeof User>;

export const NetPath = z.enum(["direct", "relayed"]);

export const Device = z.object({
  id: Id,
  userId: Id,
  name: z.string().min(1),
  kind: z.enum(["host", "pc", "phone", "tablet", "browser"]),
  os: z.enum(["windows", "linux", "macos", "ios", "android"]),
  headscaleNodeId: z.string(),
  tags: z.array(z.enum(["tag:host", "tag:pc", "tag:phone"])),
  online: z.boolean(),
  lastSeen: Timestamp,
  path: NetPath.optional(),
  agentVersion: z.string().optional(),
  capabilities: z.array(z.enum(["vnc", "clip-capture", "app-launch", "window-stream", "ai-workload"])),
  scopes: z.array(Scope),
  pairedAt: Timestamp,
  revokedAt: Timestamp.optional(),
});
export type Device = z.infer<typeof Device>;

const Usage = z.object({ used: Bytes, total: Bytes });

export const DeviceReport = z.object({
  deviceId: Id,
  at: Timestamp,
  cpuPct: z.number().min(0).max(100),
  ram: Usage,
  gpus: z.array(z.object({ name: z.string(), utilPct: z.number().min(0).max(100), vramUsed: Bytes, vramTotal: Bytes })),
  disks: z.array(z.object({ mount: z.string(), used: Bytes, total: Bytes })),
  appsRunning: z.array(z.object({ app: z.string(), version: z.string(), running: z.boolean() })),
});
export type DeviceReport = z.infer<typeof DeviceReport>;

export const AuthorizedRoot = z.object({
  deviceId: Id,
  path: z.string().min(1),
  access: z.enum(["read", "read-write"]),
  label: z.string(),
});
export type AuthorizedRoot = z.infer<typeof AuthorizedRoot>;

export const Item = z.object({
  id: Id,
  userId: Id,
  scope: z.enum(["local", "shared"]),
  name: z.string().min(1),
  kind: z.enum(["file", "folder"]),
  mime: z.string(),
  size: Bytes,
  sha256: Sha256,
  path: z.string().min(1),
  sourceDevice: Id,
  sourceApp: SourceApp,
  createdAt: Timestamp,
  modifiedAt: Timestamp,
  /** Also the ETag (Distill "rev", Hoard "etag"). */
  version: z.number().int().min(0),
  format: z.enum(["jolt", "plain"]),
  ownerApp: z.enum(["collide", "frag"]).optional(),
  trashed: z.boolean(),
  tags: z.array(z.string()),
  sessionRef: z.string().optional(),
});
export type Item = z.infer<typeof Item>;

export const ItemVersion = z.object({
  itemId: Id,
  version: z.number().int().min(0),
  sha256: Sha256,
  size: Bytes,
  savedAt: Timestamp,
  savedBy: Id,
  reason: z.enum(["update", "merge"]),
});
export type ItemVersion = z.infer<typeof ItemVersion>;

export const TrashEntry = z.object({
  id: Id,
  itemId: Id,
  path: z.string().min(1),
  trashedAt: Timestamp,
  trashedBy: Id,
  reason: z.enum(["delete", "overwrite"]),
  expiresAt: Timestamp,
});
export type TrashEntry = z.infer<typeof TrashEntry>;

/** Upload parts are 5 MiB (SPEC 3.2). */
export const UPLOAD_PART_SIZE = 5_242_880;

export const Upload = z.object({
  id: Id,
  userId: Id,
  targetPath: z.string().min(1),
  size: Bytes,
  sha256: Sha256,
  partSize: z.literal(UPLOAD_PART_SIZE),
  partsDone: z.number().int().min(0),
  /** (A) SPEC leaves the values open. */
  state: z.enum(["open", "complete", "failed"]),
});
export type Upload = z.infer<typeof Upload>;

export const ClipType = z.enum(["text", "markdown", "image", "file", "snip"]);

export const ClipFilter = z.object({
  status: z.enum(["clean", "masked", "blocked"]),
  reason: z.enum(["os-private", "app-denylist", "secret-pattern", "size-limit"]).optional(),
  rule: z.string().optional(),
});

export const Clip = z.object({
  id: Id,
  deviceId: Id,
  sourceApp: SourceApp,
  capturedAt: Timestamp,
  type: ClipType,
  content: z.string().optional(),
  blobRef: z.string().optional(),
  preview: z.string(),
  size: Bytes,
  sha256: Sha256,
  filter: ClipFilter,
});
export type Clip = z.infer<typeof Clip>;

export const PinnedClip = z.object({
  id: Id,
  clipId: Id,
  userId: Id,
  type: ClipType,
  content: z.string().optional(),
  blobRef: z.string().optional(),
  sourceDevice: Id,
  sourceApp: SourceApp,
  capturedAt: Timestamp,
  pinnedBy: Id,
  pinnedAt: Timestamp,
  label: z.string().optional(),
  sessionRef: z.string().optional(),
});
export type PinnedClip = z.infer<typeof PinnedClip>;

export const SessionRecord = z.object({
  id: Id,
  kind: z.enum(["shatter", "frag", "voice"]),
  ownerApp: SourceApp,
  userId: Id,
  scope: z.enum(["local", "shared"]),
  ownerDevice: Id,
  sharedId: z.string().optional(),
  version: z.number().int().min(0),
  createdAt: Timestamp,
  modifiedAt: Timestamp,
  /** The app's own document; core does not look inside. */
  body: AnyRequired,
});
export type SessionRecord = z.infer<typeof SessionRecord>;

export const AiRequest = z.object({
  id: Id,
  userId: Id,
  deviceId: Id,
  app: SourceApp,
  action: z.string().min(1),
  service: z.string().min(1),
  startedAt: Timestamp,
  endedAt: Timestamp.optional(),
  tokensIn: z.number().int().min(0).optional(),
  tokensOut: z.number().int().min(0).optional(),
  /** (A) SPEC leaves the values open. */
  status: z.enum(["running", "ok", "error"]),
});
export type AiRequest = z.infer<typeof AiRequest>;

export const RemoteSession = z.object({
  id: Id,
  deviceId: Id,
  requestedBy: Id,
  protocol: z.literal("vnc"),
  mode: z.enum(["view-only", "control"]),
  state: z.enum(["starting", "live", "ended", "failed"]),
  ticketHash: z.string().min(1),
  ticketExpiresAt: Timestamp,
  startedAt: Timestamp,
  lastActivityAt: Timestamp,
  endedAt: Timestamp.optional(),
  endReason: z.enum(["user", "idle", "revoked", "error"]).optional(),
});
export type RemoteSession = z.infer<typeof RemoteSession>;

export const Port = z.object({
  id: Id,
  userId: Id,
  label: z.string(),
  project: z.string(),
  deviceId: Id,
  port: z.number().int().min(1).max(65535),
  scheme: z.enum(["http", "https"]),
  path: z.string(),
  protocol: z.enum(["vnc", "web", "custom"]),
  showOnPhones: z.boolean(),
  createdBy: z.enum(["shatter", "cli"]),
  status: z.enum(["up", "down", "unknown"]),
  lastChecked: Timestamp,
  /** A plain string: `https://<port-id>.ports.[netting-host]/` is not a valid URL. */
  proxyUrl: z.string().optional(),
});
export type Port = z.infer<typeof Port>;

export const FeedTopic = z.enum(["devices", "files", "clips", "sessions", "ports", "runs", "speech", "remote", "core"]);
export type FeedTopic = z.infer<typeof FeedTopic>;

export const FeedEvent = z.object({
  /** (A) A decimal string, monotonic per core. */
  id: z.string().min(1),
  topic: FeedTopic,
  type: z.string().min(1),
  at: Timestamp,
  userId: Id,
  subject: z.object({ kind: z.string().min(1), id: Id }),
  payload: AnyRequired,
});
export type FeedEvent = z.infer<typeof FeedEvent>;

/** Every error body: `{ code, message }`. Named ApiError so it does not shadow the global Error. */
export const ApiError = z.object({ code: z.string().min(1), message: z.string() });
export type ApiError = z.infer<typeof ApiError>;

/** A list page; `nextCursor: null` on the last page. */
export const Page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });
export type Page<T> = { items: T[]; nextCursor: string | null };

export const Health = z.object({
  ok: z.boolean(),
  version: z.string(),
  uptimeS: z.number().min(0),
  diskFreeBytes: Bytes.optional(),
  relay: z.unknown().optional(),
  /** The caller's path to the host. */
  path: NetPath.optional(),
});
export type Health = z.infer<typeof Health>;

export const PairRequest = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["pc", "phone", "tablet", "browser"]),
  os: z.enum(["windows", "linux", "macos", "ios", "android"]),
});
export type PairRequest = z.infer<typeof PairRequest>;

export const PairResponse = z.object({ deviceId: Id, token: z.string().min(1), scopes: z.array(Scope) });
export type PairResponse = z.infer<typeof PairResponse>;

// Voice (VOICE.md "Data model", V8). Shapes marked (A) are Lydia's picks where VOICE.md is silent (TEST-CONTRACT V8).
const Ms = z.number().int().min(0);
const Speaker = z.enum(["agent", "user"]);

export const VoiceMode = z.enum(["push_to_talk", "call"]);
export type VoiceMode = z.infer<typeof VoiceMode>;

export const VoiceSession = z.object({
  id: Id,
  kind: z.literal("talkthrough"),
  mode: VoiceMode,
  issuesPath: z.string().min(1),
  startedAt: Timestamp,
  endedAt: Timestamp.optional(),
  state: z.enum(["live", "paused", "ended"]),
  currentIssueId: z.string(),
  answered: z.array(z.string()),
  deferred: z.array(z.string()),
  /** Exists once the session record is written to Frag storage (V7) (A). */
  fragSessionId: Id.optional(),
});
export type VoiceSession = z.infer<typeof VoiceSession>;

/** Extracted from the pasted text; never written back into it. */
export const IssueEntry = z.object({
  n: z.number().int().min(1),
  label: z.string().min(1),
  question: z.string(),
  options: z.array(z.string()),
  sourceExcerpt: z.string(),
  answer: z.string().optional(),
  notes: z.string().optional(),
  status: z.enum(["open", "answered", "deferred"]),
});
export type IssueEntry = z.infer<typeof IssueEntry>;

export const Turn = z.object({ sessionId: Id, speaker: Speaker, text: z.string(), startMs: Ms, endMs: Ms })
  .refine((t) => t.endMs >= t.startMs, { message: "endMs is before startMs", path: ["endMs"] });
export type Turn = z.infer<typeof Turn>;

/** Kept until the Jolt write succeeds. */
export const PendingWrite = z.object({
  sessionId: Id,
  issueId: Id,
  field: z.enum(["answer", "notes"]),
  text: z.string(),
  confirmedAt: Timestamp,
  written: z.boolean(),
});
export type PendingWrite = z.infer<typeof PendingWrite>;

export const TranscribeJob = z.object({
  id: Id,
  path: z.string().min(1),
  state: z.enum(["queued", "running", "done", "failed"]),
  transcriptPath: z.string().optional(),
  error: z.string().optional(),
});
export type TranscribeJob = z.infer<typeof TranscribeJob>;

/** WebRTC data channel, for Hoard's live captions. `text` may be empty. */
export const Caption = z.object({ speaker: Speaker, text: z.string(), final: z.boolean() });
export type Caption = z.infer<typeof Caption>;

export const VoiceSessionCreate = z.object({ kind: z.literal("talkthrough"), path: z.string().min(1), mode: VoiceMode });
export type VoiceSessionCreate = z.infer<typeof VoiceSessionCreate>;

/** (A) */
export const WebrtcOffer = z.object({ type: z.literal("offer"), sdp: z.string().min(1) });
export type WebrtcOffer = z.infer<typeof WebrtcOffer>;
/** (A) */
export const VoiceSessionCreated = z.object({ sessionId: Id, webrtcOffer: WebrtcOffer });
export type VoiceSessionCreated = z.infer<typeof VoiceSessionCreated>;
/** (A) */
export const WebrtcAnswer = z.object({ type: z.literal("answer"), sdp: z.string().min(1) });
export type WebrtcAnswer = z.infer<typeof WebrtcAnswer>;
export const VoiceModeSwitch = z.object({ mode: VoiceMode });
export type VoiceModeSwitch = z.infer<typeof VoiceModeSwitch>;
/** (A) Push-to-talk marks on the data channel, around each held clip on the audio track. */
export const PttMark = z.object({ type: z.enum(["ptt.start", "ptt.stop"]), clipId: Id, atMs: Ms });
export type PttMark = z.infer<typeof PttMark>;
