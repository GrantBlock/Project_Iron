// T5: this PC's local clip history (D21). The clip count applies per session (A); the storage limit to the whole PC
// (A): the oldest clip drops when either is reached. A clip larger than the storage limit is not kept (A).
import type { HistoryEntry, LocalClip } from "./types";

export const CLIP_COUNT = { min: 5, max: 15, default: 10 } as const;
export const STORAGE_LIMIT_DEFAULT = 250 * 1024 * 1024;

export interface ClipLimits {
  count: number;
  storageBytes: number;
}

export function normalizeLimits(l: Partial<ClipLimits> = {}): ClipLimits {
  const c = typeof l.count === "number" && Number.isFinite(l.count) ? Math.min(CLIP_COUNT.max, Math.max(CLIP_COUNT.min, Math.round(l.count))) : CLIP_COUNT.default;
  const s = typeof l.storageBytes === "number" && Number.isFinite(l.storageBytes) && l.storageBytes > 0 ? Math.max(1, Math.floor(l.storageBytes)) : STORAGE_LIMIT_DEFAULT;
  return { count: c, storageBytes: s };
}

export interface ClipHistory {
  add(entry: HistoryEntry): void;
  /** Newest first; a fresh array each call. */
  list(sessionId: string): LocalClip[];
  get(clipId: string): HistoryEntry | null;
  limits(): ClipLimits;
  setLimits(l: Partial<ClipLimits>): void;
  bytes(): number;
  /** Called after every change (an add or a drop). */
  onChange?: (fn: () => void) => () => void;
}

export function createClipHistory(opts: { limits?: Partial<ClipLimits>; onDrop?: (entry: HistoryEntry) => void } = {}): ClipHistory {
  let limits = normalizeLimits(opts.limits);
  // Oldest first.
  let entries: HistoryEntry[] = [];
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((l) => l());
  const bytes = () => entries.reduce((n, e) => n + e.clip.size, 0);
  const dropped = (e: HistoryEntry) => {
    try {
      opts.onDrop?.(e);
    } catch {
      /* clean-up failures never stop the history */
    }
  };
  const enforce = () => {
    const per = new Map<string, number>();
    for (const e of entries) per.set(e.clip.sessionId, (per.get(e.clip.sessionId) ?? 0) + 1);
    entries = entries.filter((e) => {
      const n = per.get(e.clip.sessionId)!;
      if (n <= limits.count) return true;
      per.set(e.clip.sessionId, n - 1);
      dropped(e);
      return false;
    });
    let total = bytes();
    while (total > limits.storageBytes && entries.length) {
      const e = entries.shift()!;
      total -= e.clip.size;
      dropped(e);
    }
  };
  return {
    add(entry) {
      if (entry.clip.size > limits.storageBytes) return dropped(entry);
      entries = entries.filter((e) => e.clip.id !== entry.clip.id);
      entries.push(entry);
      enforce();
      changed();
    },
    list: (sessionId) =>
      entries
        .filter((e) => e.clip.sessionId === sessionId)
        .reverse()
        .map((e) => e.clip),
    get: (clipId) => entries.find((e) => e.clip.id === clipId) ?? null,
    limits: () => ({ ...limits }),
    setLimits(l) {
      limits = normalizeLimits({ ...limits, ...l });
      enforce();
      changed();
    },
    bytes,
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
