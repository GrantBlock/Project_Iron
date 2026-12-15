// SPDX-License-Identifier: Apache-2.0
// Every call of SPEC §3.2, relative to /api/v1, with `{param}` path parameters and no query. The Agent-local calls
// keep their `/agent/...` prefix (served by the Agent on 127.0.0.1, app token). ../openapi.yaml has the same set.
import type { Scope } from "./schemas";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type Endpoint = {
  method: Method;
  path: string;
  /** The scope the device token needs; "none" for calls that need no scope (pairing code, health, Agent token). */
  scope: Scope | "none";
  /** Response body: a model name, `Page(X)` for a list, `stream` for SSE/WebSocket/streamed bodies, `bytes`, or
   *  `json` when SPEC §4 has no model for it yet. */
  response: string;
  /** A POST that creates something: carries Idempotency-Key. */
  creates?: boolean;
};

const e = (method: Method, path: string, scope: Scope | "none", response: string, creates = false): Endpoint =>
  creates ? { method, path, scope, response, creates } : { method, path, scope, response };

export const endpoints: Endpoint[] = [
  // Identity and devices
  e("POST", "/devices/pair", "none", "PairResponse", true),
  e("GET", "/me", "status", "User"),
  e("GET", "/devices", "status", "Page(Device)"),
  e("PATCH", "/devices/{id}", "admin", "Device"),
  e("DELETE", "/devices/{id}", "admin", "Device"),
  e("POST", "/pairing-codes", "admin", "json", true),
  e("GET", "/users", "admin", "Page(User)"),
  e("POST", "/users", "admin", "User", true),
  e("PATCH", "/users/{id}", "admin", "User"),
  e("GET", "/health", "none", "Health"),
  e("GET", "/admin/services", "admin", "json"),
  // Devices, figures, roots
  e("GET", "/nodes", "status", "Page(Device)"),
  e("GET", "/nodes/{id}", "status", "Device"),
  e("GET", "/nodes/{id}/reports", "status", "Page(DeviceReport)"),
  e("GET", "/nodes/{id}/roots", "status", "Page(AuthorizedRoot)"),
  e("PUT", "/nodes/{id}/roots", "status", "Page(AuthorizedRoot)"),
  e("GET", "/nodes/{id}/fs/list", "files:read", "Page(Item)"),
  e("GET", "/nodes/{id}/fs/file", "files:read", "bytes"),
  e("GET", "/agent-link", "none", "stream"),
  // Events
  e("GET", "/events", "none", "stream"),
  // Files
  e("GET", "/files", "files:read", "Page(Item)"),
  e("GET", "/files/by-path", "files:read", "Item"),
  e("GET", "/files/{id}", "files:read", "bytes"),
  e("GET", "/files/{id}/meta", "files:read", "Item"),
  e("GET", "/files/{id}/thumb", "files:read", "bytes"),
  e("POST", "/files", "files:write", "Item", true),
  e("PUT", "/files/{id}", "files:write", "Item"),
  e("POST", "/files/{id}/move", "files:write", "Item"),
  e("POST", "/files/{id}/copy", "files:write", "Item", true),
  e("DELETE", "/files/{id}", "files:write", "TrashEntry"),
  e("GET", "/trash", "files:write", "Page(TrashEntry)"),
  e("POST", "/trash/{id}/restore", "files:write", "Item"),
  e("DELETE", "/trash/{id}", "files:write", "json"),
  e("GET", "/files/{id}/versions", "files:write", "Page(ItemVersion)"),
  e("POST", "/files/{id}/versions/{v}/restore", "files:write", "Item"),
  e("POST", "/files/{id}/export", "files:read", "json", true),
  e("GET", "/quota", "files:read", "json"),
  e("POST", "/uploads", "files:write", "Upload", true),
  e("PUT", "/uploads/{id}/parts/{n}", "files:write", "Upload"),
  e("POST", "/uploads/{id}/complete", "files:write", "Item"),
  // Clips
  e("GET", "/pins", "clips", "Page(PinnedClip)"),
  e("POST", "/pins", "clips", "PinnedClip", true),
  e("DELETE", "/pins/{id}", "clips", "json"),
  e("GET", "/pins/{id}/blob", "clips", "bytes"),
  e("GET", "/nodes/{id}/clips", "clips", "Page(Clip)"),
  e("POST", "/nodes/{id}/clips/{clipId}/pull", "clips", "Clip"),
  e("POST", "/pins/text", "clips", "PinnedClip", true),
  // Sessions
  e("GET", "/sessions", "sessions", "Page(SessionRecord)"),
  e("GET", "/sessions/{id}", "sessions", "SessionRecord"),
  e("POST", "/sessions", "sessions", "SessionRecord", true),
  e("PUT", "/sessions/{id}", "sessions", "SessionRecord"),
  e("DELETE", "/sessions/{id}", "sessions", "json"),
  e("POST", "/sessions/{id}/items", "sessions", "SessionRecord", true),
  e("POST", "/sessions/{id}/notes", "sessions", "SessionRecord", true),
  e("POST", "/sessions/{id}/messages", "sessions", "SessionRecord", true),
  // AI
  e("POST", "/ai/run", "ai", "stream"),
  e("GET", "/ai/config", "ai", "AiServiceConfig"),
  e("PUT", "/ai/config", "ai", "AiServiceConfig"),
  e("POST", "/ai/config/test", "ai", "json"),
  e("GET", "/ai/actions", "ai", "json"),
  // Voice (VOICE.md)
  e("GET", "/speech/status", "voice", "json"),
  e("POST", "/transcribe", "voice", "json", true),
  e("GET", "/jobs/{id}", "voice", "TranscribeJob"),
  e("POST", "/voice/sessions", "voice", "VoiceSessionCreated", true),
  e("POST", "/voice/sessions/{id}/answer", "voice", "VoiceSession"),
  e("POST", "/voice/sessions/{id}/mode", "voice", "VoiceSession"),
  e("POST", "/voice/sessions/{id}/end", "voice", "VoiceSession"),
  e("GET", "/voice/sessions/{id}", "voice", "VoiceSession"),
  // Schedules (Burst)
  e("GET", "/run-agents", "schedules", "json"),
  e("GET", "/schedules", "schedules", "json"),
  e("GET", "/schedules/{id}", "schedules", "json"),
  e("GET", "/occurrences", "schedules", "json"),
  e("GET", "/runs", "schedules", "json"),
  e("GET", "/runs/{id}", "schedules", "json"),
  e("GET", "/runs/{id}/log", "schedules", "bytes"),
  e("POST", "/run-events", "schedules", "json", true),
  e("GET", "/conflicts", "schedules", "json"),
  // Remote and ports
  e("POST", "/remote/sessions", "remote", "RemoteSession", true),
  e("GET", "/remote/sessions", "remote", "Page(RemoteSession)"),
  e("POST", "/remote/sessions/{id}/mode", "remote", "RemoteSession"),
  e("DELETE", "/remote/sessions/{id}", "remote", "RemoteSession"),
  e("GET", "/remote/sessions/{id}/ws", "remote", "stream"),
  e("GET", "/ports", "ports", "Page(Port)"),
  e("POST", "/ports", "ports", "Port", true),
  e("PATCH", "/ports/{id}", "ports", "Port"),
  e("DELETE", "/ports/{id}", "ports", "json"),
  e("POST", "/ports/{id}/open", "ports", "json"),
  // Agent-local (app token)
  e("POST", "/agent/apps/register", "none", "json"),
  e("GET", "/agent/status", "none", "json"),
  e("GET", "/agent/clips", "none", "Page(Clip)"),
  e("GET", "/agent/clips/{id}", "none", "Clip"),
  e("GET", "/agent/clips/{id}/blob", "none", "bytes"),
  e("DELETE", "/agent/clips/{id}", "none", "json"),
  e("DELETE", "/agent/clips", "none", "json"),
  e("GET", "/agent/events", "none", "stream"),
  e("GET", "/agent/local/roots", "none", "Page(AuthorizedRoot)"),
  e("GET", "/agent/local/list", "none", "Page(Item)"),
  e("GET", "/agent/local/file", "none", "bytes"),
  e("POST", "/agent/local/write", "none", "json"),
  e("POST", "/agent/local/rename", "none", "json"),
  e("POST", "/agent/local/trash", "none", "json"),
  e("POST", "/agent/jolt/pick", "none", "json"),
  e("POST", "/agent/jolt/save", "none", "Item"),
  e("POST", "/agent/jolt/put", "none", "Item"),
  e("GET", "/agent/jolt/list", "none", "Page(Item)"),
  e("POST", "/agent/jolt/open", "none", "json"),
  e("POST", "/agent/jolt/reveal", "none", "json"),
  e("POST", "/agent/jolt/resolve-conflict", "none", "Item"),
  e("POST", "/agent/apps/open", "none", "json"),
  e("GET", "/agent/settings/filter", "none", "json"),
  e("PUT", "/agent/settings/filter", "none", "json"),
];
