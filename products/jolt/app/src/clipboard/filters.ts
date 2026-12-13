// SPDX-License-Identifier: AGPL-3.0-only
// T6: the Clipboard panel's filters (README "Prototype layout": All / Text / Images / Code; SPEC screen 3: device and app;
// test/T6-CONTRACT.md section 5). Pure and immutable: inputs are never changed.
import type { Clip, SourceApp } from "../contract";
import { isStub } from "./stub";

export type TypeFilter = "all" | "text" | "images" | "code";
export const TYPE_FILTERS: readonly TypeFilter[] = ["all", "text", "images", "code"];

export interface ClipFilters {
  type: TypeFilter;
  deviceId: string | null;
  app: SourceApp | null;
}
export const NO_FILTERS: Readonly<ClipFilters> = Object.freeze({ type: "all", deviceId: null, app: null });

export type ClipKind = "text" | "image" | "code" | "file";

const FENCE = /^\s{0,3}(```|~~~)/m;
const KEYWORD_LINE =
  /^\s*(const |let |var |function |function\(|class |import |export |def |return |async |await |public |private |static |interface |enum |package |using |#include|SELECT |INSERT |UPDATE |DELETE |CREATE |if \(|for \(|while \()/m;
const LINE_END = /[;{}][ \t]*$/m;
const OPERATOR = /=>|===|!==|&&|\|\||->|::|==/;
const CALL = /[A-Za-z_$][\w$]*\(/;

/**
 * (A) Text detected as code: only a clean text or markdown clip with non-blank content (never the preview, never a stub).
 * A fence line, or at least two of: a keyword line, a line ending with ; { or }, an operator, a call `name(`.
 */
export function isCode(clip: Clip): boolean {
  if (isStub(clip) || (clip.type !== "text" && clip.type !== "markdown")) return false;
  const c = clip.content;
  if (typeof c !== "string" || c.trim() === "") return false;
  if (FENCE.test(c)) return true;
  const signals = [KEYWORD_LINE, LINE_END, OPERATOR, CALL].filter((re) => re.test(c)).length;
  return signals >= 2;
}

/** The one type filter a clip belongs to; a stub keeps its type's kind and is never code. */
export function clipKind(clip: Clip): ClipKind {
  switch (clip.type) {
    case "image":
    case "snip":
      return "image";
    case "file":
      return "file";
    default:
      return isCode(clip) ? "code" : "text";
  }
}

const TYPE_KIND: Record<Exclude<TypeFilter, "all">, ClipKind> = { text: "text", images: "image", code: "code" };

/** The clips that pass all three filters, in the given order (a new array). */
export function filterClips<T extends Clip>(clips: readonly T[], filters: ClipFilters): T[] {
  return clips.filter(
    (c) =>
      (filters.type === "all" || clipKind(c) === TYPE_KIND[filters.type]) &&
      (filters.deviceId === null || c.deviceId === filters.deviceId) &&
      (filters.app === null || c.sourceApp === filters.app),
  );
}

const instant = (c: Clip): number => {
  const t = Date.parse(c.capturedAt);
  return Number.isFinite(t) ? t : -Infinity;
};

/** Newest first by the instant of capturedAt; equal times keep their order (a new array). */
export function newestFirst<T extends Clip>(clips: readonly T[]): T[] {
  return clips
    .map((c, i) => ({ c, i, t: instant(c) }))
    .sort((a, b) => (b.t === a.t ? a.i - b.i : b.t > a.t ? 1 : -1))
    .map((x) => x.c);
}

const distinct = <V>(values: V[]): V[] => [...new Set(values)];

/** The device ids of the clips, each once, in order of first appearance (stubs included). */
export const clipDevices = (clips: readonly Clip[]): string[] => distinct(clips.map((c) => c.deviceId));

/** The apps of the clips, each once, in order of first appearance (stubs included). */
export const clipApps = (clips: readonly Clip[]): SourceApp[] => distinct(clips.map((c) => c.sourceApp));
