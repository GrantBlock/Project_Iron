// SPDX-License-Identifier: AGPL-3.0-only
// ULID ids: set on first save, never changed.
import { encodeTime, monotonicFactory, ulid } from "ulid";
import { ULID_RE } from "./schema";

const monotonic = monotonicFactory();

/** A new ULID. Monotonic within the process; an explicit time bypasses the monotonic state. */
export function newId(timeMs?: number): string {
  // `ulid(0)` would read 0 as "no time", so the time part is encoded here.
  return timeMs === undefined ? monotonic() : encodeTime(timeMs, 10) + ulid().slice(10);
}

export function isValidId(s: unknown): boolean {
  return typeof s === "string" && ULID_RE.test(s);
}
