// SPDX-License-Identifier: AGPL-3.0-only
// T13: the layout class of a width (test/T13-CONTRACT.md "The touch layout"). Pure.
/** px, the smallest tap target (A, the iOS minimum). */
export const TAP_MIN = 44;
export type LayoutClass = "phone" | "tablet" | "desktop";
/** < 640 phone, 640..1099 tablet, >= 1100 desktop (A); a bad width is the desktop layout. */
export function layoutFor(width: number): LayoutClass {
  if (!Number.isFinite(width) || width <= 0) return "desktop";
  if (width < 640) return "phone";
  if (width < 1100) return "tablet";
  return "desktop";
}
