// SPDX-License-Identifier: AGPL-3.0-only
// R2-2: the main window's pick requests (test/R2-2-CONTRACT.md section 2 and 5). Each open request gets its own folder tab
// (useExplorer's openRequestTab), opened at its `start`; the request of the tab in front drives the orange bar, the dimmed
// files and Open in <Host>. The list comes from the RequestSource (at start, on every change it reports, and every POLL_MS
// as a safety net); only the newest read is applied. A request that leaves the list closes its tab without an answer.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Clip, Item, JoltQueuedRequest } from "../contract";
import type { Explorer } from "../explorer/useExplorer";
import { accepts, hostLabel } from "./model";
import { clipAccepted, type PickRef, type RequestSource } from "./requests";

export const POLL_MS = 2000;
/** An answer refused because the request is no longer open (picker.ts, requests.ts, the Agent's 404). */
const GONE = /no longer open|No open request/;

export interface RequestView {
  req: JoltQueuedRequest;
  /** The host's name (Collide, Shatter, Frag). */
  host: string;
  /** Whether a file of the folder on screen is of a type the host takes (folders: undefined, never dimmed). */
  accepted(item: Item): boolean | undefined;
  /** The selection can be sent now. */
  canSend: boolean;
  /** Open in <Host> for the selection. */
  send(): void;
  /** Open in <Host> for a clip of the Clipboard column (null: not offered for this clip). */
  clipAction(clip: Clip): (() => void) | null;
  cancel(): void;
  busy: boolean;
}

/** Open in <Host> can send this item (A): a file of Shared or of This PC, not inside an archive or on another PC. */
export type Sendable = (item: Item) => boolean;

export function useRequests(source: RequestSource | undefined, x: Pick<Explorer, "openRequestTab" | "closeRequestTab" | "showRequestTab" | "activeRequest" | "selectedItems" | "warn">, sendable: Sendable) {
  const [open, setOpen] = useState<ReadonlyMap<string, JoltQueuedRequest>>(() => new Map());
  const openRef = useRef(open);
  openRef.current = open;
  const ended = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const busyRef = useRef(new Set<string>());
  const xr = useRef(x);
  xr.current = x;

  const seq = useRef(0);
  const applied = useRef(0);
  const refresh = useCallback(async () => {
    if (!source) return;
    const mine = ++seq.current;
    let list: JoltQueuedRequest[];
    try {
      list = await source.list();
    } catch {
      return;
    }
    if (mine < applied.current) return;
    applied.current = mine;
    const before = openRef.current;
    const next = new Map<string, JoltQueuedRequest>();
    for (const r of list) if (!ended.current.has(r.requestId)) next.set(r.requestId, r);
    openRef.current = next;
    setOpen(next);
    for (const id of before.keys()) if (!next.has(id)) xr.current.closeRequestTab(id);
    for (const [id, r] of next) {
      if (before.has(id)) continue;
      void xr.current.openRequestTab(id, r.start, () => openRef.current.has(id) && !ended.current.has(id));
    }
  }, [source]);

  useEffect(() => {
    if (!source) return;
    const off = source.onChange(() => void refresh());
    void refresh();
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => {
      off();
      clearInterval(t);
    };
  }, [source, refresh]);

  const finish = useCallback((id: string) => {
    ended.current.add(id);
    const next = new Map(openRef.current);
    next.delete(id);
    openRef.current = next;
    setOpen(next);
    xr.current.closeRequestTab(id);
  }, []);

  /** A cancel asked for while another answer of the same request was in flight: sent if that answer fails (review r1). */
  const cancelQueued = useRef(new Set<string>());
  const answer = useCallback(
    async (id: string, refs: PickRef[] | null): Promise<void> => {
      if (!source || ended.current.has(id)) return;
      if (busyRef.current.has(id)) {
        if (refs === null) cancelQueued.current.add(id);
        return;
      }
      busyRef.current.add(id);
      setBusy(new Set(busyRef.current));
      // A cancel closes the tab as it is sent (the host may hear of it before this page does); it comes back if it fails.
      if (refs === null) xr.current.closeRequestTab(id);
      let failed: unknown = null;
      try {
        await source.answer(id, refs);
        finish(id);
      } catch (e) {
        failed = e;
      } finally {
        busyRef.current.delete(id);
        setBusy(new Set(busyRef.current));
      }
      if (failed === null) {
        cancelQueued.current.delete(id);
        return;
      }
      const text = failed instanceof Error ? failed.message : String(failed);
      if (GONE.test(text)) {
        // The Agent holds the request no more (answered elsewhere, or the host gave up): its tab goes.
        cancelQueued.current.delete(id);
        finish(id);
        return;
      }
      if (refs === null) {
        // Review r1: a cancel that failed keeps the request and its tab; the user can press Cancel or ✕ again.
        const req = openRef.current.get(id);
        if (req) void xr.current.openRequestTab(id, req.start, () => openRef.current.has(id) && !ended.current.has(id));
        xr.current.warn(`Cancel failed: ${text}`);
        return;
      }
      xr.current.warn(`Open in failed: ${text}`);
      if (cancelQueued.current.delete(id)) await answer(id, null);
    },
    [source, finish],
  );

  /** The tab's ✕: the request is cancelled (its tab closes as the cancel is sent and comes back if it fails; during Open in
   *  the cancel waits and is sent only if Open in fails). */
  const tabClosed = useCallback((id: string) => void answer(id, null), [answer]);

  const req = x.activeRequest ? (open.get(x.activeRequest) ?? null) : null;
  const sel = x.selectedItems;
  const view = useMemo<RequestView | null>(() => {
    if (!req) return null;
    const id = req.requestId;
    const acceptedItem = (item: Item) => (item.kind === "folder" ? undefined : accepts(req.accept, item.mime));
    const files = sel.filter((i) => i.kind === "file");
    const canSend = sel.length > 0 && files.length === sel.length && (req.multiple || sel.length === 1) && sel.every((i) => accepts(req.accept, i.mime) && sendable(i));
    return {
      req,
      host: hostLabel(req.hostApp),
      accepted: acceptedItem,
      canSend: canSend && !busy.has(id),
      busy: busy.has(id),
      send: () => {
        if (!canSend) return;
        void answer(id, sel.map((i) => ({ kind: "item" as const, loc: i.path, id: i.id })));
      },
      clipAction: (clip: Clip) => (clipAccepted(req, clip) ? () => void answer(id, [{ kind: "clip", id: clip.id }]) : null),
      cancel: () => void answer(id, null),
    };
  }, [req, sel, busy, answer, sendable]);

  return { view, tabClosed, open };
}
