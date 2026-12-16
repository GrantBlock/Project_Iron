// SPDX-License-Identifier: AGPL-3.0-only
// The main process's side of host apps' requests (T8, R2-2, R2-3: test/R2-3-CONTRACT.md section 5). It learns of requests
// from the Agent (GET /v1/jolt/requests at start, whenever the event stream opens, on jolt.pick.requested, and every POLL_MS)
// and opens NO window for any mode: a new request (pick or save) shows the main window (`onRequest`), whose page opens a
// request tab; the page reads the open requests with `requests()` and answers with
//   - `answerPick(id, refs)`: references only (a Shared / This PC location and id, or a clip id), looked up again here in this
//     process's own listings (src/picker/requests.ts resolvePick), or null: cancel (either mode);
//   - `answerSave(id, {name, loc})`: Save here; the name and the place are checked and the This PC folder is turned into an OS
//     path here (resolveSave), never taken from the page.
// Each request is answered once: a second answer while one is in flight sends nothing. The request's end (answered, closed by
// the host, gone from the Agent's queue) tells the page through `onRequestsChanged`.
import { JoltRequestsResponseSchema, type JoltQueuedRequest, type PickResult } from "../contract";
import { createRequestAnswers, type PickerFetch } from "../picker/api";
import { cancelledResult } from "../picker/model";
import { checkRefs, checkSaveRef, resolvePick, resolveSave, type ResolveDeps } from "../picker/requests";
import type { JoltEvent } from "./agentClient";

export interface PickerHostDeps {
  fetch: PickerFetch;
  agentUrl: string;
  events: { onJoltEvent(cb: (e: JoltEvent) => void): () => void; onStreamOpen(cb: () => void): () => void };
  /** Where an answer is looked up again (the main process's own Shared, This PC and clip listings). */
  resolve?: ResolveDeps;
  /** A new request of either mode: show the main window. */
  onRequest?(req: JoltQueuedRequest): void;
  /** The open requests changed (the main page reads `requests()` again). */
  onRequestsChanged?(): void;
}

/** ISSUES 22: a failed read of the queue is tried again after this; the queue is also read every POLL_MS. */
export const RETRY_MS = 300;
export const POLL_MS = 2000;
/** How long a finished request id is remembered (it is out of the Agent's queue long before). */
export const ENDED_KEEP_MS = 60_000;

interface Session {
  req: JoltQueuedRequest;
  /** Answered or gone. */
  done: boolean;
  /** An answer is on its way (a second press sends nothing). */
  sending: boolean;
}

export interface PickerHost {
  start(): void;
  stop(): void;
  /** The open requests of both modes (the main page's request tabs). */
  requests(): JoltQueuedRequest[];
  /** Open in <Host> (`refs`, checked and looked up again here) for a pick, or cancel (null) for either mode. */
  answerPick(requestId: unknown, refs: unknown): Promise<void>;
  /** Save here: `{name, loc}`, checked and resolved here; resolves when the Agent has answered. */
  answerSave(requestId: unknown, save: unknown): Promise<void>;
  /** Reads the Agent's queue now. */
  sync(): Promise<void>;
  /** The open requests (tests). */
  open(): string[];
  /** How many finished request ids are remembered (tests). */
  ended(): number;
}

const GONE = "This request is no longer open.";
/** A second answer while one is on its way. */
export const ALREADY_ANSWERING = "Jolt is already answering this request.";

export function createPickerHost(deps: PickerHostDeps): PickerHost {
  const base = deps.agentUrl.replace(/\/+$/, "");
  const answers = createRequestAnswers(deps.fetch, deps.agentUrl);
  const sessions = new Map<string, Session>();
  /** Finished requests (never shown again), with when they finished; trimmed to ENDED_KEEP_MS on every read of the queue. */
  const ended = new Map<string, number>();
  const born = new Map<string, number>();
  let offs: (() => void)[] = [];

  /** Answered or gone: forgotten at once; the page closes its tab. */
  const finish = (id: string) => {
    const s = sessions.get(id);
    if (!s || s.done) return;
    s.done = true;
    born.delete(id);
    ended.set(id, Date.now());
    sessions.delete(id);
    deps.onRequestsChanged?.();
  };

  const show = (req: JoltQueuedRequest) => {
    if (sessions.has(req.requestId) || ended.has(req.requestId)) return;
    sessions.set(req.requestId, { req, done: false, sending: false });
    deps.onRequest?.(req);
    deps.onRequestsChanged?.();
  };

  const openSession = (requestId: unknown, mode?: "pick" | "save"): Session => {
    const s = typeof requestId === "string" ? sessions.get(requestId) : undefined;
    if (!s || s.done) throw new Error(GONE);
    if (mode && s.req.mode !== mode) throw new Error(mode === "save" ? "This request is not a save." : "This request is not a pick.");
    return s;
  };

  /** Sends one answer for `s` (built by `build`, which checks everything first). A second answer while one is on its way
   *  sends nothing: Save here refuses it (R2-3 review r1: never a silent success the page could take for its own answer);
   *  a pick's second answer still returns quietly, as R2-2's test `requests.test.ts` "sent once" requires (ISSUES 32). */
  const send = async (s: Session, build: () => Promise<(id: string) => Promise<unknown>>, refuseSecond = false): Promise<void> => {
    if (s.sending) {
      if (refuseSecond) throw new Error(ALREADY_ANSWERING);
      return;
    }
    s.sending = true;
    try {
      const post = await build();
      // Review r1 (R2-2): the request may have ended (host closed, answered) while the answer was looked up.
      if (s.done) throw new Error(GONE);
      await post(s.req.requestId);
      finish(s.req.requestId);
    } finally {
      s.sending = false;
    }
  };

  const answerPick = async (requestId: unknown, refs: unknown): Promise<void> => {
    const s = openSession(requestId);
    if (refs !== null && s.req.mode !== "pick") throw new Error("A save is answered with Save here.");
    await send(s, async () => {
      let result: PickResult;
      if (refs === null) result = cancelledResult(s.req.requestId);
      else {
        if (!deps.resolve) throw new Error("Jolt cannot look up what was chosen.");
        result = await resolvePick(s.req, checkRefs(refs), deps.resolve);
      }
      return (id) => answers.answer(id, result);
    });
  };

  const answerSave = async (requestId: unknown, save: unknown): Promise<void> => {
    const s = openSession(requestId, "save");
    const ref = checkSaveRef(save);
    await send(s, async () => {
      if (!deps.resolve) throw new Error("Jolt cannot look up that folder.");
      const target = await resolveSave(s.req, ref, deps.resolve);
      return (id) => answers.save(id, target);
    }, true);
  };

  // ISSUES 22: syncs can overlap (start, every stream (re)open, every jolt.pick.requested, the safety poll). Only the newest
  // sync started may finish requests, and never one shown after it started. A sync that fails is tried again shortly.
  let syncSeq = 0;
  let running = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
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
      if (!sessions.has(r.requestId) && !ended.has(r.requestId)) born.set(r.requestId, seq);
      show(r);
    }
    if (seq !== syncSeq) return;
    // A request that is gone (answered elsewhere, or the host gave up while the stream was down) is finished.
    for (const id of [...sessions.keys()]) if (!open.has(id) && (born.get(id) ?? 0) < seq) finish(id);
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
    requests: () => [...sessions.values()].filter((s) => !s.done).map((s) => s.req),
    answerPick,
    answerSave,
    sync,
    open: () => [...sessions.keys()],
    ended: () => ended.size,
  };
}
