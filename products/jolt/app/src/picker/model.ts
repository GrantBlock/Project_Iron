// SPDX-License-Identifier: AGPL-3.0-only
// T8, trimmed in R2-3: the request flow's pure rules (`accept` MIME globs, a clip's type, the host's name, the cancelled
// answer, the sources) and the request bar's texts. The Picker window and page (titles, cards, the Save name check: now
// `safeFileName` of src/clipboard/saveName.ts) are gone (test/R2-3-CONTRACT.md section 6). No React, no fetch: shared by
// the page and the Electron main process (src/native/picker.ts), and unit-tested.
import type { Clip, JoltQueuedRequest, PickResult } from "../contract";
import { APP_LABELS } from "../explorer/appLabels";

export type PickSource = JoltQueuedRequest["sources"][number];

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

export const cancelledResult = (requestId: string): PickResult => ({ requestId, status: "cancelled" });

/** The sources a request allows: those of the request, in its order, without repeats (A: an empty list shows all four). */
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
