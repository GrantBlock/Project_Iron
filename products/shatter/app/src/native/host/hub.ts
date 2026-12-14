// T2: the Shatter host's sessions with change events. Every change made through the hub (the host server's REST
// routes, or the host PC's own window over IPC) reaches every subscriber: the /events streams of Connected PCs and the
// host's window. Wraps a SessionStorage; nothing here touches Node.
// T4: communal clips (clips.ts) with a "clip-added" event for every stored clip.
import type { SavedChat } from "../savedChat";
import type { Clip, ClipEvent } from "../clip";
import type { SessionEvent } from "../session";
import type { Summary, SummaryEvent } from "../summary";
import type { Shortcut } from "../shortcut";
import type { NewSession, Session, SessionPatch, SessionStorage } from "./storage";

/** Everything the hub tells its listeners. */
export type HubEvent = SessionEvent | ClipEvent | SummaryEvent;
/** A listener of hub events (bivariant, so a listener of SessionEvent only is accepted too). */
export type HubListener = { bivarianceHack(e: HubEvent): void }["bivarianceHack"];

export interface SessionHub {
  readonly storage: SessionStorage;
  list(): Session[];
  get(id: string): Session | null;
  create(input: NewSession): Session;
  update(id: string, patch: SessionPatch): Session | null;
  remove(id: string): boolean;
  exportZip(id: string): Uint8Array | null;
  /** T4: store a communal clip and push it; null when there is no such session (throws ClipError when refused). */
  addClip(sessionId: string, input: unknown): Clip | null;
  listClips(sessionId: string): Clip[] | null;
  clipFile(sessionId: string, clipId: string, name: string): Uint8Array | null;
  /** T5 (Unpin): remove a communal clip and push clip-removed; false when there is no such session or clip. */
  removeClip(sessionId: string, clipId: string): boolean;
  /** T6: store a summary and push summary-added; null when there is no such session (throws SummaryError). */
  addSummary(sessionId: string, input: unknown): Summary | null;
  listSummaries(sessionId: string): Summary[] | null;
  summaryBody(sessionId: string, summaryId: string): string | null;
  /** T7: shortcuts.json; saving moves lastActivity, so it pushes session-changed. */
  getShortcuts(sessionId: string): Shortcut[] | null;
  saveShortcuts(sessionId: string, list: unknown): Shortcut[] | null;
  /** T10: saved-chats.json; saving moves lastActivity, so it pushes session-changed. */
  getSavedChats(sessionId: string): SavedChat[] | null;
  saveSavedChats(sessionId: string, list: unknown): SavedChat[] | null;
  /** Listen for changes; returns a function that stops listening. */
  subscribe(listener: HubListener): () => void;
}

export function createHub(storage: SessionStorage): SessionHub {
  const listeners = new Set<HubListener>();
  const needClips = () => storage.clips;
  const emit = (e: HubEvent) => {
    for (const l of [...listeners]) {
      try {
        l(e);
      } catch {
        /* one broken listener never stops the others */
      }
    }
  };
  return {
    storage,
    list: () => storage.list(),
    get: (id) => storage.get(id),
    exportZip: (id) => storage.exportZip(id),
    create(input) {
      const s = storage.create(input);
      emit({ type: "session-created", session: s });
      return s;
    },
    update(id, patch) {
      const s = storage.update(id, patch);
      if (s) emit({ type: "session-changed", session: s });
      return s;
    },
    remove(id) {
      const ok = storage.remove(id);
      if (ok) emit({ type: "session-removed", id });
      return ok;
    },
    addClip(sessionId, input) {
      const c = needClips().add(sessionId, input);
      if (c) emit({ type: "clip-added", clip: c });
      return c;
    },
    removeClip(sessionId, clipId) {
      const ok = needClips().remove(sessionId, clipId);
      if (ok) emit({ type: "clip-removed", id: clipId, sessionId });
      return ok;
    },
    addSummary(sessionId, input) {
      const s = storage.summaries.add(sessionId, input);
      if (s) emit({ type: "summary-added", summary: s });
      return s;
    },
    listSummaries: (sessionId) => storage.summaries.list(sessionId),
    getShortcuts: (sessionId) => storage.getShortcuts(sessionId),
    saveShortcuts(sessionId, list) {
      const saved = storage.saveShortcuts(sessionId, list);
      const s = saved ? storage.get(sessionId) : null;
      if (s) emit({ type: "session-changed", session: s });
      return saved;
    },
    getSavedChats: (sessionId) => storage.getSavedChats(sessionId),
    saveSavedChats(sessionId, list) {
      const saved = storage.saveSavedChats(sessionId, list);
      const s = saved ? storage.get(sessionId) : null;
      if (s) emit({ type: "session-changed", session: s });
      return saved;
    },
    summaryBody: (sessionId, summaryId) => storage.summaries.body(sessionId, summaryId),
    listClips: (sessionId) => needClips().list(sessionId),
    clipFile: (sessionId, clipId, name) => needClips().file(sessionId, clipId, name),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
