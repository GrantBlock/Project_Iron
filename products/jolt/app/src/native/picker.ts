// SPDX-License-Identifier: AGPL-3.0-only
// R2-2 (test/R2-2-CONTRACT.md): with `onPickRequest` (electron/main.cjs always passes it) a pick request gets no window: the
// main window is shown and its page opens a request tab; it reads the open picks with `requests()` and answers with
// `answerPick(id, refs)`: references only (a Shared / This PC location and id, or a clip id), which this module looks up again
// in its own listings (src/picker/requests.ts resolvePick: accepted types only, never a masked or blocked clip, clips only with
// the clipboard source, one item unless `multiple`) and sends its own copy of, once. Save requests keep their window until
// R2-3. The picker-window path for pick mode (no `onPickRequest`) is reachable only from unit tests (main.cjs always passes
// it); Lydia removes those tests in R2-3 and this path goes with them (ISSUES 30).
// T8: the main process's side of the Picker (test/T8-CONTRACT.md section 4). It learns of host requests from the Agent
// (GET /v1/jolt/requests at start and whenever the event stream opens, jolt.pick.requested / jolt.pick.closed) and opens one
// separate always-on-top window per request (electron/main.cjs makes the BrowserWindow). Each window's page reaches the
// Agent only through window.jolt.picker, which this module serves bound to that window's own request: the page never names
// a request id, so it can answer nothing but its own. Closing the window before an answer cancels the request; after an
// answer, or on jolt.pick.closed, the window closes.
// Every argument from the page is checked here: a source must be one the request allows; an answer may only choose a card
// this module itself listed for that window (the copy it listed is sent, not the page's); a save target is a name and a scope.
import { JoltRequestsResponseSchema, JoltSaveTargetSchema, PickResultSchema, type JoltQueuedRequest, type PickResult } from "../contract";
import { createHttpPickerApi, type PickerApi, type PickerFetch } from "../picker/api";
import { accepts, cancelledResult, okResult, pickerTitle, sourcesOf, type PickerEntry, type PickSource } from "../picker/model";
import { checkRefs, resolvePick, type ResolveDeps } from "../picker/requests";
import type { JoltEvent } from "./agentClient";

export interface PickerWindow {
  /** The window's webContents id (IPC `event.sender.id`). */
  readonly senderId: number;
  close(): void;
}

export interface PickerHostDeps {
  fetch: PickerFetch;
  agentUrl: string;
  events: { onJoltEvent(cb: (e: JoltEvent) => void): () => void; onStreamOpen(cb: () => void): () => void };
  /** Opens the window of `req` titled `title`; `onClosed` when it is gone (closed by the user or by `close()`). */
  openWindow(req: JoltQueuedRequest, title: string, onClosed: () => void): PickerWindow;
  /** How long an answered picker window stays (default CLOSE_DELAY_MS). */
  closeDelayMs?: number;
  /** R2-2: where a pick's answer is looked up again (the main process's own Shared, This PC and clip listings). */
  resolve?: ResolveDeps;
  /** R2-2: a new pick request (no window): show the main window. */
  onPickRequest?(req: JoltQueuedRequest): void;
  /** R2-2: the open picks changed (the main page reads `requests()` again). */
  onRequestsChanged?(): void;
}

/** An answered picker window closes after this short pause (A, review r1: 0 lets a window close between the keydown and
 *  the keyup of the Esc that answered it, which the Electron "Jolt not running" test sees as a closed page). */
export const CLOSE_DELAY_MS = 250;

/** ISSUES 22: a failed read of the queue is tried again after this; the queue is also read every POLL_MS. */
export const RETRY_MS = 300;
export const POLL_MS = 2000;
/** How long a finished request id is remembered (it is out of the Agent's queue long before). */
export const ENDED_KEEP_MS = 60_000;

export const PICKER_METHODS = ["request", "devices", "list", "answer", "save"] as const;
export type PickerMethod = (typeof PICKER_METHODS)[number];

interface Session {
  req: JoltQueuedRequest;
  win: PickerWindow | null;
  api: PickerApi;
  /** Answered (or abandoned): closing the window sends nothing more. */
  done: boolean;
  /** The cards this module listed for the window, by kind and id. */
  offered: Map<string, PickerEntry>;
  /** R2-2: a pick's answer is on its way (a second press sends nothing). */
  sending: boolean;
}

const SOURCES = new Set<string>(["recent", "clipboard", "local", "shared"]);
const key = (kind: string, id: string) => `${kind}:${id}`;

export interface PickerHost {
  start(): void;
  stop(): void;
  /** One request/reply of window.jolt.picker from the window `senderId`. */
  call(senderId: number | undefined, method: unknown, args: unknown[]): Promise<unknown>;
  /** True for the webContents of a picker window (they may use window.jolt.picker only). */
  isPickerSender(senderId: number | undefined): boolean;
  /** R2-2: the open pick requests without a window (the main page's request tabs). */
  requests(): JoltQueuedRequest[];
  /** R2-2: Open in <Host> (`refs`, checked and looked up again here) or cancel (null) for an open pick. */
  answerPick(requestId: unknown, refs: unknown): Promise<void>;
  /** Reads the Agent's queue now and opens a window for any request that has none. */
  sync(): Promise<void>;
  /** The open requests (tests). */
  open(): string[];
  /** How many finished request ids are remembered (tests). */
  ended(): number;
}

export function createPickerHost(deps: PickerHostDeps): PickerHost {
  const base = deps.agentUrl.replace(/\/+$/, "");
  const closeDelayMs = deps.closeDelayMs ?? CLOSE_DELAY_MS;
  const sessions = new Map<string, Session>();
  const bySender = new Map<number, string>();
  /** Finished requests (never shown again), with when they finished; trimmed to ENDED_KEEP_MS on every read of the queue,
   *  long after the Agent has taken them out of its queue (review r1 nit 1). */
  const ended = new Map<string, number>();
  let offs: (() => void)[] = [];

  /** Answered or gone: the window closes after `closeDelayMs` (CLOSE_DELAY_MS by default). */
  const finish = (id: string) => {
    const s = sessions.get(id);
    if (!s || s.done) return;
    s.done = true;
    const win = s.win;
    if (!win) {
      // R2-2: a pick without a window is gone at once; the page closes its tab.
      forget(id);
      deps.onRequestsChanged?.();
      return;
    }
    if (closeDelayMs <= 0) win.close();
    else setTimeout(() => win.close(), closeDelayMs);
  };
  const forget = (id: string) => {
    const s = sessions.get(id);
    born.delete(id);
    // Never shown again: a window closed by the user is cancelled, an answered one is done (a read of the queue made before
    // the Agent took it out must not open it again).
    ended.set(id, Date.now());
    if (!s) return;
    if (s.win) bySender.delete(s.win.senderId);
    sessions.delete(id);
  };

  const show = (req: JoltQueuedRequest) => {
    if (sessions.has(req.requestId) || ended.has(req.requestId)) return;
    const s: Session = { req, win: null, api: createHttpPickerApi(deps.fetch, deps.agentUrl, req.requestId), done: false, offered: new Map(), sending: false };
    sessions.set(req.requestId, s);
    if (req.mode === "pick" && deps.onPickRequest) {
      deps.onPickRequest(req);
      deps.onRequestsChanged?.();
      return;
    }
    s.win = deps.openWindow(req, pickerTitle(req), () => {
      // Closed before an answer: the host gets {status: "cancelled"}.
      if (!s.done) {
        s.done = true;
        s.api.answer(cancelledResult(req.requestId)).catch(() => undefined);
      }
      forget(req.requestId);
    });
    bySender.set(s.win.senderId, req.requestId);
  };

  const answerPick = async (requestId: unknown, refs: unknown): Promise<void> => {
    const s = typeof requestId === "string" ? sessions.get(requestId) : undefined;
    if (!s || s.win || s.req.mode !== "pick" || s.done) throw new Error("This request is no longer open.");
    if (s.sending) return;
    s.sending = true;
    try {
      let result: PickResult;
      if (refs === null) result = cancelledResult(s.req.requestId);
      else {
        if (!deps.resolve) throw new Error("Jolt cannot look up what was chosen.");
        result = await resolvePick(s.req, checkRefs(refs), deps.resolve);
      }
      // Review r1: the request may have ended (host closed, answered) while the choice was looked up.
      if (s.done) throw new Error("This request is no longer open.");
      await s.api.answer(result);
      finish(s.req.requestId);
    } finally {
      s.sending = false;
    }
  };

  // ISSUES 22: syncs can overlap (start, every stream (re)open, every jolt.pick.requested, the safety poll). Only the newest
  // sync started may close windows, and never one opened after it started, so a slow, older answer that does not list a new
  // request yet cannot close that request's window. A sync that fails is tried again shortly, so a request is never left
  // without a window because one read of the queue failed.
  let syncSeq = 0;
  let running = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
  const born = new Map<string, number>();
  const sync = async () => {
    const seq = ++syncSeq;
    const old = Date.now() - ENDED_KEEP_MS;
    for (const [id, at] of ended) if (at < old) ended.delete(id);
    let list: JoltQueuedRequest[];
    try {
      const res = await deps.fetch(`${base}/v1/jolt/requests`, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`requests ${res.status}`);
      list = JoltRequestsResponseSchema.parse(await res.json()).requests;
    } catch {
      if (running && !retry) retry = setTimeout(() => ((retry = null), void sync()), RETRY_MS);
      return;
    }
    const open = new Set(list.map((r) => r.requestId));
    for (const r of list) {
      if (!sessions.has(r.requestId)) born.set(r.requestId, seq);
      show(r);
    }
    if (seq !== syncSeq) return;
    // A window whose request is gone (answered elsewhere, or the host gave up while the stream was down) closes.
    for (const id of [...sessions.keys()]) if (!open.has(id) && (born.get(id) ?? 0) < seq) finish(id);
  };

  const sessionOf = (senderId: number | undefined): Session => {
    const id = senderId === undefined ? undefined : bySender.get(senderId);
    const s = id === undefined ? undefined : sessions.get(id);
    if (!s) throw new Error("This window is not a Jolt picker. Close it and pick again from the app.");
    return s;
  };

  const run = async (s: Session, method: PickerMethod, args: unknown[]): Promise<unknown> => {
    const id = s.req.requestId;
    switch (method) {
      case "request":
        return s.done ? null : s.api.request();
      case "devices":
        return s.api.devices();
      case "list": {
        const source = args[0];
        if (s.req.mode !== "pick" || typeof source !== "string" || !SOURCES.has(source) || !sourcesOf(s.req).includes(source as PickSource)) {
          throw new Error("This picker does not offer that source.");
        }
        const entries = await s.api.list(source as PickSource);
        for (const e of entries) s.offered.set(key(e.kind, e.id), e);
        return entries;
      }
      case "answer": {
        if (s.done) throw new Error("This request is already answered.");
        const parsed = PickResultSchema.safeParse(args[0]);
        if (!parsed.success) throw new Error("The picker's answer is not a pick result.");
        let result: PickResult;
        if (parsed.data.status === "ok") {
          if (s.req.mode !== "pick") throw new Error("A save is answered with save().");
          const entry = parsed.data.items?.[0];
          const chosen = entry ? s.offered.get(key(entry.kind, entry.kind === "item" ? entry.item.id : entry.clip.id)) : undefined;
          if (!chosen) throw new Error("Choose a card this picker listed.");
          // Defence in depth (review r1): the card must also be of a type the host accepts.
          if (!accepts(s.req.accept, chosen.mime)) throw new Error("The host does not accept that type.");
          result = okResult(id, chosen);
        } else {
          result = cancelledResult(id);
        }
        await s.api.answer(result);
        finish(id);
        return undefined;
      }
      case "save": {
        if (s.done) throw new Error("This request is already answered.");
        if (s.req.mode !== "save") throw new Error("This picker is not a save.");
        const target = JoltSaveTargetSchema.safeParse(args[0]);
        if (!target.success) throw new Error("Save needs a name and Local or Shared.");
        const out = await s.api.save({ name: target.data.name, scope: target.data.scope });
        finish(id);
        return out;
      }
    }
  };

  return {
    start() {
      if (offs.length) return;
      running = true;
      // A safety net under the events (A): the queue is read again every POLL_MS.
      poll = setInterval(() => void sync(), POLL_MS);
      offs = [
        deps.events.onJoltEvent((e) => {
          if (e.type === "jolt.pick.requested") void sync();
          if (e.type === "jolt.pick.closed") finish(e.requestId);
        }),
        deps.events.onStreamOpen(() => void sync()),
      ];
      void sync();
    },
    stop() {
      running = false;
      if (retry) clearTimeout(retry);
      if (poll) clearInterval(poll);
      retry = poll = null;
      for (const off of offs) off();
      offs = [];
    },
    async call(senderId, method, args) {
      const s = sessionOf(senderId);
      if (typeof method !== "string" || !(PICKER_METHODS as readonly string[]).includes(method)) throw new Error("Unknown picker call.");
      return run(s, method as PickerMethod, Array.isArray(args) ? args : []);
    },
    isPickerSender: (senderId) => senderId !== undefined && bySender.has(senderId),
    requests: () => [...sessions.values()].filter((s) => !s.win && s.req.mode === "pick" && !s.done).map((s) => s.req),
    answerPick,
    sync,
    open: () => [...sessions.keys()],
    ended: () => ended.size,
  };
}
