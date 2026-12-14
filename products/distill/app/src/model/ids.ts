// SPDX-License-Identifier: AGPL-3.0-only
// ULID ids: set on first save, never changed.
import { encodeTime, monotonicFactory, ulid } from "ulid";
import { ULID_RE } from "./schema";

const monotonic = monotonicFactory();

const MAX_TIME = 2 ** 48 - 1;

/** A new ULID. Monotonic within the process; an explicit time bypasses the monotonic state.
 *  Throws a RangeError if `timeMs` is not an integer in 0..2^48-1. */
export function newId(timeMs?: number): string {
  if (timeMs !== undefined && !(Number.isInteger(timeMs) && timeMs >= 0 && timeMs <= MAX_TIME))
    throw new RangeError(`newId: time must be an integer from 0 to ${MAX_TIME}, got ${timeMs}`);
  // `ulid(0)` would read 0 as "no time", so the time part is encoded here.
  return timeMs === undefined ? monotonic() : encodeTime(timeMs, 10) + ulid().slice(10);
}

export function isValidId(s: unknown): boolean {
  return typeof s === "string" && ULID_RE.test(s);
}
