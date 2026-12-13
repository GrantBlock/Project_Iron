// SPDX-License-Identifier: AGPL-3.0-only
// T2: the fakes' synthetic seed data. The repository is public: device names are pc-<n> only, no addresses but
// 127.0.0.1, no key shapes, no real names (test/contract/seed-data.test.ts). The Shared tree follows the prototype's sample
// folders (Projects, Snips, Screenshots, Photos) with made-up file names and contents.
import type { Clip, Device } from "../../src/contract";

/** The seed's clock: every seeded date. */
export const SEED_TIME = "2026-12-12T09:00:00.000Z";

/** The Agent's own device is dev-1 (pc-1). */
export const THIS_DEVICE_ID = "dev-1";

export const SEED_DEVICES: readonly Device[] = [
  { id: "dev-1", name: "pc-1", os: "windows", agentVersion: "0.1.0", lastSeen: SEED_TIME, online: true },
  { id: "dev-2", name: "pc-2", os: "windows", agentVersion: "0.1.0", lastSeen: SEED_TIME, online: true },
  { id: "dev-3", name: "pc-3", os: "windows", agentVersion: "0.1.0", lastSeen: SEED_TIME, online: true },
];

/** Shared files: path, text content (synthetic), device id, source app. Folders come from the paths. */
export const SEED_FILES: readonly { path: string; text: string; device: string; app: Clip["sourceApp"] }[] = [
  { path: "/Projects/Jolt/jolt-plan.md", text: "# Jolt plan\n- Local: files on this PC only\n- Shared: stored on Netting\n", device: "dev-1", app: "claude-code" },
  { path: "/Projects/Shatter/clipboard-spec.md", text: "# Clipboard spec\n- Shows the last clips\n", device: "dev-2", app: "claude-code" },
  { path: "/Projects/Netting/setup-notes.md", text: "# Setup notes\n- Placeholder host [netting-host]\n", device: "dev-1", app: "claude-code" },
  { path: "/Projects/Frag/shot-rules.md", text: "# Shot rules\n- Take shot: no delay\n", device: "dev-2", app: "claude-code" },
  { path: "/Snips/Line 3/snip-line3-hmi.png", text: "synthetic png bytes", device: "dev-3", app: "jolt" },
  { path: "/Snips/Shatter/snip-sidebar.png", text: "synthetic png bytes", device: "dev-1", app: "jolt" },
  { path: "/Screenshots/pc-2/Screenshot 2026-12-11 193204.png", text: "synthetic png bytes", device: "dev-2", app: "frag" },
  { path: "/Screenshots/pc-1/Screenshot 2026-12-10 150917.png", text: "synthetic png bytes", device: "dev-1", app: "other-app" },
  { path: "/Photos/conveyor-guard-photo.jpg", text: "synthetic jpg bytes", device: "dev-2", app: "frag" },
];

const HASH = "0".repeat(64);

/** A clean text clip on pc-2 that peer/pull returns. */
export const PEER_CLIP: Clip = {
  id: "peer-clip-1",
  deviceId: "dev-2",
  sourceApp: "shatter",
  capturedAt: SEED_TIME,
  type: "text",
  content: "Frag Add photo opens Jolt filtered to images",
  preview: "Frag Add photo opens Jolt filtered to images",
  size: 44,
  sha256: HASH,
  filter: { status: "clean" },
};

/** A masked stub on pc-3: peer/pull refuses it. */
export const MASKED_PEER_CLIP: Clip = {
  id: "peer-clip-masked",
  deviceId: "dev-3",
  sourceApp: "other-app",
  capturedAt: SEED_TIME,
  type: "text",
  preview: "[masked]",
  size: 40,
  sha256: HASH,
  filter: { status: "masked", reason: "secret-pattern", rule: "token-shape" },
};

/** Local files the fake Agent writes into a fresh temp root (only when no root is given). */
export const SEED_LOCAL_FILES: readonly { path: string[]; text: string }[] = [
  { path: ["Documents", "scratch-notes.md"], text: "# Session notes (local)\n- Try the picker as a window\n" },
  { path: ["Pictures", "Screenshots", "Screenshot 2026-12-11 210112.png"], text: "synthetic png bytes" },
  { path: ["Desktop", "cell-layout.png"], text: "synthetic png bytes" },
];

/** T4: the folders of the other PCs that core serves through `GET /v1/peer/list` / `peer/file` (test/T4-CONTRACT.md section 3).
 * Virtual absolute paths of each device; folders come from the paths. Texts are synthetic. */
export const SEED_PEER_FILES: readonly { device: string; path: string; text: string }[] = [
  { device: "dev-2", path: "/Documents/pc2-notes.md", text: "# pc-2 notes\n- Synthetic notes on another PC\n" },
  { device: "dev-2", path: "/Documents/Reports/weekly.txt", text: "Weekly report (synthetic)\n" },
  { device: "dev-2", path: "/Pictures/Screenshots/pc2-shot.png", text: "synthetic png bytes" },
  { device: "dev-3", path: "/Desktop/line3-layout.png", text: "synthetic png bytes" },
  { device: "dev-3", path: "/Documents/shop-log.txt", text: "Shop log (synthetic)\n" },
];

/** The default app denylist of the clip filter (SPEC "Security": password managers, the credential UI, admin UIs). */
export const DEFAULT_DENYLIST: readonly string[] = ["CredentialUIBroker.exe", "KeePassXC.exe", "Bitwarden.exe", "password-manager.exe"];

/** A MIME type from a file name (enough for the seed and the tests). */
export function mimeOf(name: string): string {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const m: Record<string, string> = {
    md: "text/markdown",
    txt: "text/plain",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    json: "application/json",
    jolt: "application/vnd.netting.jolt+zip",
  };
  return m[ext] ?? "application/octet-stream";
}
