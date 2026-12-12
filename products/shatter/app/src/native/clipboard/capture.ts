// T5: automatic clipboard capture on this PC (D6, D7, D29, improvement 9). Every Windows- or Electron-specific piece
// is an adapter passed in (TESTER-NOTES lists the Windows checks):
//   clipboard: Electron's clipboard + a copied-file list; foreground: the foreground window's process and title;
//   privacy: Windows' ExcludeClipboardContentFromMonitorProcessing flag on the current content.
// The clipboard is polled every 500 ms (A); content already there at start is not captured (A); Shatter's own copies
// are not captured (A); the richest format is kept: files > HTML (as Markdown) > text > image (A: an image with text
// keeps the text).
import { classify } from "../safety";
import type { ClipHistory } from "./history";
import { htmlToMarkdown, originFor, type CaptureOrigin, type ForegroundApp } from "./markdown";
import type { ClipboardSnapshot, HistoryEntry, LocalClip } from "./types";

export const POLL_MS = 500;
const NAME_MAX = 80;
const PREVIEW_MAX = 200;
/** Apps whose copy buttons put Markdown source in plain text (A, success criterion 2). */
const MARKDOWN_ORIGINS: readonly CaptureOrigin[] = ["claude-app", "chatgpt-app", "claude-code"];

export interface CaptureDeps {
  clipboard: { read(): ClipboardSnapshot };
  foreground: { current(): ForegroundApp | null };
  privacy: { isPrivate(): boolean };
  timers: { setInterval(fn: () => void, ms: number): unknown; clearInterval(handle: unknown): void };
  now: () => number;
  /** The session tab in front; null: the copy is not kept (A). */
  sessionId: () => string | null;
  sourcePC: string | (() => string);
  history: ClipHistory;
  onClip?: (clip: LocalClip) => void;
}

export interface ClipboardCapture {
  start(): void;
  stop(): void;
  poll(): void;
}

/** A cheap fingerprint of bytes (FNV-1a), so a large image is not kept twice to compare. */
function fingerprint(b: Uint8Array | null): string {
  if (!b) return "";
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193) >>> 0;
  return `${b.length}:${h.toString(16)}`;
}
/** What a poll compares: the snapshot's own strings and arrays (no copy), the image fingerprinted once per buffer. */
interface Seen {
  text: string;
  html: string;
  image: Uint8Array | null;
  imageKey: string;
  files: string;
}
const prints = new WeakMap<Uint8Array, string>();
function imageKey(b: Uint8Array | null): string {
  if (!b) return "";
  let k = prints.get(b);
  if (k === undefined) {
    k = fingerprint(b);
    prints.set(b, k);
  }
  return k;
}
const seenOf = (s: ClipboardSnapshot): Seen => ({ text: s.text ?? "", html: s.html ?? "", image: s.image, imageKey: "", files: (s.files ?? []).map((f) => f.path).join("\n") });
/** Equal snapshots: cheap fields first; the image is fingerprinted only when the buffer changed and the rest is equal. */
function same(a: Seen | null, b: Seen): boolean {
  if (!a) return false;
  if (a.text.length !== b.text.length || a.html.length !== b.html.length || a.files !== b.files || (a.image?.length ?? -1) !== (b.image?.length ?? -1)) return false;
  if (a.text !== b.text || a.html !== b.html) return false;
  if (a.image === b.image) return true;
  a.imageKey ||= imageKey(a.image);
  b.imageKey ||= imageKey(b.image);
  return a.imageKey === b.imageKey;
}

const isShatter = (app: ForegroundApp | null) => !!app && /^shatter(\.exe)?$/i.test(String(app.name ?? "").trim());

/** The first non-empty line without leading Markdown markers, at most 80 characters. */
export function clipName(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+\.)\s*)*/, "").trim())
    .find(Boolean);
  if (!line) return "clip";
  return line.length > NAME_MAX ? `${line.slice(0, NAME_MAX - 1).trimEnd()}…` : line;
}

/** A path's last part; "." and ".." (and an empty path) are never a name (review round 1). */
export function baseName(p: string): string {
  const b = String(p ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";
  return b && b !== "." && b !== ".." ? b : "file";
}

export function createClipboardCapture(deps: CaptureDeps): ClipboardCapture {
  let last: Seen | null = null;
  let handle: unknown = null;
  let seq = 0;
  const encoder = new TextEncoder();
  const pc = () => (typeof deps.sourcePC === "function" ? deps.sourcePC() : deps.sourcePC);
  const newId = () => `${deps.now().toString(36)}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const read = (): ClipboardSnapshot | null => {
    try {
      const s = deps.clipboard.read();
      return { text: s?.text ?? "", html: s?.html ?? "", image: s?.image ?? null, files: s?.files ?? [] };
    } catch {
      return null;
    }
  };

  const keep = (entry: HistoryEntry) => {
    deps.history.add(entry);
    if (deps.history.get(entry.clip.id)) deps.onClip?.(entry.clip);
  };

  const base = (sessionId: string, origin: CaptureOrigin) => ({ sessionId, origin, sourcePC: pc(), createdAt: new Date(deps.now()).toISOString(), scope: "local" as const });

  const poll = () => {
    const snap = read();
    if (!snap) return;
    const seen = seenOf(snap);
    if (same(last, seen)) return;
    last = seen;
    const hasText = snap.text.trim() !== "";
    const hasHtml = snap.html.trim() !== "";
    if (!hasText && !hasHtml && !snap.image?.length && !snap.files.length) return;
    let app: ForegroundApp | null;
    try {
      app = deps.foreground.current();
    } catch {
      app = null;
    }
    if (isShatter(app)) return;
    try {
      if (deps.privacy.isPrivate()) return;
    } catch {
      return; // unsure: treat as private
    }
    const sessionId = deps.sessionId();
    if (!sessionId) return;
    const origin = originFor(app);

    if (snap.files.length) {
      for (const f of snap.files) {
        const name = baseName(f.path);
        keep({
          clip: { id: newId(), ...base(sessionId, origin), type: "file", name, preview: "", text: null, files: [{ name, size: Math.max(0, Math.floor(f.size || 0)) }], size: 0, flagged: false, reasons: [] },
          data: null,
          path: f.path,
        });
      }
      return;
    }
    let content: string | null = null;
    let type: "text" | "markdown" = "text";
    if (hasHtml) {
      const md = htmlToMarkdown(snap.html);
      if (md.trim()) {
        content = md;
        type = "markdown";
      }
    }
    if (content === null && hasText) {
      content = snap.text;
      type = MARKDOWN_ORIGINS.includes(origin) ? "markdown" : "text";
    }
    if (content !== null) {
      const safety = classify(content);
      const text = safety.flagged ? safety.masked : content;
      const data = encoder.encode(text);
      keep({
        clip: {
          id: newId(),
          ...base(sessionId, origin),
          type,
          name: clipName(text),
          preview: text.slice(0, PREVIEW_MAX),
          text,
          files: [{ name: type === "markdown" ? "clip.md" : "clip.txt", size: data.length }],
          size: data.length,
          flagged: safety.flagged,
          reasons: [...safety.reasons],
        },
        data,
        path: null,
      });
      return;
    }
    if (snap.image?.length) {
      const data = new Uint8Array(snap.image);
      keep({
        clip: { id: newId(), ...base(sessionId, origin), type: "image", name: "image.png", preview: "", text: null, files: [{ name: "image.png", size: data.length }], size: data.length, flagged: false, reasons: [] },
        data,
        path: null,
      });
    }
  };

  return {
    start() {
      if (handle !== null) return;
      const s = read();
      last = s ? seenOf(s) : null;
      handle = deps.timers.setInterval(poll, POLL_MS);
    },
    stop() {
      if (handle === null) return;
      deps.timers.clearInterval(handle);
      handle = null;
    },
    poll,
  };
}
