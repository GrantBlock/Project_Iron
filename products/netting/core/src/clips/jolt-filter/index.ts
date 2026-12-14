// SPDX-License-Identifier: AGPL-3.0-only
// Copied unchanged from products/jolt/clip-filter/src/index.ts (@netting/clip-filter), licensed Apache-2.0 (http://www.apache.org/licenses/LICENSE-2.0); used in core under AGPL-3.0-only, notice kept (A). Edit there first.
// @netting/clip-filter: decides whether a clipboard clip is clean, masked (content dropped, stub kept) or blocked (never
// captured). Pure and synchronous; the result never contains the clip text or any part of a secret.

import { utf8ByteLength } from "./checks";
import { DEFAULT_DENYLIST, isDenylisted } from "./denylist";
import { matchExtraPatterns } from "./extra";
import { BUILT_IN_RULES } from "./rules";

export { DEFAULT_DENYLIST };

export type ClipType = "text" | "markdown" | "image" | "file" | "snip";

export interface FilterInput {
  type: ClipType;
  /** Text or Markdown content; may be absent for other types. */
  text?: string;
  /** Bytes; if absent, the UTF-8 byte length of `text` (0 if there is no text). */
  size?: number;
  /** Informational only; never used for matching. */
  sourceApp: string;
  /** For example "KeePassXC.exe"; the only field the denylist matches. */
  processName?: string;
  osFlags?: {
    /** true = private. */
    excludeFromMonitor?: boolean;
    /** false = private. */
    canIncludeInHistory?: boolean;
    /** false = private. */
    canUploadToCloud?: boolean;
  };
}

export interface FilterSettings {
  /** Process names, added to DEFAULT_DENYLIST. */
  denylist?: string[];
  /**
   * RegExp sources, run after the built-in rules on the first 4096 characters. An invalid, unsafe (backtracking) or
   * over-256-character pattern is skipped (A).
   */
  extraPatterns?: { id: string; pattern: string }[];
  /** Default 10 MiB (A). */
  maxBytes?: number;
}

export interface FilterResult {
  status: "clean" | "masked" | "blocked";
  reason?: "os-private" | "app-denylist" | "secret-pattern" | "size-limit";
  /** Only with reason "secret-pattern". */
  rule?: string;
}

/** The built-in rules in the order they are tried (the first match wins). */
export const RULES: ReadonlyArray<{ id: string; description: string }> = Object.freeze(
  BUILT_IN_RULES.map((r) => Object.freeze({ id: r.id, description: r.description })),
);

/** Default size limit (A): 10 MiB. */
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

/** Clip types whose `text` is a name or path and is never pattern-scanned (A). Any other type with text is scanned. */
const UNSCANNED_TYPES: ReadonlySet<string> = new Set(["image", "file", "snip"]);

const clean = (): FilterResult => ({ status: "clean" });
const blocked = (reason: "os-private" | "app-denylist" | "size-limit"): FilterResult => ({ status: "blocked", reason });
const masked = (rule: string): FilterResult => ({ status: "masked", reason: "secret-pattern", rule });
/** Fail closed (A): an internal error or a malformed input is masked with this rule id, which is not in RULES. */
const FILTER_ERROR = "filter-error";

function isOsPrivate(flags: FilterInput["osFlags"]): boolean {
  if (!flags || typeof flags !== "object") return false;
  return flags.excludeFromMonitor === true || flags.canIncludeInHistory === false || flags.canUploadToCloud === false;
}

function clipSize(input: FilterInput, text: string | undefined): number {
  if (typeof input.size === "number" && Number.isFinite(input.size)) return input.size;
  return text === undefined ? 0 : utf8ByteLength(text);
}

function maxBytesOf(settings: FilterSettings): number {
  const m = settings.maxBytes;
  return typeof m === "number" && !Number.isNaN(m) ? m : DEFAULT_MAX_BYTES;
}

/**
 * Filters one clip. Precedence (A): os-private, then app-denylist, then size-limit, then secret-pattern. Text and
 * Markdown clips (and clips of an unknown type that carry text) are pattern-scanned; built-in rules run in RULES order,
 * then `settings.extraPatterns` in the order given. Never throws: an internal error or a malformed input returns
 * `{ status: "masked", reason: "secret-pattern", rule: "filter-error" }` (A, fail closed).
 */
export function filterClip(input: FilterInput, settings: FilterSettings = {}): FilterResult {
  try {
    return filterOrThrow(input, settings);
  } catch {
    return masked(FILTER_ERROR);
  }
}

function filterOrThrow(input: FilterInput, settings: FilterSettings | undefined): FilterResult {
  if (!input || typeof input !== "object" || typeof input.type !== "string") return masked(FILTER_ERROR);
  const opts: FilterSettings = settings && typeof settings === "object" ? settings : {};
  const rawText: unknown = input.text;
  const text = typeof rawText === "string" ? rawText : undefined;

  if (isOsPrivate(input.osFlags)) return blocked("os-private");
  if (isDenylisted(input.processName, opts.denylist)) return blocked("app-denylist");
  if (clipSize(input, text) > maxBytesOf(opts)) return blocked("size-limit");

  if (text === undefined || text.length === 0 || UNSCANNED_TYPES.has(input.type)) return clean();
  for (const rule of BUILT_IN_RULES) if (rule.matches(text)) return masked(rule.id);
  const extra = matchExtraPatterns(text, opts.extraPatterns);
  return extra === undefined ? clean() : masked(extra);
}
