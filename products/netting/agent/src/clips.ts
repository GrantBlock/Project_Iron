// SPDX-License-Identifier: Apache-2.0
// Clip capture store. Content lives in memory only (never in dataDir, never in logs); stubs (blocked or masked) keep
// metadata and the filter result but no content, no preview text and no hash of the content (A).
import { createHash, randomUUID } from "node:crypto";
import { filterClip, type FilterResult, type FilterSettings } from "./clipFilter";

export interface ClipEvent {
  type: "text" | "markdown" | "image" | "file" | "snip";
  text?: string;
  size?: number;
  sourceApp: string;
  processName?: string;
  windowsFormats?: { ExcludeClipboardContentFromMonitorProcessing?: boolean; CanIncludeInClipboardHistory?: 0 | 1 };
  source?: "windows" | "x11" | "wayland";
}

export interface Clip {
  id: string; deviceId: string; sourceApp: string; capturedAt: string; type: ClipEvent["type"];
  content?: string; preview: string; size: number; sha256?: string; filter: FilterResult;
}

const PREVIEW_CHARS = 80;

/**
 * Linux (X11/Wayland) process names of the same password managers the clip-filter denylist names as Windows `.exe`s
 * (A). Passed as extra denylist entries so `filterClip` itself stays identical to the Jolt package.
 */
export const LINUX_DENYLIST: ReadonlyArray<string> = Object.freeze([
  "keepassxc", "keepass2", "keepass", "1password", "bitwarden", "enpass", "nordpass", "keeper",
]);

/** Windows clipboard format markers -> clip-filter osFlags. X11 and Wayland carry no private flag (N18). */
export function osFlagsOf(e: ClipEvent): { excludeFromMonitor?: boolean; canIncludeInHistory?: boolean } | undefined {
  const w = e.windowsFormats;
  if (!w || typeof w !== "object") return undefined;
  const flags: { excludeFromMonitor?: boolean; canIncludeInHistory?: boolean } = {};
  if (w.ExcludeClipboardContentFromMonitorProcessing !== undefined) flags.excludeFromMonitor = Boolean(w.ExcludeClipboardContentFromMonitorProcessing);
  if (w.CanIncludeInClipboardHistory !== undefined) flags.canIncludeInHistory = w.CanIncludeInClipboardHistory !== 0;
  return flags;
}

export class ClipStore {
  private clips: Clip[] = []; // oldest first
  constructor(private limits: { maxUnpinned: number; maxBytes: number }, private now: () => Date = () => new Date()) {}

  capture(e: ClipEvent, deviceId: string, settings: FilterSettings): Clip {
    const text = typeof e.text === "string" ? e.text : undefined;
    const size = typeof e.size === "number" && Number.isFinite(e.size) ? e.size : text === undefined ? 0 : Buffer.byteLength(text, "utf8");
    const filter = filterClip({ type: e.type, text, size, sourceApp: e.sourceApp, processName: e.processName, osFlags: osFlagsOf(e) },
      { ...settings, denylist: [...LINUX_DENYLIST, ...(settings.denylist ?? [])] });
    const clean = filter.status === "clean";
    const clip: Clip = {
      id: randomUUID(), deviceId, sourceApp: String(e.sourceApp ?? ""), capturedAt: this.now().toISOString(), type: e.type,
      preview: clean ? (text ?? "").slice(0, PREVIEW_CHARS) : `(${filter.status}: ${filter.reason ?? "filter"})`,
      size, filter,
    };
    if (clean) {
      if (text !== undefined && (e.type === "text" || e.type === "markdown")) clip.content = text;
      clip.sha256 = createHash("sha256").update(text ?? "").digest("hex");
    }
    this.clips.push(clip);
    this.evict();
    return clip;
  }

  /** Oldest first until the count and the byte total fit; stubs count towards the count (A). */
  private evict() {
    while (this.clips.length > this.limits.maxUnpinned) this.clips.shift();
    const bytes = () => this.clips.reduce((n, c) => n + (c.filter.status === "clean" ? c.size : 0), 0);
    while (this.clips.length > 1 && bytes() > this.limits.maxBytes) this.clips.shift();
  }

  list(q: { since?: string; limit?: number; type?: string } = {}): Clip[] {
    let out = [...this.clips].reverse();
    if (q.since) out = out.filter((c) => c.capturedAt > q.since!);
    if (q.type) out = out.filter((c) => c.type === q.type);
    if (q.limit && q.limit > 0) out = out.slice(0, q.limit);
    return out;
  }

  get(id: string): Clip | undefined { return this.clips.find((c) => c.id === id); }
  delete(id: string): boolean { const n = this.clips.length; this.clips = this.clips.filter((c) => c.id !== id); return this.clips.length < n; }
  clear() { this.clips = []; }
}

/** Metadata view: never content. `withPreview` false for anything that leaves the PC (link `clips.list`). */
export function meta(c: Clip, withPreview = true) {
  const { content: _content, preview, ...rest } = c;
  return withPreview ? { ...rest, preview } : rest;
}
