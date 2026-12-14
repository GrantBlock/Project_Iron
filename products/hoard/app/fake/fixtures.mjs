// Seed data of the fake Netting server. Invented only: placeholders [netting-host], [pc-1], [phone-1] (ISSUES 3),
// no real hosts, devices, addresses or keys. Every record parses with the @hoard/netting-api schemas.

/** The one device token the fake accepts (invented). Tests send it as `Authorization: Bearer <FAKE_TOKEN>`. */
export const FAKE_TOKEN = "hoard-fake-token-0001";
/** The pairing code the fake accepts once (invented; H3 shows it from the dashboard's "Add phone"). */
export const FAKE_PAIRING_CODE = "PAIR-0001";
export const SERVER_URL = "https://[netting-host]";
export const PHONE = "[phone-1]";
export const PART_SIZE = 5 * 1024 * 1024;

const T0 = "2026-12-14T09:00:00.000Z";
const T1 = "2026-12-14T09:30:00.000Z";
const T2 = "2026-12-13T18:05:00.000Z";
const ALL_SCOPES = ["status", "jolt:read", "jolt:write", "frag", "ports"];

export const seedDevices = () => [
  { id: "dev-phone-1", name: PHONE, scopes: [...ALL_SCOPES], pairedAt: T0, serverUrl: SERVER_URL },
  { id: "dev-phone-2", name: "[phone-2]", scopes: ["status", "jolt:read"], pairedAt: T2, serverUrl: SERVER_URL },
];

export const seedNodes = () => [
  {
    id: "pc-1", name: "[pc-1]", os: "windows", online: true, lastSeen: T1, path: "direct",
    apps: [
      { app: "shatter", running: true, version: "0.1.0" },
      { app: "jolt", running: true, version: "0.1.0" },
      { app: "frag", running: false, version: "0.1.0" },
    ],
  },
  { id: "pc-2", name: "[pc-2]", os: "macos", online: false, lastSeen: T2, path: "relayed", apps: [{ app: "jolt", running: false, version: "0.1.0" }] },
];

export const seedClips = () => [
  { id: "clip-1", type: "text", origin: "[pc-1]", sourcePC: "[pc-1]", createdAt: T1, pinned: true, masked: false, preview: "npm run dev -- --host" },
  { id: "clip-2", type: "text", origin: "[pc-1]", sourcePC: "[pc-1]", createdAt: T0, pinned: false, masked: true, preview: "••••••••" },
  { id: "clip-3", type: "markdown", origin: "[pc-2]", sourcePC: "[pc-2]", createdAt: T2, pinned: false, masked: false, preview: "## Checkout notes" },
];

export const seedSessions = () => [
  { id: "sess-1", title: "Checkout flow", updatedAt: T1, summary: "Testing the checkout on the phone." },
  { id: "sess-2", title: "Login screen", updatedAt: T2 },
];

export const seedItems = () => [
  { id: "item-1", sessionId: "sess-1", kind: "message", body: "Does the pay button stay visible?", attachments: [], fromDevice: PHONE, createdAt: T0 },
  { id: "item-2", sessionId: "sess-1", kind: "answer", body: "Yes, it is sticky at the bottom.", attachments: [], fromDevice: "[pc-1]", createdAt: T1 },
];

/** Jolt Shared: folders and files. `content` is the fake's own (not part of FileEntry). */
export const seedFiles = () => [
  { id: "folder-shared", path: "/Shared", name: "Shared", kind: "folder", mime: "inode/directory", size: 0, modifiedAt: T0, modifiedBy: "[pc-1]", etag: "etag-folder-shared" },
  { id: "folder-notes", path: "/Shared/notes", name: "notes", kind: "folder", mime: "inode/directory", size: 0, modifiedAt: T0, modifiedBy: "[pc-1]", etag: "etag-folder-notes" },
  { id: "folder-photos", path: "/Shared/Photos", name: "Photos", kind: "folder", mime: "inode/directory", size: 0, modifiedAt: T0, modifiedBy: "[pc-1]", etag: "etag-folder-photos" },
  { id: "file-1", path: "/Shared/notes/readme.md", name: "readme.md", kind: "file", mime: "text/markdown", size: 0, modifiedAt: T1, modifiedBy: "[pc-1]", etag: "etag-1", content: "# Readme\n\nShared notes for testing.\n" },
  { id: "file-2", path: "/Shared/notes/todo.txt", name: "todo.txt", kind: "file", mime: "text/plain", size: 0, modifiedAt: T0, modifiedBy: "[pc-2]", etag: "etag-file-2", content: "- check the login screen\n" },
];

/** The port the fake listens on: HOARD_FAKE_PORT (default 4318) */
export const fakePort = () => Number(process.env.HOARD_FAKE_PORT ?? 4318);
/** H7: a port's proxy URL on the fake, `http://<id>.ports.localhost:<port>/` (stands in for `https://<id>.ports.[netting-host]/`). */
export const portProxyUrl = (id, port = fakePort()) => `http://${id}.ports.localhost:${port}/`;

export const seedPorts = () => [
  {
    id: "port-1", label: "Dev server", project: "[project-1]", nodeId: "pc-1", port: 5173, scheme: "http", path: "/",
    showOnPhones: true, createdBy: "shatter", status: "up", lastChecked: T1, proxyUrl: portProxyUrl("port-1"),
  },
  {
    id: "port-2", label: "Storybook", project: "[project-1]", nodeId: "pc-1", port: 6006, scheme: "http", path: "/",
    showOnPhones: true, createdBy: "shatter", status: "down", lastChecked: T1, proxyUrl: portProxyUrl("port-2"),
  },
  {
    id: "port-3", label: "API (desktop only)", project: "[project-2]", nodeId: "pc-2", port: 8080, scheme: "http", path: "/",
    showOnPhones: false, createdBy: "cli", status: "unknown", lastChecked: T0, proxyUrl: portProxyUrl("port-3"),
  },
];
