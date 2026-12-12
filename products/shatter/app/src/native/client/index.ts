// T2: the Connected PC's client of the Shatter host server (src/native/host/server.ts): REST + Server-Sent Events
// over `fetch` (Node's in the main process; passed in for the tests). Every answer is zod-checked.
import { z } from "zod";
import { ClipPreviewSchema, ClipSchema, PeerRequestSchema, type Clip, type ClipEvent, type ClipPreview, type NewClip, type PeerReply, type PeerRequest } from "../clip";
import { ShortcutsSchema, type Shortcut } from "../shortcut";
import { SavedChatsSchema, type SavedChat } from "../savedChat";
import { SummarySchema, type NewSummary, type Summary, type SummaryEvent } from "../summary";
import { check, SessionSchema, type NewSession, type Session, type SessionEvent, type SessionPatch } from "../session";

export type { SessionEvent } from "../session";
export type { ClipEvent } from "../clip";
export type { SummaryEvent } from "../summary";
/** T5: a peer request from the host for this PC (only with `pc`). */
export type PeerRequestEvent = { type: "peer-request"; request: PeerRequest };
/** Everything /events delivers (T4 adds clip-added; T5 clip-removed and peer-request). */
export type HostEvent = SessionEvent | ClipEvent | PeerRequestEvent | SummaryEvent;
/** T5: a clip pulled from another PC through the host. */
export type PulledClip = { clip: ClipPreview; text: string | null; files: { name: string; data: Uint8Array }[] };
/** A listener of host events (bivariant, so a listener of SessionEvent only is accepted too). */
export type HostListener = { bivarianceHack(e: HostEvent): void }["bivarianceHack"];

export const KEY_HEADER = "x-shatter-key";

/** base64 → bytes (Node's Buffer in main; atob elsewhere). */
function fromBase64(b64: string): Uint8Array {
  const B = (globalThis as { Buffer?: { from(s: string, e: string): Uint8Array } }).Buffer;
  if (B) return new Uint8Array(B.from(b64, "base64"));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A non-2xx answer from the host. */
export class ShatterHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ShatterHttpError";
  }
}

export interface ShatterClient {
  list(): Promise<Session[]>;
  get(id: string): Promise<Session | null>;
  create(input: NewSession): Promise<Session>;
  update(id: string, patch: SessionPatch): Promise<Session>;
  remove(id: string): Promise<void>;
  exportZip(id: string): Promise<Uint8Array>;
  /** Resolves once /events answered 200, with a function that closes the stream. `onEnd` runs when the stream
   *  ends on its own (the host closed or the network dropped), not after the returned function closes it. */
  subscribe(onEvent: HostListener, onEnd?: () => void): Promise<() => void>;
  /** T4: store a communal clip on the host (it is pushed to every PC as clip-added). */
  addClip(sessionId: string, clip: NewClip): Promise<Clip>;
  /** T4: the session's communal clips, oldest first. */
  listClips(sessionId: string): Promise<Clip[]>;
  /** T4: one file of a stored clip. */
  clipFile(sessionId: string, clipId: string, name: string): Promise<Uint8Array>;
  /** T5 (Unpin): remove a communal clip (pushed to every PC as clip-removed). */
  removeClip(sessionId: string, clipId: string): Promise<void>;
  /** T5: the connected PCs' names, sorted. */
  peers(): Promise<string[]>;
  /** T5: a connected PC's recent local clips of the session (previews, newest first). */
  peerClips(sessionId: string, pc: string): Promise<ClipPreview[]>;
  /** T5: one of a connected PC's local clips, through the host. */
  pull(sessionId: string, pc: string, clipId: string): Promise<PulledClip>;
  /** T5: this PC's answer to a peer request. */
  peerReply(requestId: string, reply: PeerReply): Promise<void>;
  /** T6: store a summary on the host (pushed to every PC as summary-added). */
  addSummary(sessionId: string, summary: NewSummary): Promise<Summary>;
  /** T6: the session's summaries, oldest first. */
  listSummaries(sessionId: string): Promise<Summary[]>;
  /** T6: one summary's Markdown body. */
  summaryBody(sessionId: string, summaryId: string): Promise<string>;
  /** T7: the session's shortcuts (shortcuts.json on the host), in saved order. */
  getShortcuts(sessionId: string): Promise<Shortcut[]>;
  /** T7: replace the session's shortcuts; resolves with what the host saved. */
  saveShortcuts(sessionId: string, list: Shortcut[]): Promise<Shortcut[]>;
  /** T10: the session's saved chats (saved-chats.json on the host); checked again here (chatRef included). */
  getSavedChats(sessionId: string): Promise<SavedChat[]>;
  saveSavedChats(sessionId: string, list: SavedChat[]): Promise<SavedChat[]>;
}

export interface ClientOptions {
  baseUrl: string;
  password: string;
  /** T5: this PC's node name; with it, subscribe() makes this PC a connected peer. */
  pc?: string;
  fetch?: typeof fetch;
}

const STATUS_TEXT: Record<number, string> = {
  401: "The Shatter host refused the access password. Check it in Settings → This computer.",
  404: "The Shatter host has no such session.",
  413: "The clip is too large for the Shatter host.",
};

async function failure(res: Response): Promise<ShatterHttpError> {
  let detail = "";
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body?.error === "string") detail = body.error;
  } catch {
    /* no JSON body */
  }
  return new ShatterHttpError(res.status, STATUS_TEXT[res.status] ?? (detail || `The Shatter host answered ${res.status}.`));
}

/** Parse SSE text blocks ("event: x\ndata: y\n\n") into SessionEvents; returns what is left over. */
export function parseSse(buffer: string, onEvent: HostListener): string {
  const blocks = buffer.split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let type = "";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) type = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!type || !data.length) continue;
    try {
      const value: unknown = JSON.parse(data.join("\n"));
      if (type === "session-created" || type === "session-changed") onEvent({ type, session: check(SessionSchema, value, `The host's ${type} event`) });
      else if (type === "clip-added") onEvent({ type, clip: check(ClipSchema, value, "The host's clip-added event") });
      else if (type === "summary-added") onEvent({ type, summary: check(SummarySchema, value, "The host's summary-added event") });
      else if (type === "clip-removed") {
        const v = check(z.object({ id: z.string(), sessionId: z.string() }), value, "The host's clip-removed event");
        onEvent({ type, id: v.id, sessionId: v.sessionId });
      } else if (type === "peer-request") onEvent({ type, request: check(PeerRequestSchema, value, "The host's peer request") });
      else if (type === "session-removed") onEvent({ type, id: check(z.object({ id: z.string() }), value, "The host's session-removed event").id });
    } catch {
      /* an unreadable event is dropped; the next list() puts things right */
    }
  }
  return rest;
}

export function createClient(opts: ClientOptions): ShatterClient {
  const doFetch = opts.fetch ?? fetch;
  const base = opts.baseUrl.replace(/\/+$/, "");
  const call = async (route: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set(KEY_HEADER, opts.password);
    if (init.body !== undefined) headers.set("content-type", "application/json");
    return doFetch(base + route, { ...init, headers });
  };
  const sessionUrl = (id: string) => `/sessions/${encodeURIComponent(id)}`;
  const jsonOk = async (res: Response) => {
    if (!res.ok) throw await failure(res);
    return (await res.json()) as unknown;
  };

  return {
    async list() {
      return check(z.array(SessionSchema), await jsonOk(await call("/sessions")), "The host's session list");
    },
    async get(id) {
      const res = await call(sessionUrl(id));
      if (res.status === 404) {
        await res.body?.cancel();
        return null;
      }
      return check(SessionSchema, await jsonOk(res), "The host's session");
    },
    async create(input) {
      return check(SessionSchema, await jsonOk(await call("/sessions", { method: "POST", body: JSON.stringify(input) })), "The host's new session");
    },
    async update(id, patch) {
      return check(SessionSchema, await jsonOk(await call(sessionUrl(id), { method: "PUT", body: JSON.stringify(patch) })), "The host's session");
    },
    async remove(id) {
      const res = await call(sessionUrl(id), { method: "DELETE" });
      if (!res.ok) throw await failure(res);
      await res.body?.cancel();
    },
    async exportZip(id) {
      const res = await call(`${sessionUrl(id)}/export.zip`);
      if (!res.ok) throw await failure(res);
      return new Uint8Array(await res.arrayBuffer());
    },
    async addClip(sessionId, clip) {
      return check(ClipSchema, await jsonOk(await call(`${sessionUrl(sessionId)}/clips`, { method: "POST", body: JSON.stringify(clip) })), "The host's new clip");
    },
    async listClips(sessionId) {
      return check(z.array(ClipSchema), await jsonOk(await call(`${sessionUrl(sessionId)}/clips`)), "The host's clip list");
    },
    async clipFile(sessionId, clipId, name) {
      const res = await call(`${sessionUrl(sessionId)}/clips/${encodeURIComponent(clipId)}/files/${encodeURIComponent(name)}`);
      if (!res.ok) throw await failure(res);
      return new Uint8Array(await res.arrayBuffer());
    },
    async removeClip(sessionId, clipId) {
      const res = await call(`${sessionUrl(sessionId)}/clips/${encodeURIComponent(clipId)}`, { method: "DELETE" });
      if (!res.ok) throw await failure(res);
      await res.body?.cancel();
    },
    async peers() {
      return check(z.array(z.string()), await jsonOk(await call("/peers")), "The host's PC list");
    },
    async peerClips(sessionId, pc) {
      return check(z.array(ClipPreviewSchema), await jsonOk(await call(`${sessionUrl(sessionId)}/peers/${encodeURIComponent(pc)}/clips`)), "The PC's clip list");
    },
    async pull(sessionId, pc, clipId) {
      const wire = check(
        z.object({ clip: ClipPreviewSchema, text: z.string().nullable(), files: z.array(z.object({ name: z.string(), data: z.string() })) }),
        await jsonOk(await call(`${sessionUrl(sessionId)}/peers/${encodeURIComponent(pc)}/clips/${encodeURIComponent(clipId)}`)),
        "The pulled clip",
      );
      return { clip: wire.clip, text: wire.text, files: wire.files.map((f) => ({ name: f.name, data: fromBase64(f.data) })) };
    },
    async peerReply(requestId, reply) {
      const res = await call(`/peer-replies/${encodeURIComponent(requestId)}${opts.pc ? `?pc=${encodeURIComponent(opts.pc)}` : ""}`, { method: "POST", body: JSON.stringify(reply) });
      if (!res.ok) throw await failure(res);
      await res.body?.cancel();
    },
    async addSummary(sessionId, summary) {
      return check(SummarySchema, await jsonOk(await call(`${sessionUrl(sessionId)}/summaries`, { method: "POST", body: JSON.stringify(summary) })), "The host's new summary");
    },
    async listSummaries(sessionId) {
      return check(z.array(SummarySchema), await jsonOk(await call(`${sessionUrl(sessionId)}/summaries`)), "The host's summary list");
    },
    async summaryBody(sessionId, summaryId) {
      const res = await call(`${sessionUrl(sessionId)}/summaries/${encodeURIComponent(summaryId)}`);
      if (!res.ok) throw await failure(res);
      return await res.text();
    },
    async getShortcuts(sessionId) {
      return check(ShortcutsSchema, await jsonOk(await call(`${sessionUrl(sessionId)}/shortcuts`)), "The host's shortcut list");
    },
    async saveShortcuts(sessionId, list) {
      return check(ShortcutsSchema, await jsonOk(await call(`${sessionUrl(sessionId)}/shortcuts`, { method: "PUT", body: JSON.stringify(list) })), "The host's saved shortcuts");
    },
    async getSavedChats(sessionId) {
      return check(SavedChatsSchema, await jsonOk(await call(`${sessionUrl(sessionId)}/saved-chats`)), "The host's saved-chats.json");
    },
    async saveSavedChats(sessionId, list) {
      return check(SavedChatsSchema, await jsonOk(await call(`${sessionUrl(sessionId)}/saved-chats`, { method: "PUT", body: JSON.stringify(list) })), "The host's saved-chats.json");
    },
    async subscribe(onEvent, onEnd) {
      const abort = new AbortController();
      const res = await call(opts.pc ? `/events?pc=${encodeURIComponent(opts.pc)}` : "/events", { signal: abort.signal, headers: { accept: "text/event-stream" } });
      if (!res.ok || !res.body) {
        const err = await failure(res);
        abort.abort();
        throw err;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      void (async () => {
        let buffer = "";
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer = parseSse(buffer + decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n"), onEvent);
          }
        } catch {
          /* closed or aborted */
        }
        if (!abort.signal.aborted) onEnd?.();
      })();
      return () => abort.abort();
    },
  };
}
