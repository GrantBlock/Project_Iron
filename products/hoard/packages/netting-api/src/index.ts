// @hoard/netting-api — the Netting core contract Hoard builds against (SPEC "Netting core APIs Hoard needs",
// "Data model"). zod schemas here; the same shapes, hand-written, in ../openapi.yaml (OpenAPI 3.1).
// Base `/api/v1`. JSON. `Authorization: Bearer <device token>`. Lists: cursors + ETag. Every POST: `Idempotency-Key`.
// Errors: `{ code, message }`. No DOM, no Node APIs: this file runs in the browser, in Node tests and in the fake.
import { z } from "zod";

/** ISO-8601 date-time string (with `Z` or an offset). */
const Timestamp = z.iso.datetime({ offset: true });
const Id = z.string().min(1);

export const Scope = z.enum(["status", "jolt:read", "jolt:write", "frag", "ports"]);
export type Scope = z.infer<typeof Scope>;

export const Device = z.object({
  id: Id,
  name: z.string(),
  scopes: z.array(Scope),
  pairedAt: Timestamp,
  /** A plain string: the placeholder `https://[netting-host]` is not a valid URL. */
  serverUrl: z.string(),
});
export type Device = z.infer<typeof Device>;

export const NetPath = z.enum(["direct", "relayed"]);

export const NodeStatus = z.object({
  id: Id,
  name: z.string(),
  os: z.string(),
  online: z.boolean(),
  /** null: the computer has never been seen. */
  lastSeen: Timestamp.nullable(),
  path: NetPath,
  apps: z.array(z.object({ app: z.string(), running: z.boolean(), version: z.string() })),
});
export type NodeStatus = z.infer<typeof NodeStatus>;

export const FileEntry = z.object({
  id: Id,
  path: z.string(),
  name: z.string(),
  kind: z.enum(["folder", "file"]),
  mime: z.string(),
  size: z.number().int().min(0),
  modifiedAt: Timestamp,
  modifiedBy: z.string(),
  etag: z.string(),
});
export type FileEntry = z.infer<typeof FileEntry>;

export const Clip = z.object({
  id: Id,
  type: z.enum(["text", "markdown", "image", "file"]),
  origin: z.string(),
  sourcePC: z.string(),
  createdAt: Timestamp,
  pinned: z.boolean(),
  /** Masked by the server (password/key filter): `preview` never holds the full value. */
  masked: z.boolean(),
  preview: z.string(),
});
export type Clip = z.infer<typeof Clip>;

export const FragSession = z.object({
  id: Id,
  title: z.string(),
  updatedAt: Timestamp,
  summary: z.string().optional(),
});
export type FragSession = z.infer<typeof FragSession>;

export const Attachment = z.object({ id: Id, name: z.string(), mime: z.string(), size: z.number().int().min(0) });
export type Attachment = z.infer<typeof Attachment>;

export const FragItem = z.object({
  id: Id,
  sessionId: Id,
  kind: z.enum(["message", "answer", "note", "capture"]),
  /** Markdown. */
  body: z.string(),
  attachments: z.array(Attachment),
  fromDevice: z.string(),
  createdAt: Timestamp,
});
export type FragItem = z.infer<typeof FragItem>;

export const PortStatus = z.enum(["up", "down", "unknown"]);

export const MobilePort = z.object({
  id: Id,
  label: z.string(),
  project: z.string(),
  nodeId: Id,
  port: z.number().int().min(1).max(65535),
  scheme: z.enum(["http", "https"]),
  path: z.string(),
  showOnPhones: z.boolean(),
  createdBy: z.enum(["shatter", "hoard", "cli"]),
  status: PortStatus,
  lastChecked: Timestamp,
  /** A plain string: `https://<port-id>.ports.[netting-host]/`. */
  proxyUrl: z.string(),
});
export type MobilePort = z.infer<typeof MobilePort>;

export const Health = z.object({
  ok: z.literal(true),
  version: z.string(),
  uptimeS: z.number().min(0),
  diskFreeBytes: z.number().min(0),
  relay: z.unknown(),
  /** This device's path to the host. */
  path: NetPath,
});
export type Health = z.infer<typeof Health>;

export const ApiError = z.object({ code: z.string(), message: z.string() });
export type ApiError = z.infer<typeof ApiError>;

/** A list page: `{ items, nextCursor }`; `nextCursor: null` on the last page. */
export const Page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });
export type Page<T> = { items: T[]; nextCursor: string | null };

// ---- Request/response bodies (the endpoints of the SPEC table) ----

export const PairRequest = z.object({ code: z.string().min(1), name: z.string() });
/** PATCH /me (Draft, ISSUES 14): the device's new name, trimmed, 1 to 40 characters. */
export const DEVICE_NAME_MAX = 40;
export const DeviceRename = z.object({ name: z.string().trim().min(1).max(DEVICE_NAME_MAX) });
export const PairResponse = z.object({ device: Device, token: z.string().min(1) });
export const FileChanged = z.object({ id: Id, path: z.string(), etag: z.string() });
export const FileSaved = z.object({ id: Id, etag: z.string() });
export const FileCreate = z.object({ folder: z.string(), name: z.string().min(1), uploadId: Id.optional(), body: z.string().optional() });
export const ClipCreate = z.object({ type: z.literal("text"), body: z.string() });
/** GET /jolt/clips/{id} (A, H5 review r1): the full text of a clip, for Copy. A masked clip is refused (403). */
export const ClipText = z.object({ id: Id, body: z.string() });
export type ClipText = z.infer<typeof ClipText>;
export const NoteCreate = z.object({ body: z.string(), uploadIds: z.array(Id).optional() });
export const MessageCreate = NoteCreate;
export const FragThread = z.object({ session: FragSession, items: z.array(FragItem) });
export const UploadCreate = z.object({ name: z.string().min(1), mime: z.string(), size: z.number().int().min(1) });
export const UploadCreated = z.object({ id: Id, partSize: z.number().int().min(1), partCount: z.number().int().min(1) });
export const UploadPart = z.object({ n: z.number().int().min(1), size: z.number().int().min(0) });
export const UploadComplete = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) });
export const UploadDone = z.object({ id: Id, size: z.number().int().min(1), sha256: z.string() });
export const PortOpened = z.object({ proxyUrl: z.string(), expiresAt: Timestamp });
export const FragDelta = z.object({ sessionId: Id, itemId: Id, delta: z.string() });
export const PortStatusChange = z.object({ id: Id, status: PortStatus, lastChecked: Timestamp });
export const PortRemoved = z.object({ id: Id });

// ---- Transcription (H11; Draft (not yet approved by Grant); products/netting/VOICE.md, Transcription row) ----

/** POST /transcribe. `path` is the path Netting core gave the uploaded file (`/Frag/uploads/<uploadId>/<name>`, A). */
export const TranscribeRequest = z.object({ path: z.string().min(1), language: z.string().optional() });
export type TranscribeRequest = z.infer<typeof TranscribeRequest>;
/** 202 (or 200 on an idempotent replay): the job's id. */
export const TranscribeAccepted = z.object({ jobId: Id });
export const TranscribeJobState = z.enum(["queued", "running", "done", "failed"]);
/** GET /jobs/{jobId}. */
export const TranscribeJob = z.object({
  id: Id,
  path: z.string(),
  state: TranscribeJobState,
  transcriptPath: z.string().optional(),
  error: z.string().optional(),
});
export type TranscribeJob = z.infer<typeof TranscribeJob>;
/** Change-feed event `transcript.done`: the transcript of `path` is the Jolt file at `transcriptPath`. */
export const TranscriptDone = z.object({ path: z.string().min(1), transcriptPath: z.string().min(1) });
export type TranscriptDone = z.infer<typeof TranscriptDone>;

/** GET /jolt/shared query (H4 adds `recent`, A): `path` lists one folder, `q` searches below it, `recent=N` returns
 *  the N newest files of the whole tree (folders excluded), newest first by `modifiedAt`, as one page. */
export const SHARED_RECENT_MAX = 50;
export const SharedQuery = z.object({
  path: z.string().optional(),
  q: z.string().optional(),
  recent: z.coerce.number().int().min(1).max(SHARED_RECENT_MAX).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type SharedQuery = z.infer<typeof SharedQuery>;

// ---- Server-sent events (`GET /events`) ----

const ev = <T extends string, D extends z.ZodType>(type: T, data: D) => z.object({ id: z.string().min(1), type: z.literal(type), data });

export const SseEvent = z.discriminatedUnion("type", [
  ev("node.status", NodeStatus),
  ev("clip.added", Clip),
  ev("clip.pinned", Clip),
  ev("file.changed", FileChanged),
  ev("frag.note.added", FragItem),
  ev("frag.delta", FragDelta),
  ev("frag.done", FragItem),
  ev("frag.session.updated", FragSession),
  ev("port.added", MobilePort),
  ev("port.status", PortStatusChange),
  ev("port.removed", PortRemoved),
  ev("transcript.done", TranscriptDone),
]);
export type SseEvent = z.infer<typeof SseEvent>;
export type SseEventType = SseEvent["type"];

export const SseEventTypes: SseEventType[] = SseEvent.options.map((o) => o.shape.type.value);

// ---- H12 Talk through (netting VOICE.md V8, Talk-through and Mode switch rows). Draft (not yet approved by Grant). ----
// Kept out of `SseEvent` and out of openapi.yaml `paths:` until the Planner adds them to the SPEC tables (ISSUES 50).

export const VoiceMode = z.enum(["push_to_talk", "call"]);
export type VoiceMode = z.infer<typeof VoiceMode>;
/** A WebRTC session description (offer from Netting, answer from Hoard). */
export const SessionDescription = z.object({ type: z.enum(["offer", "answer"]), sdp: z.string() });
export type SessionDescription = z.infer<typeof SessionDescription>;
/** POST /voice/sessions. `path`: the issues file's Jolt path, or (A) `frag:<sessionId>` for a Frag session. */
export const VoiceSessionCreate = z.object({ kind: z.literal("talkthrough"), path: z.string().min(1), mode: VoiceMode });
export const VoiceSessionCreated = z.object({ sessionId: Id, webrtcOffer: SessionDescription });
/** POST /voice/sessions/{id}/answer. */
export const VoiceAnswer = z.object({ answer: SessionDescription });
/** POST /voice/sessions/{id}/mode. */
export const VoiceModeChange = z.object({ mode: VoiceMode });
export const VoiceTurnRole = z.enum(["issue", "options", "user", "agent"]);
/** SSE `voice.turn`: one text turn of the transcript. */
export const VoiceTurn = z.object({ sessionId: Id, id: Id, role: VoiceTurnRole, text: z.string() });
export type VoiceTurn = z.infer<typeof VoiceTurn>;
export const CallState = z.enum(["listening", "speaking", "interrupted"]);
export type CallState = z.infer<typeof CallState>;
/** SSE `voice.state`: the Call state. */
export const VoiceState = z.object({ sessionId: Id, state: CallState });
/** GET /voice/sessions/{id} (VOICE.md data model, VoiceSession; `turns` (A) so a client that missed events catches up). */
export const VoiceSession = z.object({
  id: Id,
  kind: z.literal("talkthrough"),
  mode: VoiceMode,
  issuesPath: z.string(),
  state: z.enum(["live", "paused", "ended"]),
  startedAt: Timestamp,
  endedAt: Timestamp.optional(),
  currentIssueId: z.string().nullable(),
  answered: z.array(z.string()),
  deferred: z.array(z.string()),
  turns: z.array(VoiceTurn),
});
export type VoiceSession = z.infer<typeof VoiceSession>;

export const VoiceSseEvent = z.discriminatedUnion("type", [ev("voice.turn", VoiceTurn), ev("voice.state", VoiceState)]);
export type VoiceSseEvent = z.infer<typeof VoiceSseEvent>;
/** Every event the client delivers: the SPEC events plus the Draft voice events. */
export const AnyEvent = z.union([SseEvent, VoiceSseEvent]);
export type AnyEvent = SseEvent | VoiceSseEvent;
