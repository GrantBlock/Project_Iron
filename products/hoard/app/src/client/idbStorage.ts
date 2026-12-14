// The client's storage adapter in the app: one IndexedDB database `hoard`, object store `kv` (out-of-line keys,
// structured-clone values, so Uint8Array bodies are stored as they are). Falls back to memory where IndexedDB is
// missing (jsdom, some private modes); the outbox then lives only as long as the page.
import { createMemoryStorage, type Storage } from "@hoard/netting-client";

export const DB_NAME = "hoard";
const STORE = "kv";

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export function createIdbStorage(idb: IDBFactory): Storage {
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const store = async (mode: IDBTransactionMode) => (await open()).transaction(STORE, mode).objectStore(STORE);
  return {
    async get(key) {
      return done((await store("readonly")).get(key));
    },
    async set(key, value) {
      await done((await store("readwrite")).put(value, key));
    },
    async delete(key) {
      await done((await store("readwrite")).delete(key));
    },
    async keys(prefix = "") {
      const range = prefix ? IDBKeyRange.bound(prefix, prefix + "￿") : undefined;
      const keys = await done((await store("readonly")).getAllKeys(range));
      return keys.map(String).sort();
    },
  };
}

export function createAppStorage(): Storage {
  return typeof indexedDB === "undefined" ? createMemoryStorage() : createIdbStorage(indexedDB);
}
