// SPDX-License-Identifier: Apache-2.0
// Every SPEC §3.2 call as "METHOD /path" (relative to /api/v1; `{id}` etc. are path parameters; query strings left out).
// The Agent-local calls keep their `/agent/...` prefix. Shared by openapi.test.ts and the contract suites.
export const REQUIRED_ENDPOINTS: string[] = [
  // Identity and devices
  "POST /devices/pair", "GET /me", "GET /devices", "PATCH /devices/{id}", "DELETE /devices/{id}",
  "POST /pairing-codes", "GET /users", "POST /users", "PATCH /users/{id}", "GET /health", "GET /admin/services",
  // Devices, figures, roots
  "GET /nodes", "GET /nodes/{id}", "GET /nodes/{id}/reports", "GET /nodes/{id}/roots", "PUT /nodes/{id}/roots",
  "GET /nodes/{id}/fs/list", "GET /nodes/{id}/fs/file", "GET /agent-link",
  // Events
  "GET /events",
  // Files
  "GET /files", "GET /files/by-path", "GET /files/{id}", "GET /files/{id}/meta", "GET /files/{id}/thumb", "POST /files",
  "PUT /files/{id}", "POST /files/{id}/move", "POST /files/{id}/copy", "DELETE /files/{id}",
  "GET /trash", "POST /trash/{id}/restore", "DELETE /trash/{id}",
  "GET /files/{id}/versions", "POST /files/{id}/versions/{v}/restore", "POST /files/{id}/export", "GET /quota",
  "POST /uploads", "PUT /uploads/{id}/parts/{n}", "POST /uploads/{id}/complete",
  // Clips
  "GET /pins", "POST /pins", "DELETE /pins/{id}", "GET /pins/{id}/blob", "GET /nodes/{id}/clips",
  "POST /nodes/{id}/clips/{clipId}/pull", "POST /pins/text",
  // Sessions
  "GET /sessions", "GET /sessions/{id}", "POST /sessions", "PUT /sessions/{id}", "DELETE /sessions/{id}",
  "POST /sessions/{id}/items", "POST /sessions/{id}/notes", "POST /sessions/{id}/messages",
  // AI
  "POST /ai/run", "GET /ai/config", "PUT /ai/config", "POST /ai/config/test", "GET /ai/actions",
  // Voice
  "GET /speech/status", "POST /transcribe", "GET /jobs/{id}", "POST /voice/sessions", "POST /voice/sessions/{id}/answer",
  "POST /voice/sessions/{id}/mode", "POST /voice/sessions/{id}/end", "GET /voice/sessions/{id}",
  // Schedules (Burst)
  "GET /run-agents", "GET /schedules", "GET /schedules/{id}", "GET /occurrences", "GET /runs", "GET /runs/{id}",
  "GET /runs/{id}/log", "POST /run-events", "GET /conflicts",
  // Remote and ports
  "POST /remote/sessions", "GET /remote/sessions", "POST /remote/sessions/{id}/mode", "DELETE /remote/sessions/{id}",
  "GET /remote/sessions/{id}/ws", "GET /ports", "POST /ports", "PATCH /ports/{id}", "DELETE /ports/{id}", "POST /ports/{id}/open",
  // Agent-local
  "POST /agent/apps/register", "GET /agent/status",
  "GET /agent/clips", "GET /agent/clips/{id}", "GET /agent/clips/{id}/blob", "DELETE /agent/clips/{id}", "DELETE /agent/clips", "GET /agent/events",
  "GET /agent/local/roots", "GET /agent/local/list", "GET /agent/local/file", "POST /agent/local/write", "POST /agent/local/rename", "POST /agent/local/trash",
  "POST /agent/jolt/pick", "POST /agent/jolt/save", "POST /agent/jolt/put", "GET /agent/jolt/list", "POST /agent/jolt/open", "POST /agent/jolt/reveal", "POST /agent/jolt/resolve-conflict",
  "POST /agent/apps/open", "GET /agent/settings/filter", "PUT /agent/settings/filter",
];
