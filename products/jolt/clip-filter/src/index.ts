// SPDX-License-Identifier: Apache-2.0
// @netting/clip-filter: decides whether a clipboard clip is clean, masked (content dropped, stub kept) or blocked (never
// captured). Pure and synchronous; the result never contains the clip text or any part of a secret.

import { utf8ByteLength } from "./checks";
import { DEFAULT_DENYLIST, isDenylisted } from "./denylist";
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
  /** RegExp sources, run after the built-in rules. An invalid one is skipped (A). */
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

const SCANNED_TYPES: ReadonlySet<string> = new Set(["text", "markdown"]);

const clean = (): FilterResult => ({ status: "clean" });
const blocked = (reason: "os-private" | "app-denylist" | "size-limit"): FilterResult => ({ status: "blocked", reason });
const masked = (rule: string): FilterResult => ({ status: "masked", reason: "secret-pattern", rule });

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

/** The id of the first extra pattern that matches, skipping invalid ones (A). */
function matchExtraPatterns(text: string, extra: FilterSettings["extraPatterns"]): string | undefined {
  if (!Array.isArray(extra)) return undefined;
  for (const p of extra) {
    if (!p || typeof p.id !== "string" || typeof p.pattern !== "string") continue;
    let re: RegExp;
    try {
      re = new RegExp(p.pattern);
    } catch {
      continue;
    }
    if (re.test(text)) return p.id;
  }
  return undefined;
}

/**
 * Filters one clip. Precedence (A): os-private, then app-denylist, then size-limit, then secret-pattern. Only text and
 * Markdown clips are pattern-scanned; built-in rules run in RULES order, then `settings.extraPatterns` in the order given.
 */
export function filterClip(input: FilterInput, settings: FilterSettings = {}): FilterResult {
  if (!input || typeof input !== "object") return clean();
  const opts: FilterSettings = settings && typeof settings === "object" ? settings : {};
  const text = typeof input.text === "string" ? input.text : undefined;

  if (isOsPrivate(input.osFlags)) return blocked("os-private");
  if (isDenylisted(input.processName, opts.denylist)) return blocked("app-denylist");
  if (clipSize(input, text) > maxBytesOf(opts)) return blocked("size-limit");

  if (text === undefined || text.length === 0 || !SCANNED_TYPES.has(input.type)) return clean();
  for (const rule of BUILT_IN_RULES) if (rule.matches(text)) return masked(rule.id);
  const extra = matchExtraPatterns(text, opts.extraPatterns);
  return extra === undefined ? clean() : masked(extra);
}
