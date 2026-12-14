// T5: clipboard capture, the local clip history, Pin and the peer responder (src/native/clipboard/*.test.ts).
export { POLL_MS, createClipboardCapture, clipName, baseName, type CaptureDeps, type ClipboardCapture } from "./capture";
export { CLIP_COUNT, STORAGE_LIMIT_DEFAULT, createClipHistory, normalizeLimits, type ClipHistory, type ClipLimits } from "./history";
export { htmlToMarkdown, originFor, type CaptureOrigin, type ForegroundApp } from "./markdown";
export { PIN_LIMIT, ClipRefusedError, canPin, pinClip, type RefusedReason } from "./pin";
export { createPeerResponder, peerAnswerer, previewOf } from "./peer";
export { toBase64, type ClipboardSnapshot, type HistoryEntry, type LocalClip, type LocalClipType } from "./types";
