// T2: the Shatter host's sessions with change events. Every change made through the hub (the host server's REST
// routes, or the host PC's own window over IPC) reaches every subscriber: the /events streams of Connected PCs and the
// host's window. Wraps a SessionStorage; nothing here touches Node.
import type { SessionEvent } from "../session";
import type { NewSession, Session, SessionPatch, SessionStorage } from "./storage";

export interface SessionHub {
  readonly storage: SessionStorage;
  list(): Session[];
  get(id: string): Session | null;
  create(input: NewSession): Session;
  update(id: string, patch: SessionPatch): Session | null;
  remove(id: string): boolean;
  exportZip(id: string): Uint8Array | null;
  /** Listen for changes; returns a function that stops listening. */
  subscribe(listener: (e: SessionEvent) => void): () => void;
}

export function createHub(storage: SessionStorage): SessionHub {
  const listeners = new Set<(e: SessionEvent) => void>();
  const emit = (e: SessionEvent) => {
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
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
