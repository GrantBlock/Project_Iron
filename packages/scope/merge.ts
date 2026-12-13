// T7 (R6): merging two copies of one Shared thread. Messages are append-only: the union by id, ordered by `at` then id,
// never removed. A message both sides hold, the title and `current` come from the side whose `updatedAt` is later (a tie
// goes to the incoming one); `ownerPc` stays the first owner; `updatedAt` is the later one. Plain TypeScript, no I/O.

export interface SharedMessage {
  id: string;
  role: string;
  text: string;
  at: number;
  [key: string]: unknown;
}

export interface SharedThread {
  id: string;
  title: string;
  scope: "shared";
  ownerPc: string;
  /** ISO time of the last change. */
  updatedAt: string;
  current: string | null;
  shots: unknown[];
  messages: SharedMessage[];
  [key: string]: unknown;
}

const time = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);

/** True when `incoming` is at least as new as `stored` (an unreadable time counts as the oldest). */
function incomingWins(stored: { updatedAt?: unknown }, incoming: { updatedAt?: unknown }): boolean {
  const s = time(stored.updatedAt);
  const i = time(incoming.updatedAt);
  if (Number.isNaN(s)) return true;
  if (Number.isNaN(i)) return false;
  return i >= s;
}

const byAtThenId = (a: SharedMessage, b: SharedMessage) => (a.at !== b.at ? a.at - b.at : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The thread after `incoming` reached `stored` (null: nothing stored yet). Neither argument is changed. */
export function mergeThreads<T extends SharedThread>(stored: T | null, incoming: T): T {
  if (!stored) return { ...incoming };
  const newer = incomingWins(stored, incoming) ? incoming : stored;
  const older = newer === incoming ? stored : incoming;
  const messages = new Map<string, SharedMessage>();
  for (const m of older.messages ?? []) messages.set(m.id, m);
  for (const m of newer.messages ?? []) messages.set(m.id, m);
  return {
    ...older,
    ...newer,
    ownerPc: stored.ownerPc || incoming.ownerPc,
    updatedAt: newer.updatedAt,
    messages: [...messages.values()].sort(byAtThenId),
  };
}
