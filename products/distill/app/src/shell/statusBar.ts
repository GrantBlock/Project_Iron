// SPDX-License-Identifier: AGPL-3.0-only
// T14: the texts of the sync pill and the status bar (test/T14-CONTRACT.md "Status bar and pill"), pure. App.tsx draws the items;
// `state().statusBar` is `statusBarText` of the same input, so the two never disagree.
import { formatWordCount, savedLabel } from "../editor/stats";
import type { SyncSnapshot } from "../sync/types";

/** The pill (T8 wording): No Netting host / Synced / Syncing / Offline[, n queued] / Conflict · n; "Sign in again" for a refused token. */
export function syncPillText(snap: SyncSnapshot, opts: { signIn?: boolean } = {}): string {
  switch (snap.state) {
    case "no-host":
      return "No Netting host";
    case "online":
      return "Synced";
    case "syncing":
      return "Syncing";
    case "conflict":
      return `Conflict · ${snap.conflicts.length}`;
    case "offline":
      if (opts.signIn) return "Sign in again";
      return snap.queued > 0 ? `Offline, ${snap.queued} queued` : "Offline";
  }
}

export interface StatusBarInput {
  scope: "local" | "shared" | null;
  libraryName: string | null;
  path: string | null;
  savedAt: Date | string | null;
  words: number | null;
  error?: string | null;
  sync: SyncSnapshot;
}
export type StatusItemId = "statusbar-scope" | "statusbar-path" | "statusbar-error" | "statusbar-saved" | "statusbar-words" | "statusbar-sync";
export interface StatusItem { id: StatusItemId; text: string }

/** The bar's items, left to right (the right-hand cluster is the app's own and not here). */
export function statusBarItems(i: StatusBarInput): StatusItem[] {
  const out: StatusItem[] = [];
  const open = i.words !== null;
  if (!open) out.push({ id: "statusbar-path", text: "No note open" });
  else if (i.path === null) out.push({ id: "statusbar-path", text: "Not saved yet" });
  else {
    if (i.scope) out.push({ id: "statusbar-scope", text: i.scope.toUpperCase() });
    out.push({ id: "statusbar-path", text: i.libraryName ? `${i.libraryName}/${i.path}` : i.path });
  }
  if (open) {
    if (i.error) out.push({ id: "statusbar-error", text: i.error });
    if (i.savedAt) {
      const d = i.savedAt instanceof Date ? i.savedAt : new Date(i.savedAt);
      if (!Number.isNaN(d.getTime())) out.push({ id: "statusbar-saved", text: savedLabel(d) });
    }
    out.push({ id: "statusbar-words", text: formatWordCount(i.words ?? 0) });
  }
  if (i.sync.state === "syncing") out.push({ id: "statusbar-sync", text: "Syncing…" });
  else if (i.sync.state === "offline") out.push({ id: "statusbar-sync", text: i.sync.queued > 0 ? `Offline, ${i.sync.queued} queued` : "Offline" });
  return out;
}

/** The bar's text: the item texts joined by " · ". */
export function statusBarText(i: StatusBarInput): string {
  return statusBarItems(i)
    .map((x) => x.text)
    .join(" · ");
}
