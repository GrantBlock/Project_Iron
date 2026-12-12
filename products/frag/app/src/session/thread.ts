// T6: a session as the thread the main process saves (src/native/threads.ts): capture paths only, never a data: URL,
// never a pending message. A Shared session goes through packages/scope `share` (text only drops the shot references and
// queues it for the host, T7). The file on this PC still keeps the shot references in `localShots` and messages'
// `localImagePath` (never in the host's queue), so Make local brings the shots back, also after a restart.
import { share } from "../../../../../packages/scope";
import type { Message } from "../chat/chat";
import { sessionTitle, type SessionTab } from "./session";

export interface ThreadPayload {
  id: string;
  title: string;
  scope: "local" | "shared";
  current: string | null;
  shots: { id: string; name: string; path: string; takenAt: string; pinned?: true }[];
  messages: SavedMessage[];
  /** Shared text only: this PC's shots (not for the host). */
  localShots?: ThreadPayload["shots"];
  closed?: true;
  /** T7 review round 1: the unique id of the thread's Shared copy on the host (given at the first Share). */
  sharedId?: string;
  /** T9: the document the thread belongs to (session.ts documentRefOf). */
  documentRef?: string;
}

export type SavedMessage = Pick<Message, "id" | "role" | "text" | "at" | "imageName" | "imagePath" | "seen" | "assumed" | "characterId" | "subjectId" | "note"> & {
  error?: true;
  /** Shared text only: this PC's shot of the message (not for the host). */
  localImagePath?: string;
};

const KEEP = ["imageName", "imagePath", "seen", "assumed", "characterId", "subjectId", "note"] as const;

function savedMessage(m: Message): SavedMessage {
  const out: SavedMessage = { id: m.id, role: m.role, text: m.text, at: m.at };
  for (const k of KEEP) if (m[k] !== undefined) (out as Record<string, unknown>)[k] = m[k];
  if (m.error) out.error = true;
  return out;
}

/** The session as a Local thread (before any share). */
export function localThread(t: SessionTab): ThreadPayload {
  // A shot retention removed keeps its entry (never the `missing` flag); a pinned one carries `pinned: true` (T9).
  const shots = t.session.items.filter((i) => i.kind === "shot" && i.path).map((i) => ({ id: i.id, name: i.name, path: i.path!, takenAt: i.takenAt, ...(i.pinned ? { pinned: true as const } : {}) }));
  const current = shots.some((s) => s.id === t.session.current) ? t.session.current : null;
  return {
    id: t.id,
    title: sessionTitle(t),
    scope: "local",
    current,
    shots,
    messages: t.messages.filter((m) => !m.pending).map(savedMessage),
    ...(t.sharedId ? { sharedId: t.sharedId } : {}),
    ...(t.documentRef ? { documentRef: t.documentRef } : {}),
  };
}

/** True when the session has something to save (a message or a shot) and no answer is pending. */
export function canSave(t: SessionTab): boolean {
  if (t.messages.some((m) => m.pending)) return false;
  const l = localThread(t);
  return l.messages.length > 0 || l.shots.length > 0;
}

/** The thread to save on this PC: Local as it is, or Shared through packages/scope (which queues the host's copy). */
export function threadOf(t: SessionTab): ThreadPayload {
  const local = localThread(t);
  if (t.scope !== "shared") return local;
  const shared: ThreadPayload = share(local, { includeShots: t.includeShots });
  if (t.includeShots) return shared;
  // Text only: the host's copy (queued above) has no shots; this PC's file keeps them aside.
  return {
    ...shared,
    current: null,
    messages: shared.messages.map((m, i) => (local.messages[i]?.imagePath ? { ...m, localImagePath: local.messages[i].imagePath } : m)),
    ...(local.shots.length ? { localShots: local.shots } : {}),
  };
}
