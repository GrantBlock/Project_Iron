// SPDX-License-Identifier: Apache-2.0
// Invented fixtures (no real hosts, names, tokens or keys). One valid value per SPEC §4 model used in Run 1a.
export const ISO = "2026-12-14T10:00:00.000Z";
export const SHA = "a".repeat(64);

export const aiServiceConfig = { kind: "claude", model: "[model-1]", credentialRef: "[credential-ref-1]" };

export const user = { id: "usr-1", name: "[user-1]", role: "member", quotaBytes: 10_737_418_240, aiService: aiServiceConfig, createdAt: ISO };

export const device = {
  id: "dev-1", userId: "usr-1", name: "[pc-1]", kind: "pc", os: "windows", headscaleNodeId: "hs-1", tags: ["tag:pc"],
  online: true, lastSeen: ISO, path: "direct", agentVersion: "0.1.0", capabilities: ["vnc", "clip-capture"],
  scopes: ["status", "files:read", "clips"], pairedAt: ISO,
};

export const deviceReport = {
  deviceId: "dev-1", at: ISO, cpuPct: 12.5, ram: { used: 8_000_000_000, total: 32_000_000_000 },
  gpus: [{ name: "[gpu-1]", utilPct: 3, vramUsed: 1_000_000_000, vramTotal: 12_000_000_000 }],
  disks: [{ mount: "C:", used: 400_000_000_000, total: 1_000_000_000_000 }],
  appsRunning: [{ app: "shatter", version: "0.1.0", running: true }],
};

export const authorizedRoot = { deviceId: "dev-1", path: "C:/Work", access: "read-write", label: "[work-folder]" };

export const item = {
  id: "itm-1", userId: "usr-1", scope: "shared", name: "notes.md", kind: "file", mime: "text/markdown", size: 120, sha256: SHA,
  path: "/Shared/notes.md", sourceDevice: "dev-1", sourceApp: "distill", createdAt: ISO, modifiedAt: ISO, version: 3,
  format: "plain", trashed: false, tags: ["draft"],
};

export const itemVersion = { itemId: "itm-1", version: 2, sha256: SHA, size: 100, savedAt: ISO, savedBy: "dev-1", reason: "update" };

export const trashEntry = { id: "trs-1", itemId: "itm-1", path: "/Shared/old.md", trashedAt: ISO, trashedBy: "usr-1", reason: "delete", expiresAt: "2027-01-13T10:00:00.000Z" };

// (A) Upload.state: "open" | "complete" | "failed" (SPEC leaves the values open).
export const upload = { id: "upl-1", userId: "usr-1", targetPath: "/Shared/big.bin", size: 12_000_000, sha256: SHA, partSize: 5_242_880, partsDone: 1, state: "open" };

export const clip = {
  id: "clp-1", deviceId: "dev-1", sourceApp: "shatter", capturedAt: ISO, type: "text", content: "hello", preview: "hello", size: 5, sha256: SHA,
  filter: { status: "clean" },
};

export const pinnedClip = {
  id: "pin-1", clipId: "clp-1", userId: "usr-1", type: "text", content: "hello", sourceDevice: "dev-1", sourceApp: "shatter",
  capturedAt: ISO, pinnedBy: "usr-1", pinnedAt: ISO, label: "[label-1]",
};

export const sessionRecord = {
  id: "ses-1", kind: "frag", ownerApp: "frag", userId: "usr-1", scope: "shared", ownerDevice: "dev-1", version: 1, createdAt: ISO, modifiedAt: ISO,
  body: { title: "[thread-1]", items: [] },
};

// (A) AiRequest.status: "running" | "ok" | "error".
export const aiRequest = { id: "air-1", userId: "usr-1", deviceId: "dev-1", app: "frag", action: "summarize", service: "claude", startedAt: ISO, endedAt: ISO, tokensIn: 100, tokensOut: 50, status: "ok" };

export const remoteSession = {
  id: "rem-1", deviceId: "dev-1", requestedBy: "usr-1", protocol: "vnc", mode: "view-only", state: "live", ticketHash: "h".repeat(64),
  ticketExpiresAt: ISO, startedAt: ISO, lastActivityAt: ISO,
};

export const port = {
  id: "prt-1", userId: "usr-1", label: "[dev-server]", project: "[project-1]", deviceId: "dev-1", port: 5173, scheme: "http", path: "/",
  protocol: "web", showOnPhones: true, createdBy: "shatter", status: "up", lastChecked: ISO,
};

export const feedEvent = { id: "17", topic: "files", type: "file.changed", at: ISO, userId: "usr-1", subject: { kind: "item", id: "itm-1" }, payload: { path: "/Shared/notes.md", version: 4 } };

export const apiError = { code: "not_found", message: "No such file." };

export const health = { ok: true, version: "0.1.0", uptimeS: 42, diskFreeBytes: 500_000_000_000 };

export const pairResponse = { deviceId: "dev-1", token: "tok-synthetic-0001", scopes: ["status", "files:read"] };
