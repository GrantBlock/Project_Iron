// SPDX-License-Identifier: AGPL-3.0-only
// T3: the sidebar's Frequent and History lists (README "Prototype layout": Frequent adds up to 3 automatic folders, History
// keeps 12; folders only). Keys are folder keys (the app uses activePath-style paths). Pure functions on immutable values.
// test/T3-CONTRACT.md section 11.

export const FREQUENT_AUTO_MAX = 3;
export const HISTORY_MAX = 12;

export interface ExplorerMemory {
  /** Pinned folders, in pin order. */
  pins: string[];
  /** How often each folder was opened. */
  counts: Record<string, number>;
  /** The last opened folders, newest first, at most HISTORY_MAX. */
  history: string[];
}

export const emptyMemory = (): ExplorerMemory => ({ pins: [], counts: {}, history: [] });

/** A folder was opened: its count + 1, and it moves to the front of the history (no duplicate, cut to 12). */
export function recordOpen(m: ExplorerMemory, key: string): ExplorerMemory {
  return {
    pins: [...m.pins],
    counts: { ...m.counts, [key]: (m.counts[key] ?? 0) + 1 },
    history: [key, ...m.history.filter((k) => k !== key)].slice(0, HISTORY_MAX),
  };
}

export const isPinned = (m: ExplorerMemory, key: string): boolean => m.pins.includes(key);

export function togglePin(m: ExplorerMemory, key: string): ExplorerMemory {
  return {
    pins: isPinned(m, key) ? m.pins.filter((k) => k !== key) : [...m.pins, key],
    counts: { ...m.counts },
    history: [...m.history],
  };
}

export const historyList = (m: ExplorerMemory): string[] => [...m.history];

/** Pins first (pin order), then up to 3 unpinned folders opened at least once, the most opened first; on equal counts the
 *  more recently opened first (A: by their place in the history; folders no longer in it after those that are). */
export function frequentList(m: ExplorerMemory): { key: string; pinned: boolean }[] {
  const recency = (k: string) => {
    const i = m.history.indexOf(k);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const auto = Object.entries(m.counts)
    .filter(([k, n]) => n >= 1 && !isPinned(m, k))
    .map(([k, n], order) => ({ k, n, r: recency(k), order }))
    .sort((a, b) => b.n - a.n || a.r - b.r || a.order - b.order)
    .slice(0, FREQUENT_AUTO_MAX);
  return [...m.pins.map((key) => ({ key, pinned: true })), ...auto.map((a) => ({ key: a.k, pinned: false }))];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const uniqueStrings = (v: unknown): string[] => {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) if (typeof x === "string" && x !== "" && !out.includes(x)) out.push(x);
  return out;
};

/** What is read back from explorer.json or localStorage: anything bad is dropped, the good part kept. */
export function parseMemory(v: unknown): ExplorerMemory {
  if (!isRecord(v)) return emptyMemory();
  const counts: Record<string, number> = {};
  if (isRecord(v.counts)) {
    for (const [k, n] of Object.entries(v.counts)) if (k !== "" && k !== "__proto__" && typeof n === "number" && Number.isSafeInteger(n) && n > 0) counts[k] = n;
  }
  return { pins: uniqueStrings(v.pins), counts, history: uniqueStrings(v.history).slice(0, HISTORY_MAX) };
}
