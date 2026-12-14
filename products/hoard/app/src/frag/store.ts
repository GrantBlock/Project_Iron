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
// H11 (TEST-CONTRACT "H11 test contract"): a Note can carry one recorded clip. It is uploaded with the note (outbox
// `note`, after the photos), and once the note is stored the outbox queues `POST /transcribe { path }` (kind
// `transcribe`, its own idempotency key). The transcript shows under the audio when `transcript.done` for that path
// arrives: the text is read from the Jolt file at `transcriptPath` (GET /jolt/shared for the id, then the file).
import { FileEntry, FragItem, FragThread, Page, type FragSession, type SseEvent } from "@hoard/netting-api";
import {
  forgetUpload, isTransient, job as getJob, uploadFile, uploadPath, type Client, type NotePayload, type Settled, type StreamState, type TranscribePayload, type UploadInput,
} from "@hoard/netting-client";
import { appStorage, getClient } from "../client";
import { session as pairing } from "../pairing/session";
import type { PreparedPhoto } from "./photos";
import type { Clip } from "./recorder";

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
  /** H11: the recorded clip, played from the phone's copy while the note waits. */
  audio?: { name: string; url: string | null };
};
/** H11: a clip's transcription, by the clip's path. `queued`: still in the outbox; `running`: Netting has the job. */
export type Transcript = { state: "queued" | "running" | "done" | "failed"; jobId?: string; text?: string };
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
  /** H11: true from Record until Stop. */
  recording: boolean;
  /** H11: transcriptions this phone knows about, by clip path. */
  transcripts: Record<string, Transcript>;
  /** H11: playable `blob:` URLs of audio attachments, by upload id (the phone's copy, or fetched with the token). */
  audioUrls: Record<string, string>;
};

const EMPTY: FragData = {
  sessions: null, sessionsAsOf: null, threads: {}, locals: [], sent: {}, streams: {}, lastUsed: null, open: null, mode: "ask", recording: false, transcripts: {}, audioUrls: {},
};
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
      const mine = d.locals.find((l) => l.kind === "note" && l.state === "pending" && l.sessionId === e.data.sessionId && l.body === e.data.body && l.photos.length + (l.audio ? 1 : 0) === e.data.attachments.length);
      if (mine) return { ...patch, locals: d.locals.filter((l) => l !== mine), sent: { ...d.sent, [e.data.id]: true }, ...keepAudio(d, mine, e.data) };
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

/** H11: audio attachments are those with an audio mime type. */
export const isAudio = (a: { mime: string }) => /^audio\//i.test(a.mime);
/** H11: the path Netting core gives an attachment (`/Frag/uploads/<id>/<name>`, A). */
export const attachmentPath = (a: { id: string; name: string }) => uploadPath(a.id, a.name);

/** A local note became `item`: its clip keeps playing from the phone's copy (no second download). */
function keepAudio(d: FragData, l: LocalItem, item: FragItem): Partial<FragData> {
  const att = item.attachments.find(isAudio);
  if (!l.audio?.url || !att || d.audioUrls[att.id]) return {};
  return { audioUrls: { ...d.audioUrls, [att.id]: l.audio.url } };
}

/** What one transcription answer changes (pure; unit-tested): a later state never goes back to an earlier one. */
const RANK: Record<Transcript["state"], number> = { queued: 0, running: 1, failed: 2, done: 3 };
export function withTranscript(map: Record<string, Transcript>, path: string, t: Transcript): Record<string, Transcript> {
  const cur = map[path];
  if (cur && RANK[cur.state] > RANK[t.state]) return cur.jobId || !t.jobId ? map : { ...map, [path]: { ...cur, jobId: t.jobId } };
  return { ...map, [path]: { ...cur, ...t } };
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
  const l = data.locals.find((x) => x.key === key);
  set({ locals: data.locals.filter((x) => x.key !== key), sent: { ...data.sent, [item.id]: true }, ...withItem(data, item), ...(l ? keepAudio(data, l, item) : {}) });
  cacheThread(item.sessionId);
}

const failLocal = (key: string, error: string) => set({ locals: data.locals.map((l) => (l.key === key ? { ...l, state: "failed", error } : l)) });

export function noteRefusal(code: string, photos: number): string {
  return `Not sent: Netting refused ${photos ? "this note or one of its photos" : "this note"} (${code}). Nothing was posted.`;
}

function onSettled(s: Settled) {
  if (s.item.kind === "transcribe") {
    const path = (s.item.payload as TranscribePayload).path;
    const jobId = s.ok ? (s.result as { jobId?: string } | null)?.jobId : undefined;
    set({ transcripts: withTranscript(data.transcripts, path, s.ok ? { state: "running", jobId } : { state: "failed" }) });
    return;
  }
  if (s.item.kind !== "note") return;
  const key = s.item.idempotencyKey;
  if (s.ok) {
    const parsed = FragItem.safeParse(s.result);
    if (parsed.success) {
      // Its clips now wait for their transcription (queued by the outbox right after the note).
      if ((s.item.payload as NotePayload).transcribe?.length) {
        let t = data.transcripts;
        for (const a of parsed.data.attachments.filter(isAudio)) t = withTranscript(t, attachmentPath(a), { state: "queued" });
        set({ transcripts: t });
      }
      confirm(key, parsed.data);
    } else set({ locals: data.locals.filter((l) => l.key !== key) });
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
      if (e.type === "transcript.done") return void onTranscriptDone(r, e.data.path, e.data.transcriptPath);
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
  for (const url of Object.values(data.audioUrls)) URL.revokeObjectURL?.(url);
  for (const l of data.locals) if (l.audio?.url) URL.revokeObjectURL?.(l.audio.url);
  audioLoads.clear();
  data = { ...EMPTY, open: data.open, recording: data.recording };
  for (const fn of [...listeners]) fn();
}

/** Notes still in the outbox (from before a reload) show as pending (or failed) again. */
async function restoreQueued(r: Run) {
  const queued = await r.client.outbox.list().catch(() => []);
  if (run !== r) return;
  const have = new Set(data.locals.map((l) => l.key));
  const add: LocalItem[] = [];
  let transcripts = data.transcripts;
  for (const it of queued) {
    if (it.kind === "transcribe") {
      transcripts = withTranscript(transcripts, (it.payload as TranscribePayload).path, it.state === "rejected" ? { state: "failed" } : { state: "queued" });
      continue;
    }
    if (it.kind !== "note" || have.has(it.idempotencyKey)) continue;
    const p = it.payload as NotePayload;
    const clipAt = new Set(p.transcribe ?? []);
    const all = p.photos ?? [];
    const photos = all.filter((_, i) => !clipAt.has(i));
    const clip = all.find((_, i) => clipAt.has(i));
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
      ...(clip ? { audio: { name: clip.name, url: blobUrl(clip.data, clip.mime) } } : {}),
    });
  }
  if (add.length || transcripts !== data.transcripts) set({ locals: [...add, ...data.locals], transcripts });
}

function refreshAll() {
  void refreshSessions();
  void pollJobs();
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

/** Send from a composer (thread or Home): a Note through the outbox, or an Ask straight to Netting. H11: `audio` (Note
 *  only) goes up after the photos and is transcribed once the note is stored. */
export async function send(sessionId: string, mode: FragMode, text: string, prepared: PreparedPhoto[], audio?: Clip): Promise<void> {
  const r = run;
  if (!r) {
    if (audio?.url) URL.revokeObjectURL(audio.url);
    return;
  }
  remember(sessionId);
  const photos = prepared.map((p) => p.input);
  const clip = mode === "note" && audio ? audio : undefined;
  const local: LocalItem = {
    key: r.client.core.newKey(),
    sessionId,
    kind: mode === "note" ? "note" : "message",
    body: text.trim(),
    photos: photos.map((p) => p.name),
    fromDevice: deviceLabel(),
    createdAt: new Date().toISOString(),
    state: "pending",
    ...(clip ? { audio: { name: clip.name, url: clip.url } } : {}),
  };
  set({ locals: [...data.locals, local] });
  await dispatch(r, local, clip ? [...photos, { name: clip.name, mime: clip.mime, data: clip.data }] : photos, clip ? [photos.length] : undefined);
}

async function dispatch(r: Run, local: LocalItem, photos: UploadInput[], transcribe?: number[]) {
  if (local.kind === "message") return sendAsk(r, local, photos);
  try {
    await r.client.outbox.enqueue("note", { sessionId: local.sessionId, body: local.body, photos, ...(transcribe?.length ? { transcribe } : {}) }, { idempotencyKey: local.key });
  } catch {
    if (run === r) failLocal(local.key, "Not sent: this phone could not save the note.");
  }
}

/** The photos of a failed item, and remove it from wherever it waits (the outbox for notes). */
async function takeFailed(r: Run, l: LocalItem): Promise<{ photos: UploadInput[]; transcribe?: number[] } | null> {
  if (l.kind === "message") {
    const photos = askPhotos.get(l.key) ?? [];
    askPhotos.delete(l.key);
    return { photos };
  }
  const queued = (await r.client.outbox.list().catch(() => [])).find((it) => it.idempotencyKey === l.key);
  if (!queued) return l.photos.length || l.audio ? null : { photos: [] };
  await r.client.outbox.discard(queued.id).catch(() => false);
  const p = queued.payload as NotePayload;
  return { photos: p.photos ?? [], transcribe: p.transcribe };
}

/** Send a failed note or Ask again (a new idempotency key: the old one may be tied to a refused upload). */
export async function retry(key: string): Promise<void> {
  const r = run;
  const l = data.locals.find((x) => x.key === key && x.state === "failed");
  if (!r || !l) return;
  const taken = await takeFailed(r, l);
  if (run !== r) return;
  if (taken === null) return failLocal(key, "Not sent: its photos or recording are no longer on this phone. Remove it and add them again.");
  const next: LocalItem = { ...l, key: r.client.core.newKey(), state: "pending", error: undefined, createdAt: new Date().toISOString() };
  set({ locals: [...data.locals.filter((x) => x.key !== key), next] });
  await dispatch(r, next, taken.photos, taken.transcribe);
}

/** Remove a failed note or Ask (nothing was posted). */
export async function removeFailed(key: string): Promise<void> {
  const r = run;
  const l = data.locals.find((x) => x.key === key && x.state === "failed");
  if (!r || !l) return;
  await takeFailed(r, l);
  if (run !== r) return;
  if (l.audio?.url) URL.revokeObjectURL(l.audio.url);
  set({ locals: data.locals.filter((x) => x.key !== key) });
}

export const setRecording = (on: boolean) => {
  if (data.recording !== on) set({ recording: on });
};

// ---- H11: audio and transcripts ----

function blobUrl(bytes: Uint8Array, mime: string): string | null {
  try {
    return typeof URL.createObjectURL === "function" ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime })) : null;
  } catch {
    return null;
  }
}

const audioLoads = new Set<string>();

/** Fetch an audio attachment's bytes (GET /uploads/{id}, the token in the header only) into a `blob:` URL. */
export async function loadAudio(a: { id: string; mime: string }): Promise<void> {
  const r = run;
  if (!r || data.audioUrls[a.id] || audioLoads.has(a.id)) return;
  audioLoads.add(a.id);
  try {
    const bytes = await r.client.request<Uint8Array>({ path: `/uploads/${encodeURIComponent(a.id)}`, as: "bytes" });
    if (run !== r) return;
    const url = blobUrl(bytes, a.mime);
    if (url) set({ audioUrls: { ...data.audioUrls, [a.id]: url } });
  } catch {
    // not playable yet (offline, or Netting does not have it); a later render tries again
  } finally {
    audioLoads.delete(a.id);
  }
}

/** Is `path` a clip this phone knows (its own job, or an audio attachment in a loaded thread)? */
function knownClip(path: string): boolean {
  if (data.transcripts[path]) return true;
  return Object.values(data.threads).some((t) => t.items.some((i) => i.attachments.some((a) => isAudio(a) && attachmentPath(a) === path)));
}

/** The transcript text of the Jolt file at `transcriptPath`: its id from the folder listing, then the file. */
async function readTranscript(c: Client, transcriptPath: string): Promise<string> {
  const folder = transcriptPath.slice(0, transcriptPath.lastIndexOf("/")) || "/";
  let cursor: string | null = null;
  for (let n = 0; n < 10; n++) {
    const q = new URLSearchParams({ path: folder, limit: "200" });
    if (cursor) q.set("cursor", cursor);
    const page: { items: FileEntry[]; nextCursor: string | null } = await c.request({ path: `/jolt/shared?${q.toString()}`, schema: Page(FileEntry) });
    const hit = page.items.find((f) => f.path === transcriptPath && f.kind === "file");
    if (hit) return c.request<string>({ path: `/jolt/files/${encodeURIComponent(hit.id)}`, as: "text" });
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  throw new Error("transcript file not found");
}

const transcriptLoads = new Set<string>();

async function onTranscriptDone(r: Run, path: string, transcriptPath: string) {
  if (run !== r || !knownClip(path) || data.transcripts[path]?.state === "done" || transcriptLoads.has(path)) return;
  transcriptLoads.add(path);
  try {
    const text = await readTranscript(r.client, transcriptPath);
    if (run === r) set({ transcripts: withTranscript(data.transcripts, path, { state: "done", text }) });
  } catch {
    // the file is not readable yet; the next stream (re)open polls the job again
  } finally {
    transcriptLoads.delete(path);
  }
}

/** A missed `transcript.done` (the stream was down): ask Netting about every job still running. */
async function pollJobs() {
  const r = run;
  if (!r) return;
  for (const [path, t] of Object.entries(data.transcripts)) {
    if (t.state !== "running" || !t.jobId) continue;
    try {
      const j = await getJob(r.client, t.jobId);
      if (run !== r) return;
      if (j.state === "done" && j.transcriptPath) void onTranscriptDone(r, path, j.transcriptPath);
      else if (j.state === "failed") set({ transcripts: withTranscript(data.transcripts, path, { state: "failed" }) });
    } catch {
      // try again on the next (re)open
    }
  }
}
