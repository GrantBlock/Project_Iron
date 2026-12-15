// SPDX-License-Identifier: AGPL-3.0-only
// T15: the "Demo data" badge (ISSUES 105). Shown only in the desktop app (a bridge) whose main process started the demo build's sample data and
// opened the page with `?demo=1` (src/native/demo.ts). A label only: the page never starts or chooses fakes, so a browser tab with `?demo=1` shows nothing.
export function showDemoBadge(search: string, hasBridge: boolean): boolean {
  if (!hasBridge) return false;
  return new URLSearchParams(search).get("demo") === "1";
}
