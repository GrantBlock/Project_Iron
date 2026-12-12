// T5: the types of this PC's clipboard capture and local clip history (capture.test.ts header). No Node imports.
import type { SafetyReason } from "../safety";
import type { CaptureOrigin } from "./markdown";

/** What the clipboard holds right now. */
export interface ClipboardSnapshot {
  text: string;
  html: string;
  /** PNG bytes. */
  image: Uint8Array | null;
  /** Copied files (Explorer). */
  files: { path: string; size: number }[];
}

export type LocalClipType = "text" | "markdown" | "image" | "file";

/** One entry of this PC's local clip history (Copies). */
export interface LocalClip {
  id: string;
  sessionId: string;
  type: LocalClipType;
  origin: CaptureOrigin;
  name: string;
  preview: string;
  text: string | null;
  files: { name: string; size: number }[];
  /** Bytes counted toward the storage limit (0 for a file: kept by reference, A). */
  size: number;
  sourcePC: string;
  createdAt: string;
  scope: "local";
  flagged: boolean;
  reasons: SafetyReason[] | string[];
}

export interface HistoryEntry {
  clip: LocalClip;
  /** The UTF-8 bytes of `text` (masked when flagged) or the PNG; null for a file. */
  data: Uint8Array | null;
  /** A file clip's path. */
  path: string | null;
}

/** base64 of bytes (Node's Buffer in main; btoa elsewhere). */
export function toBase64(b: Uint8Array): string {
  const B = (globalThis as { Buffer?: { from(b: Uint8Array): { toString(e: string): string } } }).Buffer;
  if (B) return B.from(b).toString("base64");
  let bin = "";
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return btoa(bin);
}
