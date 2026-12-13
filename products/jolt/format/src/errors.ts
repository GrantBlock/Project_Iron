// SPDX-License-Identifier: Apache-2.0
// Errors of @netting/jolt-format. Every refusal is a JoltFormatError with one of these codes; a refused archive is refused whole.

export type ErrorCode =
  | "bad_zip"
  | "bad_manifest"
  | "unsafe_path"
  | "duplicate_path"
  | "too_large"
  | "too_many_entries"
  | "missing_bytes"
  | "not_jolt"
  | "id_mismatch"
  | "bad_name";

export class JoltFormatError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = "JoltFormatError";
    this.code = code;
  }
}

export interface Limits {
  /** Total uncompressed bytes over all entries (declared sizes, checked before inflating; real sizes checked again while inflating). */
  maxTotalBytes: number;
  /** Number of zip entries, folder entries and manifest.json included. */
  maxEntries: number;
}

/** (A) 10 000 entries, 512 MiB uncompressed: a session archive is far smaller; the whole archive is held in memory by its readers. */
export const DEFAULT_LIMITS: Limits = Object.freeze({ maxEntries: 10_000, maxTotalBytes: 512 * 1024 * 1024 });

export function limitsOf(partial?: Partial<Limits>): Limits {
  return { ...DEFAULT_LIMITS, ...(partial ?? {}) };
}

/** The writers' side of the limits: refuse to write what readJolt with the same limits would refuse. */
export function checkWriteLimits(sizes: readonly number[], partial?: Partial<Limits>): void {
  const l = limitsOf(partial);
  if (sizes.length > l.maxEntries) throw new JoltFormatError("too_many_entries", `${sizes.length} entries, the limit is ${l.maxEntries}`);
  const total = sizes.reduce((n, s) => n + s, 0);
  if (total > l.maxTotalBytes) throw new JoltFormatError("too_large", `${total} bytes, the limit is ${l.maxTotalBytes}`);
}
