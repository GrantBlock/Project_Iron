// SPDX-License-Identifier: Apache-2.0
// The storage adapter the client is given (IndexedDB in an app, a file on the Agent, memory in tests). Async
// key/value. The client never writes the token here.

export interface Storage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** Keys starting with `prefix` (all keys when omitted), sorted. */
  keys(prefix?: string): Promise<string[]>;
}

export type MemoryStorage = Storage & { dump(): Record<string, unknown> };

export function createMemoryStorage(): MemoryStorage {
  const map = new Map<string, unknown>();
  return {
    async get(key) {
      return map.get(key);
    },
    async set(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
    async keys(prefix = "") {
      return [...map.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
    dump: () => Object.fromEntries(map),
  };
}
