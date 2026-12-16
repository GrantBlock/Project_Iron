// SPDX-License-Identifier: AGPL-3.0-only
// R2-2: the main window's pick requests (test/R2-2-CONTRACT.md section 2 and 5). Each open request gets its own folder tab
// (useExplorer's openRequestTab), opened at its `start`; the request of the tab in front drives the orange bar, the dimmed
// files and Open in <Host>. The list comes from the RequestSource (at start, on every change it reports, and every POLL_MS
// as a safety net); only the newest read is applied. A request that leaves the list closes its tab without an answer.
// R2-3 (test/R2-3-CONTRACT.md): a save request opens its tab the same way (at `start`, else Shared /Inbox, made when missing);
// its view holds the name field and Save here, which writes into the folder on screen (`{name, loc}` only).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Clip, Item, JoltQueuedRequest } from "../contract";
import type { Explorer } from "../explorer/useExplorer";
import type { Side } from "../explorer/transfer";
import { safeFileName } from "../clipboard/saveName";
import { accepts, hostLabel } from "./model";
import { clipAccepted, type PickRef, type RequestSource, type SaveRef } from "./requests";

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
  /** R2-3: the save part of a save request's tab (absent for a pick). */
  save?: SaveView;
}

/** R2-3: the Save here bar's state. */
export interface SaveView {
  /** The name field. */
  name: string;
  setName(name: string): void;
  /** The folder on screen (a location: a Shared path or `<pc>:/…`). */
  loc: string;
  /** Why Save here is disabled (null: it is enabled). */
  reason: string | null;
  canSave: boolean;
  /** Save here (does nothing while disabled or while an answer is on its way). */
  submit(): void;
}

/** R2-3: why Save here is off for the folder on screen (null: it may save there). */
export function saveBlock(where: { side: Side; archive: boolean; connected: boolean }, name: string): string | null {
  if (where.side === "device") return "Save here is off: this folder is on another device. Choose a Shared or This PC folder.";
  if (where.archive) return "Save here is off inside a .jolt or .zip. Choose a folder outside it.";
  if (where.side === "shared" && !where.connected) return "Save here is off: Netting is offline. Choose a This PC folder or wait.";
  if (!safeFileName(name)) return "Save here is off: the name is empty or not a safe file name.";
  return null;
}

/** R2-3: where the tab in front is: its location, its side, an archive on screen, whether Netting is connected. */
export interface SaveWhere {
  loc: string;
  side: Side;
  archive: boolean;
  connected: boolean;
}
/** R2-3: the folder Jolt opens a save tab in when the request names none (made when missing, A). */
export const SAVE_START = "/Inbox";

/** Open in <Host> can send this item (A): a file of Shared or of This PC, not inside an archive or on another PC. */
export type Sendable = (item: Item) => boolean;

export function useRequests(
  source: RequestSource | undefined,
  x: Pick<Explorer, "openRequestTab" | "closeRequestTab" | "showRequestTab" | "activeRequest" | "selectedItems" | "warn">,
  sendable: Sendable,
  where?: SaveWhere,
  /** R2-3: makes Shared `/Inbox` when a save without `start` opens (A); resolves true when it exists. */
  ensureInbox?: () => Promise<boolean>,
) {
  const [open, setOpen] = useState<ReadonlyMap<string, JoltQueuedRequest>>(() => new Map());
  const openRef = useRef(open);
  openRef.current = open;
  const ended = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const busyRef = useRef(new Set<string>());
  const xr = useRef(x);
  xr.current = x;
  const inboxRef = useRef(ensureInbox);
  inboxRef.current = ensureInbox;
  /** R2-3: the name field of each save request (absent: the request's own `saveAs.name`). */
  const [names, setNames] = useState<ReadonlyMap<string, string>>(() => new Map());

  /** The tab of a request opens at its `start`; a save without one at Shared /Inbox, made when missing (A). */
  const openTab = useCallback(async (id: string, r: JoltQueuedRequest) => {
    const wanted = () => openRef.current.has(id) && !ended.current.has(id);
    let start = r.start;
    if (r.mode === "save" && start === undefined) {
      const ok = await (inboxRef.current?.() ?? Promise.resolve(false)).catch(() => false);
      start = ok ? SAVE_START : undefined;
    }
    await xr.current.openRequestTab(id, start, wanted);
  }, []);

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
      void openTab(id, r);
    }
  }, [source, openTab]);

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
    async (id: string, refs: PickRef[] | null, save?: SaveRef): Promise<void> => {
      if (!source || ended.current.has(id)) return;
      if (busyRef.current.has(id)) {
        if (refs === null && !save) cancelQueued.current.add(id);
        return;
      }
      busyRef.current.add(id);
      setBusy(new Set(busyRef.current));
      // A cancel closes the tab as it is sent (the host may hear of it before this page does); it comes back if it fails.
      if (refs === null && !save) xr.current.closeRequestTab(id);
      let failed: unknown = null;
      try {
        if (save) await source.answerSave(id, save);
        else await source.answer(id, refs);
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
      if (refs === null && !save) {
        // Review r1: a cancel that failed keeps the request and its tab; the user can press Cancel or ✕ again.
        const req = openRef.current.get(id);
        if (req) void openTab(id, req);
        xr.current.warn(`Cancel failed: ${text}`);
        return;
      }
      // A failed Save here or Open in keeps the tab and its bar (A); the user can try again or cancel.
      xr.current.warn(`${save ? "Save failed" : "Open in failed"}: ${text}`);
      if (cancelQueued.current.delete(id)) await answer(id, null);
    },
    [source, finish, openTab],
  );

  /** The tab's ✕: the request is cancelled (its tab closes as the cancel is sent and comes back if it fails; during Open in
   *  the cancel waits and is sent only if Open in fails). */
  const tabClosed = useCallback((id: string) => void answer(id, null), [answer]);

  const req = x.activeRequest ? (open.get(x.activeRequest) ?? null) : null;
  const sel = x.selectedItems;
  const saveName = req && req.mode === "save" ? (names.get(req.requestId) ?? req.saveAs?.name ?? "") : "";
  const view = useMemo<RequestView | null>(() => {
    if (!req) return null;
    const id = req.requestId;
    if (req.mode === "save") {
      const reason = where ? saveBlock(where, saveName) : "Save here is off: Jolt does not know the folder on screen yet.";
      const canSave = reason === null && !busy.has(id);
      return {
        req,
        host: hostLabel(req.hostApp),
        accepted: () => undefined,
        canSend: false,
        busy: busy.has(id),
        send: () => undefined,
        clipAction: () => null,
        cancel: () => void answer(id, null),
        save: {
          name: saveName,
          setName: (n: string) => setNames((m) => new Map(m).set(id, n)),
          loc: where?.loc ?? "",
          reason,
          canSave,
          submit: () => {
            if (!canSave || !where) return;
            void answer(id, null, { name: saveName, loc: where.loc });
          },
        },
      };
    }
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
  }, [req, sel, busy, answer, sendable, saveName, where]);

  return { view, tabClosed, open };
}
