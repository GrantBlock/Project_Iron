// SPDX-License-Identifier: AGPL-3.0-only
// T8: the Picker's pure rules (test/T8-CONTRACT.md section 4): the title, `accept` MIME globs, what a card shows, the
// selection line, the Save name check and the result the page sends. No React, no fetch: shared by the page and the
// Electron main process (src/native/picker.ts), and unit-tested.
import type { Clip, Item, JoltQueuedRequest, PickResult, PinnedClip } from "../contract";
import { APP_LABELS } from "../explorer/appLabels";
import { relativeTime } from "../clipboard/time";
import { safeFileName } from "../clipboard/saveName";

export type PickSource = JoltQueuedRequest["sources"][number];
export const SOURCE_LABELS: Record<PickSource, string> = { recent: "Recent", clipboard: "Clipboard", local: "Local", shared: "Shared" };

/** One card: an Item (Local or Shared file) or a clip (a clean clip of this PC, or a pinned clip in Recent). */
export type PickerEntry =
  | { kind: "item"; id: string; scope: "local" | "shared"; name: string; device: string; app: string; at: string; mime: string; item: Item }
  | { kind: "clip"; id: string; scope: "clip"; name: string; device: string; app: string; at: string; mime: string; clip: Clip | PinnedClip };

/** "Jolt — choose for Frag: Add photo" (pick) / "Jolt — save for Collide: Save snip" (save, A). */
export function pickerTitle(req: Pick<JoltQueuedRequest, "hostApp" | "purpose" | "mode">): string {
  const host = APP_LABELS[req.hostApp] ?? req.hostApp;
  return `Jolt — ${req.mode === "save" ? "save" : "choose"} for ${host}: ${capPurpose(req.purpose)}`;
}
/** The host's own text, cut at MAX_PURPOSE characters so it cannot push the host's name out of the title (review r1). */
export const MAX_PURPOSE = 80;
const capPurpose = (p: string): string => {
  const chars = Array.from(p.replace(/\s+/g, " ").trim());
  return chars.length > MAX_PURPOSE ? `${chars.slice(0, MAX_PURPOSE - 1).join("")}…` : chars.join("");
};
export const hostLabel = (app: JoltQueuedRequest["hostApp"]): string => APP_LABELS[app] ?? app;

/** True when `mime` matches one glob: `*\/*`, `type/*` or exact (case-insensitive). */
export function mimeMatches(glob: string, mime: string): boolean {
  const g = glob.trim().toLowerCase();
  const m = mime.trim().toLowerCase();
  if (g === "*/*" || g === "*") return true;
  if (g.endsWith("/*")) return m.startsWith(g.slice(0, -1));
  return g === m;
}
/** An empty `accept` takes everything (A). */
export const accepts = (accept: readonly string[], mime: string): boolean => accept.length === 0 || accept.some((g) => mimeMatches(g, mime));

/** The MIME type a clip counts as (A): image/snip image/png, text text/plain, markdown text/markdown, file octet-stream. */
export function clipMime(type: Clip["type"]): string {
  if (type === "image" || type === "snip") return "image/png";
  if (type === "text") return "text/plain";
  if (type === "markdown") return "text/markdown";
  return "application/octet-stream";
}

const clipName = (c: { type: Clip["type"]; id: string }, text: string | undefined): string => {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t) return t.length > 60 ? `${t.slice(0, 59)}…` : t;
  const kind = c.type === "image" ? "Image" : c.type === "snip" ? "Snip" : c.type === "file" ? "File" : "Text";
  return `${kind} clip`;
};

export function itemEntry(item: Item): PickerEntry {
  return { kind: "item", id: item.id, scope: item.scope, name: item.name, device: item.sourceDevice, app: item.sourceApp, at: item.modifiedAt, mime: item.mime, item };
}
/** A clean clip; a masked or blocked clip has no entry, ever (null). */
export function clipEntry(clip: Clip): PickerEntry | null {
  if (clip.filter.status !== "clean") return null;
  return { kind: "clip", id: clip.id, scope: "clip", name: clipName(clip, clip.preview || clip.content), device: clip.deviceId, app: clip.sourceApp, at: clip.capturedAt, mime: clipMime(clip.type), clip };
}
export function pinEntry(pin: PinnedClip): PickerEntry {
  return { kind: "clip", id: pin.id, scope: "clip", name: pin.label || clipName(pin, pin.content), device: pin.sourceDevice, app: pin.sourceApp, at: pin.pinnedAt, mime: clipMime(pin.type), clip: pin };
}

/** Newest first. */
export const newestFirst = (a: PickerEntry, b: PickerEntry): number => Date.parse(b.at) - Date.parse(a.at);

/** Card meta: `<PC name> · <app> · <relative time>` (the prototype's). */
export function cardMeta(e: PickerEntry, names: ReadonlyMap<string, string>, now: number): string {
  return `${names.get(e.device) ?? e.device} · ${e.app} · ${relativeTime(e.at, now) || "now"}`;
}
const SCOPE_WORD: Record<PickerEntry["scope"], string> = { shared: "Shared", local: "Local", clip: "Clipboard" };
/** The footer line: `Nothing selected`, or `<name> · Shared|Local|Clipboard · from <PC>`. */
export function selectionText(e: PickerEntry | null | undefined, names: ReadonlyMap<string, string>): string {
  return e ? `${e.name} · ${SCOPE_WORD[e.scope]} · from ${names.get(e.device) ?? e.device}` : "Nothing selected";
}

/** The Save picker's name: one safe file name as typed (src/clipboard/saveName.ts safeFileName; the Agent refuses others). */
export const saveNameOk = (name: string): boolean => safeFileName(name);

/** The result of choosing `entry` (multiple behaves as false in Run 1, A). */
export function okResult(requestId: string, e: PickerEntry): PickResult {
  return { requestId, status: "ok", items: [e.kind === "item" ? { kind: "item", item: e.item } : { kind: "clip", clip: e.clip }] };
}
export const cancelledResult = (requestId: string): PickResult => ({ requestId, status: "cancelled" });

/** The sources the Picker shows: those of the request, in its order, without repeats (A: an empty list shows all four). */
export function sourcesOf(req: Pick<JoltQueuedRequest, "sources">): PickSource[] {
  const list = req.sources.length ? req.sources : (["recent", "clipboard", "local", "shared"] as PickSource[]);
  return [...new Set(list)];
}

// ---- R2-2: the request bar of the main window (test/R2-2-CONTRACT.md section 4) ----

/** `Accepts: <globs joined by ", ">`, or `any file` for an empty list or one holding `*\/*` (A). */
export function acceptsText(accept: readonly string[]): string {
  const list = accept.map((g) => g.trim()).filter(Boolean);
  return list.length === 0 || list.some((g) => g === "*/*" || g === "*") ? "any file" : list.join(", ");
}
/** The bar's line about what is selected. */
export function requestSelectionText(host: string, selected: readonly { name: string; ok: boolean }[]): string {
  if (selected.length === 0) return "Nothing selected";
  const bad = selected.some((s) => !s.ok);
  const head = selected.length === 1 ? selected[0]!.name : `${selected.length} selected`;
  return bad ? `${head} · ${host} can't open this type` : head;
}
