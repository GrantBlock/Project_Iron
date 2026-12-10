// The chat editor's contract (D07): what the Designer sends a ChatClient and the edit operations
// it gets back. The operations are the tools in RUN.md ("How the chat editor works"). Safe in the
// browser: no key, no Node APIs.
import type { SizeMm } from "../design";

/** `[x, y, z]`: L (length, x), W (depth) and H (height), as everywhere in the Designer. */
export type Vec3 = readonly [number, number, number];

/**
 * One edit Claude (or a recorded reply) asks for. `part` names a part of the current version;
 * left out on `transform` (scale only) and `set_material`, the edit applies to the whole model.
 */
export type ChatOperation =
  | { type: "generate_mesh"; prompt: string }
  | { type: "refine_mesh"; version: string; prompt: string }
  | { type: "transform"; part?: string; scale_xyz_mm?: Vec3; translate_mm?: Vec3; rotate_deg?: Vec3 }
  | { type: "set_material"; part?: string; material: string }
  | { type: "set_visibility"; part: string; shown: boolean }
  | { type: "ask_user"; question: string };

export type ChatOperationType = ChatOperation["type"];

/** What a ChatClient answers: the reply text and the edits to apply, in order. */
export interface ChatResult {
  reply: string;
  operations: ChatOperation[];
}

/** One part as the chat sees it. */
export interface ChatPartContext {
  name: string;
  bodies: number;
  /** `[L, W, H]` in whole mm. */
  size: SizeMm;
  material: string;
  /** False while hidden in the view. */
  shown: boolean;
}

/** The design as the chat sees it: the current version's parts and every version's name. */
export interface ChatDesignContext {
  name: string;
  /** Name of the version the edits start from (the current one). */
  version: string;
  versions: { name: string; note: string }[];
  parts: ChatPartContext[];
  /** Overall `[L, W, H]` in whole mm. */
  size: SizeMm;
  /** The selected part, or null. */
  selected: string | null;
}

export interface ChatHistoryMessage {
  role: "user" | "assistant";
  text: string;
}

/** What the Designer sends: the design, the thread so far (oldest first) and the new message. */
export interface ChatRequest {
  design: ChatDesignContext;
  history: ChatHistoryMessage[];
  text: string;
}

/** Why a chat call failed. Hosts map it to an HTTP status with `chatErrorHttpStatus`. */
export type ChatErrorCode =
  | "invalid_input" // the request is malformed or too large
  | "invalid_reply" // the model answered something that is not a valid edit
  | "refused" // the model declined the request
  | "unauthorized" // the provider rejected the server's key
  | "rate_limited"
  | "upstream" // the provider failed or answered something unexpected
  | "timeout"
  | "network";

export const CHAT_ERROR_CODES: readonly ChatErrorCode[] = [
  "invalid_input",
  "invalid_reply",
  "refused",
  "unauthorized",
  "rate_limited",
  "upstream",
  "timeout",
  "network",
];

/** True for one of the ChatErrorCodes (a server's answer is checked before it is trusted). */
export function isChatErrorCode(value: unknown): value is ChatErrorCode {
  return typeof value === "string" && (CHAT_ERROR_CODES as readonly string[]).includes(value);
}

export class ChatClientError extends Error {
  override readonly name = "ChatClientError";
  constructor(
    message: string,
    readonly code: ChatErrorCode,
  ) {
    super(message);
  }
}

export interface ChatSendOptions {
  /** Aborts the call (the Designer aborts when it unmounts). */
  signal?: AbortSignal;
}

/** HTTP status a host's route handler answers for a chat error. */
export function chatErrorHttpStatus(code: ChatErrorCode): number {
  switch (code) {
    case "invalid_input":
      return 400;
    case "rate_limited":
      return 429;
    case "timeout":
      return 504;
    case "refused":
      return 422;
    case "invalid_reply":
    case "unauthorized":
    case "upstream":
    case "network":
      return 502;
  }
}

/** Limits of a chat request and result (A). The route reads at most 16 KB of JSON. */
export const CHAT_LIMITS = {
  /** Characters in the new message. */
  text: 2000,
  /** Messages of history sent; older ones are dropped first. */
  history: 20,
  /** Characters of one history message (longer ones are cut by the browser before sending). */
  historyText: 2000,
  /** Characters of the reply text. */
  reply: 4000,
  /** Operations in one reply. */
  operations: 20,
  /** Parts and versions in the design context. */
  parts: 100,
  versions: 100,
  /** Characters of a part, version, material or design name. */
  name: 120,
  /** Characters of a version note. */
  note: 200,
  /** Largest size or move in mm (100 m), largest rotation in degrees. */
  mm: 100_000,
  deg: 360,
} as const;
