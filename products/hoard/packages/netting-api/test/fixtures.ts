// Invented fixtures (no real hosts, devices or keys). Shared by the netting-api and netting-client tests.
export const ISO = "2026-12-14T10:00:00.000Z";

export const device = {
  id: "dev-1",
  name: "[phone-1]",
  scopes: ["status", "jolt:read", "jolt:write", "frag", "ports"],
  pairedAt: ISO,
  serverUrl: "https://[netting-host]",
};

export const nodeStatus = {
  id: "pc-1",
  name: "[pc-1]",
  os: "windows",
  online: true,
  lastSeen: ISO,
  path: "direct",
  apps: [{ app: "shatter", running: true, version: "0.1.0" }],
};

export const fileEntry = {
  id: "file-1",
  path: "/Shared/notes/readme.md",
  name: "readme.md",
  kind: "file",
  mime: "text/markdown",
  size: 120,
  modifiedAt: ISO,
  modifiedBy: "[pc-1]",
  etag: "etag-1",
};

export const clip = {
  id: "clip-1",
  type: "text",
  origin: "[pc-1]",
  sourcePC: "[pc-1]",
  createdAt: ISO,
  pinned: false,
  masked: false,
  preview: "hello",
};

export const fragSession = { id: "sess-1", title: "Checkout flow", updatedAt: ISO, summary: "Testing checkout." };

export const fragItem = {
  id: "item-1",
  sessionId: "sess-1",
  kind: "note",
  body: "A note",
  attachments: [{ id: "up-1", name: "photo.jpg", mime: "image/jpeg", size: 1000 }],
  fromDevice: "[phone-1]",
  createdAt: ISO,
};

export const mobilePort = {
  id: "port-1",
  label: "Dev server",
  project: "[project-1]",
  nodeId: "pc-1",
  port: 5173,
  scheme: "http",
  path: "/",
  showOnPhones: true,
  createdBy: "shatter",
  status: "up",
  lastChecked: ISO,
  proxyUrl: "https://port-1.ports.[netting-host]/",
};

export const health = {
  ok: true,
  version: "0.0.0-fake",
  uptimeS: 12,
  diskFreeBytes: 1000,
  relay: { enabled: true, region: "[relay-1]" },
  path: "direct",
};

/** One valid `data` payload per SSE event type (SpecTest: see TEST-CONTRACT "SseEvent"). */
export const sseData: Record<string, unknown> = {
  "node.status": nodeStatus,
  "clip.added": clip,
  "clip.pinned": { ...clip, pinned: true },
  "file.changed": { id: "file-1", path: "/Shared/notes/readme.md", etag: "etag-2" },
  "frag.note.added": fragItem,
  "frag.delta": { sessionId: "sess-1", itemId: "item-2", delta: "Hel" },
  "frag.done": { ...fragItem, id: "item-2", kind: "answer", body: "Hello" },
  "frag.session.updated": fragSession,
  "port.added": mobilePort,
  "port.status": { id: "port-1", status: "down", lastChecked: ISO },
  "port.removed": { id: "port-1" },
  "transcript.done": { path: "/Frag/uploads/up-1/note.webm", transcriptPath: "/Shared/Hoard/Transcripts/note.webm.txt" }, // Planner, ISSUES 46
};
