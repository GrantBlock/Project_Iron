// Frag sessions (H6, S3): the session list (GET /frag/sessions, cached), threads (GET /frag/sessions/{id}, cached per
// session), live events (`frag.note.added`, `frag.session.updated`, `frag.delta`, `frag.done`) and what this phone
// writes. One store for the app, started while paired, read by React with useSyncExternalStore.
// Rules (TEST-CONTRACT "H6 test contract"):
// - Note: photos and text go into the outbox as one `note` item (photos upload first, then the note); it shows at
//   once as `pending` and turns into the server's FragItem (`sent`) when the outbox confirms it. Offline it waits.
// - Ask: photos upload through H2 uploads, then POST .../messages (idempotency key); the answer streams as frag.delta
//   (text kept per session) and lands once as an item at frag.done.
// - Last-used session: the thread open now, or the last opened or sent to (kv `frag/last`); none yet = the session
//   with the latest activity once the list is loaded.
import { FragItem, FragThread, type FragSession } from "@hoard/netting-api";
import { forgetUpload, isTransient, uploadFile, type Client, type NotePayload, type Settled, type StreamState } from "@hoard/netting-client";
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
};
export type Thread = { session: FragSession | null; items: FragItem[]; asOf: number; fromCache: boolean; missing: boolean; loaded: boolean };
export type FragData = {
  sessions: FragSession[] | null;
  sessionsAsOf: number | null;
  threads: Record<string, Thread>;
  locals: LocalItem[];
  /** Server ids of items this phone wrote (shown `sent`). */
  sent: Record<string, true>;
  /** Answers streaming now, per session. */
  streams: Record<string, { itemId: string; text: string }>;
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

/** Session activity follows an item that landed in it. */
function touchSession(sessionId: string, at: string) {
  if (!data.sessions) return;
  const s = data.sessions.find((x) => x.id === sessionId);
  if (!s || s.updatedAt >= at) return;
  set({ sessions: upsertSession(data.sessions, { ...s, updatedAt: at }) });
}

// ---- running state ----

type Run = { client: Client; stop: () => void; threadSeq: Record<string, number> };
let run: Run | null = null;

const deviceLabel = () => pairing.get().deviceName ?? "this phone";

function addToThread(item: FragItem) {
  const t = data.threads[item.sessionId];
  if (!t) return;
  set({ threads: { ...data.threads, [item.sessionId]: { ...t, items: mergeItems(t.items, [item]) } } });
  if (!t.fromCache) void run?.client.cache.putJson(threadKey(item.sessionId), { session: t.session, items: mergeItems(t.items, [item]) }).catch(() => undefined);
}

/** A local item became the server's item. */
function confirm(key: string, item: FragItem) {
  set({ locals: data.locals.filter((l) => l.key !== key), sent: { ...data.sent, [item.id]: true } });
  addToThread(item);
  touchSession(item.sessionId, item.createdAt);
}

function onSettled(s: Settled) {
  if (s.item.kind !== "note") return;
  const key = s.item.idempotencyKey;
  if (s.ok) {
    const parsed = FragItem.safeParse(s.result);
    if (parsed.success) confirm(key, parsed.data);
    else set({ locals: data.locals.filter((l) => l.key !== key) });
  } else {
    set({ locals: data.locals.map((l) => (l.key === key ? { ...l, state: "failed" } : l)) });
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
      switch (e.type) {
        case "frag.session.updated":
          if (data.sessions) set({ sessions: upsertSession(data.sessions, e.data) });
          return;
        case "frag.note.added":
          addToThread(e.data);
          touchSession(e.data.sessionId, e.data.createdAt);
          return;
        case "frag.delta": {
          const cur = data.streams[e.data.sessionId];
          const text = cur && cur.itemId === e.data.itemId ? cur.text + e.data.delta : e.data.delta;
          set({ streams: { ...data.streams, [e.data.sessionId]: { itemId: e.data.itemId, text } } });
          return;
        }
        case "frag.done": {
          const streams = { ...data.streams };
          if (streams[e.data.sessionId]?.itemId === e.data.id) delete streams[e.data.sessionId];
          set({ streams });
          addToThread(e.data);
          touchSession(e.data.sessionId, e.data.createdAt);
          return;
        }
        default:
          return;
      }
    },
    {
      onState: (s: StreamState) => {
        // A (re)opened stream may have missed events: re-read what is shown.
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
  data = { ...EMPTY, open: data.open };
  for (const fn of [...listeners]) fn();
}

/** Notes still in the outbox (from before a reload) show as pending again. */
async function restoreQueued(r: Run) {
  const queued = await r.client.outbox.list().catch(() => []);
  if (run !== r) return;
  const have = new Set(data.locals.map((l) => l.key));
  const add: LocalItem[] = [];
  for (const it of queued) {
    if (it.kind !== "note" || have.has(it.idempotencyKey)) continue;
    const p = it.payload as NotePayload;
    add.push({
      key: it.idempotencyKey,
      sessionId: p.sessionId,
      kind: "note",
      body: p.body,
      photos: (p.photos ?? []).map((x) => x.name),
      fromDevice: deviceLabel(),
      createdAt: new Date(it.createdAt).toISOString(),
      state: it.state === "rejected" ? "failed" : "pending",
    });
  }
  if (add.length) set({ locals: [...add, ...data.locals] });
}

function refreshAll() {
  void refreshSessions();
  if (data.open) void loadThread(data.open);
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

/** Load a thread (Netting first, the cache when it does not answer). */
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
    const entry = await r.client.cache.putJson(threadKey(id), { session: t.session, items: t.items }).catch(() => null);
    if (!current()) return;
    set({ threads: { ...data.threads, [id]: { session: t.session, items, asOf: entry?.asOf ?? Date.now(), fromCache: false, missing: false, loaded: true } } });
    if (data.sessions) set({ sessions: upsertSession(data.sessions, t.session) });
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

/** Send from a composer (thread or Home): a Note through the outbox, or an Ask straight to Netting. */
export async function send(sessionId: string, mode: FragMode, text: string, prepared: PreparedPhoto[]): Promise<void> {
  const r = run;
  if (!r) return;
  remember(sessionId);
  const body = text.trim();
  const key = r.client.core.newKey();
  const local: LocalItem = {
    key,
    sessionId,
    kind: mode === "note" ? "note" : "message",
    body,
    photos: prepared.map((p) => p.input.name),
    fromDevice: deviceLabel(),
    createdAt: new Date().toISOString(),
    state: "pending",
  };
  set({ locals: [...data.locals, local] });
  const fail = () => run === r && set({ locals: data.locals.map((l) => (l.key === key ? { ...l, state: "failed" } : l)) });
  try {
    const photos = prepared.map((p) => p.input);
    if (mode === "note") {
      await r.client.outbox.enqueue("note", { sessionId, body, photos }, { idempotencyKey: key });
      return;
    }
    const uploadIds: string[] = [];
    for (const [i, p] of photos.entries()) uploadIds.push((await uploadFile(r.client, p, { key: `${key}:p${i}` })).uploadId);
    const item = await r.client.request({
      method: "POST",
      path: `/frag/sessions/${encodeURIComponent(sessionId)}/messages`,
      body: { body, uploadIds },
      idempotencyKey: key,
      schema: FragItem,
    });
    for (let i = 0; i < photos.length; i++) void forgetUpload(r.client.storage, `${key}:p${i}`).catch(() => undefined);
    if (run === r) confirm(key, item);
  } catch {
    fail();
  }
}
