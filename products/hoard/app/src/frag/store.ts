// Frag sessions (H6, S3): the session list (GET /frag/sessions, cached), threads (GET /frag/sessions/{id}, cached per
// session), live events (`frag.note.added`, `frag.session.updated`, `frag.delta`, `frag.done`) and what this phone
// writes. One store for the app, started while paired, read by React with useSyncExternalStore.
// Rules (TEST-CONTRACT "H6 test contract"):
// - Note: photos and text go into the outbox as one `note` item (photos upload first, then the note); it shows at
//   once as `pending` and turns into the server's FragItem (`sent`) when the outbox confirms it. Offline it waits.
// - Ask: photos upload through H2 uploads, then POST .../messages (idempotency key); the answer streams as frag.delta
//   (text kept per answer item id, so two answers in one session never mix) and lands once as an item.
// - A stream ends at `frag.done`, or when a re-read of its thread (every SSE (re)open) already holds the answer: the
//   server's item replaces the partial text, so a lost `frag.done` never leaves a stuck or doubled answer (review r1).
// - A failed note (refused by Netting) or Ask shows why, with Retry and Remove (review r1 nits).
// - Last-used session: the thread open now, or the last opened or sent to (kv `frag/last`); none yet = the session
//   with the latest activity once the list is loaded.
import { FragItem, FragThread, type FragSession, type SseEvent } from "@hoard/netting-api";
import { forgetUpload, isTransient, uploadFile, type Client, type NotePayload, type Settled, type StreamState, type UploadInput } from "@hoard/netting-client";
import { appStorage, getClient } from "../client";
import { session as pairing } from "../pairing/session";
import type { PreparedPhoto } from "./photos";

export type FragMode = "ask" | "note";
export const K_LAST = "frag/last";
export const K_SESSIONS = "sessions";
export const threadKey = (id: string) => `frag/thread/${id}`;

/** An item this phone wrote that the server has not confirmed yet. */
export type LocalItem = {
  key: string;
  sessionId: string;
  kind: "note" | "message";
  body: string;
  photos: string[];
  fromDevice: string;
  createdAt: string;
  state: "pending" | "failed";
  /** Why it was not sent (failed only). */
  error?: string;
};
/** An answer streaming now: its session and the text so far. Keyed by the answer's item id. */
export type Stream = { sessionId: string; text: string };
export type Thread = { session: FragSession | null; items: FragItem[]; asOf: number; fromCache: boolean; missing: boolean; loaded: boolean };
export type FragData = {
  sessions: FragSession[] | null;
  sessionsAsOf: number | null;
  threads: Record<string, Thread>;
  locals: LocalItem[];
  /** Server ids of items this phone wrote (shown `sent`). */
  sent: Record<string, true>;
  /** Answers streaming now, by answer item id. */
  streams: Record<string, Stream>;
  lastUsed: string | null;
  open: string | null;
  mode: FragMode;
};

const EMPTY: FragData = { sessions: null, sessionsAsOf: null, threads: {}, locals: [], sent: {}, streams: {}, lastUsed: null, open: null, mode: "ask" };
let data: FragData = EMPTY;
const listeners = new Set<() => void>();
function set(patch: Partial<FragData>) {
  data = { ...data, ...patch };
  for (const fn of [...listeners]) fn();
}

export const fragStore = {
  get: () => data,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

/** The session the composers send to: the last used one, else the one with the latest activity (null before load). */
export function targetSession(d: FragData = data): string | null {
  if (d.lastUsed && (d.sessions === null || d.sessions.some((s) => s.id === d.lastUsed))) return d.lastUsed;
  return d.sessions?.[0]?.id ?? null;
}

export function sessionTitle(id: string | null, d: FragData = data): string | null {
  if (!id) return null;
  return d.sessions?.find((s) => s.id === id)?.title ?? d.threads[id]?.session?.title ?? null;
}

// ---- pure helpers (unit-tested) ----

export const byActivity = (list: FragSession[]) => [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export const byTime = (list: FragItem[]) => [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** Put `s` into the list (same id replaced) and re-sort by latest activity. */
export function upsertSession(list: FragSession[], s: FragSession): FragSession[] {
  return byActivity([...list.filter((x) => x.id !== s.id), s]);
}

/** Add items to a thread once each (same id: the newer copy wins), oldest first. */
export function mergeItems(items: FragItem[], add: FragItem[]): FragItem[] {
  const m = new Map(items.map((i) => [i.id, i]));
  for (const i of add) m.set(i.id, i);
  return byTime([...m.values()]);
}

/** Append a delta to its answer's stream (a new item id starts a new stream). */
export function applyDelta(streams: Record<string, Stream>, d: { sessionId: string; itemId: string; delta: string }): Record<string, Stream> {
  return { ...streams, [d.itemId]: { sessionId: d.sessionId, text: (streams[d.itemId]?.text ?? "") + d.delta } };
}

/** Drop the streams whose answer is now a real item (frag.done, or a re-read thread that holds it). */
export function finishStreams(streams: Record<string, Stream>, itemIds: Iterable<string>): Record<string, Stream> {
  let out = streams;
  for (const id of itemIds) {
    if (!(id in out)) continue;
    if (out === streams) out = { ...streams };
    delete out[id];
  }
  return out;
}

/** The streams of one session, oldest first. */
export const streamsOf = (streams: Record<string, Stream>, sessionId: string) =>
  Object.entries(streams)
    .filter(([, x]) => x.sessionId === sessionId)
    .map(([itemId, x]) => ({ itemId, text: x.text }));

function touched(sessions: FragSession[] | null, sessionId: string, at: string): FragSession[] | null {
  const s = sessions?.find((x) => x.id === sessionId);
  if (!sessions || !s || s.updatedAt >= at) return sessions;
  return upsertSession(sessions, { ...s, updatedAt: at });
}

function withItem(d: FragData, item: FragItem): Partial<FragData> {
  const t = d.threads[item.sessionId];
  return {
    threads: t ? { ...d.threads, [item.sessionId]: { ...t, items: mergeItems(t.items, [item]) } } : d.threads,
    sessions: touched(d.sessions, item.sessionId, item.createdAt),
  };
}

/** What one Frag event changes (pure; unit-tested). */
export function reduceEvent(d: FragData, e: SseEvent): Partial<FragData> | null {
  switch (e.type) {
    case "frag.session.updated":
      return d.sessions ? { sessions: upsertSession(d.sessions, e.data) } : null;
    case "frag.note.added": {
      const patch = withItem(d, e.data);
      // This phone's own pending note, back over SSE before the outbox confirmed it: show it once.
      const mine = d.locals.find((l) => l.kind === "note" && l.state === "pending" && l.sessionId === e.data.sessionId && l.body === e.data.body && l.photos.length === e.data.attachments.length);
      if (mine) return { ...patch, locals: d.locals.filter((l) => l !== mine), sent: { ...d.sent, [e.data.id]: true } };
      return patch;
    }
    case "frag.delta":
      return { streams: applyDelta(d.streams, e.data) };
    case "frag.done":
      return { ...withItem(d, e.data), streams: finishStreams(d.streams, [e.data.id]) };
    default:
      return null;
  }
}

// ---- running state ----

type Run = { client: Client; stop: () => void; threadSeq: Record<string, number> };
let run: Run | null = null;
/** Photos of Asks that failed (memory only), for Retry. */
const askPhotos = new Map<string, UploadInput[]>();

const deviceLabel = () => pairing.get().deviceName ?? "this phone";

function cacheThread(sessionId: string) {
  const t = data.threads[sessionId];
  if (!t || t.fromCache || !t.loaded || !run) return;
  void run.client.cache.putJson(threadKey(sessionId), { session: t.session, items: t.items }).catch(() => undefined);
}

/** A local item became the server's item. */
function confirm(key: string, item: FragItem) {
  set({ locals: data.locals.filter((l) => l.key !== key), sent: { ...data.sent, [item.id]: true }, ...withItem(data, item) });
  cacheThread(item.sessionId);
}

const failLocal = (key: string, error: string) => set({ locals: data.locals.map((l) => (l.key === key ? { ...l, state: "failed", error } : l)) });

export function noteRefusal(code: string, photos: number): string {
  return `Not sent: Netting refused ${photos ? "this note or one of its photos" : "this note"} (${code}). Nothing was posted.`;
}

function onSettled(s: Settled) {
  if (s.item.kind !== "note") return;
  const key = s.item.idempotencyKey;
  if (s.ok) {
    const parsed = FragItem.safeParse(s.result);
    if (parsed.success) confirm(key, parsed.data);
    else set({ locals: data.locals.filter((l) => l.key !== key) });
  } else {
    failLocal(key, noteRefusal(s.rejected.code, (s.item.payload as NotePayload).photos?.length ?? 0));
  }
}

/** Start loading and listening with `client` (default: the app's client). Returns the stop function. */
export function startFrag(client: Client = getClient()): () => void {
  stopFrag();
  const r: Run = { client, stop: () => undefined, threadSeq: {} };
  run = r;
  const offEvents = client.events.subscribe(
    (e) => {
      if (run !== r) return;
      const patch = reduceEvent(data, e);
      if (!patch) return;
      set(patch);
      if (e.type === "frag.note.added" || e.type === "frag.done") cacheThread(e.data.sessionId);
    },
    {
      onState: (s: StreamState) => {
        // A (re)opened stream may have missed events (frag.done included): re-read what is shown, and every
        // session with an answer still streaming, so the server's answer replaces a partial one.
        if (s === "open" && run === r) refreshAll();
      },
    },
  );
  const offSettled = client.outbox.onSettled((s) => run === r && onSettled(s));
  r.stop = () => {
    offEvents();
    offSettled();
  };
  void (async () => {
    const last = await appStorage().get(K_LAST).catch(() => undefined);
    if (run !== r) return;
    if (typeof last === "string" && !data.lastUsed) set({ lastUsed: last });
    await restoreQueued(r);
  })();
  void refreshSessions();
  // A thread opened before the store started (child effects run first) loads now.
  if (data.open) void loadThread(data.open);
  return stopFrag;
}

export function stopFrag() {
  if (!run) return;
  const r = run;
  run = null;
  r.stop();
  askPhotos.clear();
  data = { ...EMPTY, open: data.open };
  for (const fn of [...listeners]) fn();
}

/** Notes still in the outbox (from before a reload) show as pending (or failed) again. */
async function restoreQueued(r: Run) {
  const queued = await r.client.outbox.list().catch(() => []);
  if (run !== r) return;
  const have = new Set(data.locals.map((l) => l.key));
  const add: LocalItem[] = [];
  for (const it of queued) {
    if (it.kind !== "note" || have.has(it.idempotencyKey)) continue;
    const p = it.payload as NotePayload;
    const photos = p.photos ?? [];
    add.push({
      key: it.idempotencyKey,
      sessionId: p.sessionId,
      kind: "note",
      body: p.body,
      photos: photos.map((x) => x.name),
      fromDevice: deviceLabel(),
      createdAt: new Date(it.createdAt).toISOString(),
      state: it.state === "rejected" ? "failed" : "pending",
      ...(it.state === "rejected" ? { error: noteRefusal(it.rejected?.code ?? "refused", photos.length) } : {}),
    });
  }
  if (add.length) set({ locals: [...add, ...data.locals] });
}

function refreshAll() {
  void refreshSessions();
  const ids = new Set(Object.values(data.streams).map((x) => x.sessionId));
  if (data.open) ids.add(data.open);
  for (const id of ids) void loadThread(id);
}

/** Re-read the session list (the cached copy when Netting does not answer). */
export async function refreshSessions(): Promise<void> {
  const r = run;
  if (!r) return;
  try {
    const res = await r.client.sessions();
    if (run !== r) return;
    if (res.fromCache && data.sessions !== null) return; // never replace a list already shown with an older copy
    set({ sessions: byActivity(res.data.items), sessionsAsOf: res.asOf });
  } catch {
    // nothing cached and Netting not answering: the list stays as it is
  }
}

/** Load a thread (Netting first, the cache when it does not answer). Answers it holds end their streams. */
export async function loadThread(id: string): Promise<void> {
  const r = run;
  if (!r) return;
  const seq = (r.threadSeq[id] = (r.threadSeq[id] ?? 0) + 1);
  const current = () => run === r && r.threadSeq[id] === seq;
  const prev = data.threads[id];
  try {
    const t = await r.client.request({ path: `/frag/sessions/${encodeURIComponent(id)}`, schema: FragThread, retries: 1 });
    if (!current()) return;
    const items = mergeItems(data.threads[id]?.items ?? [], t.items);
    set({
      threads: { ...data.threads, [id]: { session: t.session, items, asOf: Date.now(), fromCache: false, missing: false, loaded: true } },
      streams: finishStreams(data.streams, t.items.map((i) => i.id)),
      ...(data.sessions ? { sessions: upsertSession(data.sessions, t.session) } : {}),
    });
    cacheThread(id);
  } catch (e) {
    if (!current()) return;
    if (isTransient(e)) {
      const cached = await r.client.cache.getJson<{ session: FragSession | null; items: FragItem[] }>(threadKey(id)).catch(() => undefined);
      if (!current()) return;
      if (cached && !prev?.loaded) {
        set({ threads: { ...data.threads, [id]: { session: cached.data.session, items: byTime(cached.data.items), asOf: cached.asOf, fromCache: true, missing: false, loaded: true } } });
      } else if (!cached && !prev) {
        set({ threads: { ...data.threads, [id]: { session: null, items: [], asOf: Date.now(), fromCache: true, missing: false, loaded: false } } });
      }
      return;
    }
    const status = (e as { status?: number }).status;
    if (status === 404) set({ threads: { ...data.threads, [id]: { session: null, items: [], asOf: Date.now(), fromCache: false, missing: true, loaded: true } } });
  }
}

function remember(id: string) {
  if (data.lastUsed !== id) set({ lastUsed: id });
  void appStorage().set(K_LAST, id).catch(() => undefined);
}

/** The thread opened: it becomes the last used session, and loads. */
export function openThread(id: string) {
  set({ open: id });
  remember(id);
  void loadThread(id);
}

export function closeThread(id: string) {
  if (data.open === id) set({ open: null });
}

export const setMode = (mode: FragMode) => set({ mode });

/** Netting answers again: send what waited and confirm what is shown. */
export function hostBack() {
  const r = run;
  if (!r) return;
  void r.client.outbox.flush().catch(() => undefined);
  refreshAll();
}

const codeOf = (e: unknown) => String((e as { code?: unknown } | null)?.code ?? "error");

/** Ask: photos up first, then the message; the answer streams over SSE. */
async function sendAsk(r: Run, local: LocalItem, photos: UploadInput[]) {
  const { key, sessionId, body } = local;
  const uploadIds: string[] = [];
  try {
    for (const [i, p] of photos.entries()) uploadIds.push((await uploadFile(r.client, p, { key: `${key}:p${i}` })).uploadId);
  } catch {
    if (run !== r) return;
    askPhotos.set(key, photos);
    failLocal(key, "Not sent: a photo could not be uploaded. Nothing was posted.");
    return;
  }
  try {
    const item = await r.client.request({
      method: "POST",
      path: `/frag/sessions/${encodeURIComponent(sessionId)}/messages`,
      body: { body, uploadIds },
      idempotencyKey: key,
      schema: FragItem,
    });
    for (let i = 0; i < photos.length; i++) void forgetUpload(r.client.storage, `${key}:p${i}`).catch(() => undefined);
    if (run === r) confirm(key, item);
  } catch (e) {
    if (run !== r) return;
    askPhotos.set(key, photos);
    failLocal(key, isTransient(e) ? "Not sent: Netting did not answer." : `Not sent: Netting refused the message (${codeOf(e)}).`);
  }
}

/** Send from a composer (thread or Home): a Note through the outbox, or an Ask straight to Netting. */
export async function send(sessionId: string, mode: FragMode, text: string, prepared: PreparedPhoto[]): Promise<void> {
  const r = run;
  if (!r) return;
  remember(sessionId);
  const photos = prepared.map((p) => p.input);
  const local: LocalItem = {
    key: r.client.core.newKey(),
    sessionId,
    kind: mode === "note" ? "note" : "message",
    body: text.trim(),
    photos: photos.map((p) => p.name),
    fromDevice: deviceLabel(),
    createdAt: new Date().toISOString(),
    state: "pending",
  };
  set({ locals: [...data.locals, local] });
  await dispatch(r, local, photos);
}

async function dispatch(r: Run, local: LocalItem, photos: UploadInput[]) {
  if (local.kind === "message") return sendAsk(r, local, photos);
  try {
    await r.client.outbox.enqueue("note", { sessionId: local.sessionId, body: local.body, photos }, { idempotencyKey: local.key });
  } catch {
    if (run === r) failLocal(local.key, "Not sent: this phone could not save the note.");
  }
}

/** The photos of a failed item, and remove it from wherever it waits (the outbox for notes). */
async function takeFailed(r: Run, l: LocalItem): Promise<UploadInput[] | null> {
  if (l.kind === "message") {
    const photos = askPhotos.get(l.key) ?? [];
    askPhotos.delete(l.key);
    return photos;
  }
  const queued = (await r.client.outbox.list().catch(() => [])).find((it) => it.idempotencyKey === l.key);
  if (!queued) return l.photos.length ? null : [];
  await r.client.outbox.discard(queued.id).catch(() => false);
  return (queued.payload as NotePayload).photos ?? [];
}

/** Send a failed note or Ask again (a new idempotency key: the old one may be tied to a refused upload). */
export async function retry(key: string): Promise<void> {
  const r = run;
  const l = data.locals.find((x) => x.key === key && x.state === "failed");
  if (!r || !l) return;
  const photos = await takeFailed(r, l);
  if (run !== r) return;
  if (photos === null) return failLocal(key, "Not sent: its photos are no longer on this phone. Remove it and add them again.");
  const next: LocalItem = { ...l, key: r.client.core.newKey(), state: "pending", error: undefined, createdAt: new Date().toISOString() };
  set({ locals: [...data.locals.filter((x) => x.key !== key), next] });
  await dispatch(r, next, photos);
}

/** Remove a failed note or Ask (nothing was posted). */
export async function removeFailed(key: string): Promise<void> {
  const r = run;
  const l = data.locals.find((x) => x.key === key && x.state === "failed");
  if (!r || !l) return;
  await takeFailed(r, l);
  if (run === r) set({ locals: data.locals.filter((x) => x.key !== key) });
}
