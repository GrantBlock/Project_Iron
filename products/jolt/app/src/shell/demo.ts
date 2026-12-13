// SPDX-License-Identifier: AGPL-3.0-only
// T10: the "Demo data" badge (ISSUES 26). Shown only in the desktop app (window.jolt present) whose main process started
// the demo build's fakes and opened the page with `?demo=1` (src/native/demo.ts). The badge is a label only: the page
// never starts or chooses fakes, so a browser tab with `?demo=1` shows nothing.

/** Whether the page shows the "Demo data" badge. */
export function showDemoBadge(search: string, hasBridge: boolean): boolean {
  if (!hasBridge) return false;
  return new URLSearchParams(search).get("demo") === "1";
}
