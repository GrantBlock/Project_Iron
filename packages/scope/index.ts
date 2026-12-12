// packages/scope (T6, the Local part; SPEC "Local and Shared"): every item carries `scope: "local" | "shared"`.
// share() makes a Shared copy (without shots unless asked) and queues it for the host; makeLocal() makes a Local copy and
// takes it out of the queue. There is no host in Run 1: T7 sends the queue (pendingShared, then drainPending after a send).
// Plain TypeScript, no dependencies, no I/O: the app saves the items itself.

export type Scope = "local" | "shared";
export type Scoped<T> = T & { scope: Scope };

export interface ShareOptions {
  /** "Include shots?" (D18): false = text only, the default answer. */
  includeShots: boolean;
}

/** Shared changes not yet sent to a host, one per id (the latest wins), in the order first queued. */
const queue = new Map<string, Scoped<{ id: string }>>();

/** The item without its shot references: `shots` emptied, each message without `imagePath` and `image`. */
function textOnly<T extends { id: string }>(item: T): T {
  const out: Record<string, unknown> = { ...item };
  if (Array.isArray(out.shots)) out.shots = [];
  if (Array.isArray(out.messages)) {
    out.messages = out.messages.map((m: unknown) => {
      if (!m || typeof m !== "object") return m;
      const copy = { ...(m as Record<string, unknown>) };
      delete copy.imagePath;
      delete copy.image;
      return copy;
    });
  }
  return out as T;
}

/** A new Shared copy of the item (the argument is never changed), queued for the host. */
export function share<T extends { id: string }>(item: T, options: ShareOptions): Scoped<T> {
  const base = options.includeShots ? { ...item } : textOnly(item);
  const shared = { ...base, scope: "shared" as Scope } as Scoped<T>;
  queue.set(shared.id, shared);
  return shared;
}

/** A new Local copy of the item; a share of it that was not sent yet leaves the queue. */
export function makeLocal<T extends { id: string }>(item: T): Scoped<T> {
  queue.delete(item.id);
  return { ...item, scope: "local" as Scope } as Scoped<T>;
}

/** A copy of the queue (T7 sends it). */
export function pendingShared(): readonly Scoped<{ id: string }>[] {
  return [...queue.values()];
}

/** The queue, emptied (T7, after a send). */
export function drainPending(): Scoped<{ id: string }>[] {
  const all = [...queue.values()];
  queue.clear();
  return all;
}

/** Take an item out of the queue without changing it (the app ended it, e.g. a closed session). */
export function discard(id: string): void {
  queue.delete(id);
}
