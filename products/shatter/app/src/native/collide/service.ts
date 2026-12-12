// T4: the Collide transfer in the main process: the watcher (index.ts) over the folders of Settings → Collide folders
// (folders.ts), sending each new item to the Shatter host as a communal clip of the active session (the window tells
// main which session is in front; A: Unsorted when none), stamped with this PC's node name. Restarted when the folder
// list changes. Node pieces are passed in.
import type { ClipsApi } from "../runtime";
import { createCollideWatcher, sendToHost, SEEN_FILE, type CollideFs, type CollidePath, type CollideWatcher, type FlaggedItem } from "./index";
import { readFolderList, writeFolderList, type CollideFoldersDeps, type CollideFoldersState } from "./folders";

export interface CollideServiceDeps {
  fs: CollideFs & CollideFoldersDeps["fs"] & { readFileSync(p: string): Uint8Array };
  path: CollidePath & CollideFoldersDeps["path"];
  userData: () => string;
  documents: () => string;
  appData: () => string;
  clips: Pick<ClipsApi, "add" | "unsorted">;
  /** This PC's node name (Tailscale Self, else the computer's name). */
  sourcePC: () => string;
  onFlagged?: (item: FlaggedItem) => void;
  /** A send that failed (it is retried by the next rescan). */
  onError?: (e: unknown) => void;
}

export interface CollideService {
  start(): void;
  stop(): void;
  folders(): CollideFoldersState;
  /** Save the folder list ([] = Collide's own folder) and watch it. */
  setFolders(list: unknown): CollideFoldersState;
  /** The session whose tab is in front in this PC's window (null: none). */
  setActive(sessionId: string | null): void;
}

export function createCollideService(deps: CollideServiceDeps): CollideService {
  const folderDeps: CollideFoldersDeps = { fs: deps.fs, path: deps.path, userData: deps.userData, documents: deps.documents, appData: deps.appData };
  let active: string | null = null;
  let watcher: CollideWatcher | null = null;
  const send = sendToHost({
    client: { addClip: (id, clip) => deps.clips.add(id, clip) },
    fs: deps.fs,
    sessionId: () => active,
    fallbackSession: () => deps.clips.unsorted(),
    sourcePC: deps.sourcePC,
  });
  const start = () => {
    watcher?.stop();
    watcher = createCollideWatcher({
      fs: deps.fs,
      path: deps.path,
      folders: readFolderList(folderDeps).folders,
      seenFile: deps.path.join(deps.userData(), SEEN_FILE),
      send: (item) =>
        send(item).catch((e: unknown) => {
          deps.onError?.(e);
          throw e;
        }),
      onFlagged: deps.onFlagged,
    });
    watcher.start();
  };
  return {
    start,
    stop() {
      watcher?.stop();
      watcher = null;
    },
    folders: () => readFolderList(folderDeps),
    setFolders(list) {
      const s = writeFolderList(folderDeps, list);
      if (watcher) start();
      return s;
    },
    setActive(sessionId) {
      active = typeof sessionId === "string" && sessionId ? sessionId : null;
    },
  };
}
