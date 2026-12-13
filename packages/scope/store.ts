// T7: the Frag host's Shared threads, <root>/Frag/Shared/<id>/thread.json (2-space JSON), root = the save location.
// put() merges with what is stored (merge.ts, R6). Node's fs and path are passed in.
import { writeFileAtomic, type AtomicFs } from "./atomic";
import { mergeThreads, type SharedThread } from "./merge";

export interface SharedStoreFs extends AtomicFs {
  existsSync(p: string): boolean;
  mkdirSync(p: string, options: { recursive: true }): unknown;
  readFileSync(p: string, encoding: "utf8"): string;
  readdirSync(p: string): string[];
}

export interface SharedStoreDeps {
  fs: SharedStoreFs;
  path: { join(...parts: string[]): string };
  /** The save location; the threads are in <root>/Frag/Shared/. */
  root: string;
}

export interface SharedStore {
  list(): SharedThread[];
  get(id: string): SharedThread | null;
  put(incoming: SharedThread): SharedThread;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Windows device names cannot be folder names (any case). */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/** A thread id that is one plain folder name: 1-64 of A-Z a-z 0-9 _ -, not a Windows device name. */
export const validThreadId = (id: unknown): id is string => typeof id === "string" && ID.test(id) && !RESERVED.test(id);

export const SHARED_THREAD_FILE = "thread.json";

export function createSharedStore(deps: SharedStoreDeps): SharedStore {
  const dir = () => deps.path.join(deps.root, "Frag", "Shared");
  const file = (id: string) => deps.path.join(dir(), id, SHARED_THREAD_FILE);
  const read = (id: string): SharedThread | null => {
    if (!validThreadId(id)) return null;
    try {
      if (!deps.fs.existsSync(file(id))) return null;
      const t = JSON.parse(deps.fs.readFileSync(file(id), "utf8")) as SharedThread;
      return t && typeof t === "object" && t.id === id && Array.isArray(t.messages) ? t : null;
    } catch {
      return null;
    }
  };
  return {
    list() {
      let ids: string[];
      try {
        if (!deps.fs.existsSync(dir())) return [];
        ids = deps.fs.readdirSync(dir());
      } catch {
        return [];
      }
      return ids
        .filter((id) => !id.endsWith(".tmp"))
        .map(read)
        .filter((t): t is SharedThread => t !== null)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? -1 : a.updatedAt > b.updatedAt ? 1 : 0));
    },
    get: read,
    put(incoming) {
      if (!incoming || typeof incoming !== "object" || !validThreadId(incoming.id)) throw new Error("A Shared thread needs an id of 1-64 letters, digits, - or _ (not a Windows device name).");
      const merged = mergeThreads(read(incoming.id), incoming);
      deps.fs.mkdirSync(deps.path.join(dir(), incoming.id), { recursive: true });
      writeFileAtomic(deps.fs, file(incoming.id), `${JSON.stringify(merged, null, 2)}\n`);
      return merged;
    },
  };
}
