// T6: a session as the thread the main process saves (src/native/threads.ts): capture paths only, never a data: URL,
// never a pending message. A Shared session goes through packages/scope `share` (text only drops the shot references and
// queues it for the host, T7); the session itself keeps its shots and pictures in memory, so Make local brings them back.
import { share } from "../../../../../packages/scope";
import type { Message } from "../chat/chat";
import { sessionTitle, type SessionTab } from "./session";

export interface ThreadPayload {
  id: string;
  title: string;
  scope: "local" | "shared";
  current: string | null;
  shots: { id: string; name: string; path: string; takenAt: string }[];
  messages: SavedMessage[];
  closed?: true;
}

export type SavedMessage = Pick<Message, "id" | "role" | "text" | "at" | "imageName" | "imagePath" | "seen" | "assumed" | "characterId" | "subjectId" | "note"> & { error?: true };

const KEEP = ["imageName", "imagePath", "seen", "assumed", "characterId", "subjectId", "note"] as const;

function savedMessage(m: Message): SavedMessage {
  const out: SavedMessage = { id: m.id, role: m.role, text: m.text, at: m.at };
  for (const k of KEEP) if (m[k] !== undefined) (out as Record<string, unknown>)[k] = m[k];
  if (m.error) out.error = true;
  return out;
}

/** The session as a Local thread (before any share). */
export function localThread(t: SessionTab): ThreadPayload {
  const shots = t.session.items.filter((i) => i.kind === "shot" && i.path).map((i) => ({ id: i.id, name: i.name, path: i.path!, takenAt: i.takenAt }));
  const current = shots.some((s) => s.id === t.session.current) ? t.session.current : null;
  return { id: t.id, title: sessionTitle(t), scope: "local", current, shots, messages: t.messages.filter((m) => !m.pending).map(savedMessage) };
}

/** True when the session has something to save (a message or a shot) and no answer is pending. */
export function canSave(t: SessionTab): boolean {
  if (t.messages.some((m) => m.pending)) return false;
  const l = localThread(t);
  return l.messages.length > 0 || l.shots.length > 0;
}

/** The thread to save: Local as it is, or Shared through packages/scope. */
export function threadOf(t: SessionTab): ThreadPayload {
  const local = localThread(t);
  if (t.scope !== "shared") return local;
  const shared = share(local, { includeShots: t.includeShots });
  return t.includeShots ? shared : { ...shared, current: null };
}
