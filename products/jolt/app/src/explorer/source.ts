// SPDX-License-Identifier: AGPL-3.0-only
// T3: where the explorer gets Shared, live changes, its memory and files on disk from.
//   Electron: window.jolt.shared / explorer / files / conflict (the main process; every argument checked there).
//   Browser build: the page's own Agent client (src/shell/netting.ts, ?agent=) for the core relay and item.changed, and
//   localStorage `jolt.explorer` for the memory (A).
import { ipcApi, type SharedApi } from "./api";
import { emptyMemory, parseMemory, type ExplorerMemory } from "./frequent";
import type { ConflictChoice, ConflictView } from "./resolve";
import type { JoltBridge } from "../native/bridge";
import { ipcLocalApi, type LocalApi } from "./local";
import type { KeyfileLogEntry } from "../native/keyfileLog";

export interface PickedFile {
  name: string;
  size: number;
  /** ISO date of the file's last change. */
  modifiedAt: string;
  bytes: Uint8Array;
}

export interface ExplorerSource {
  api: SharedApi;
  /** T4: This PC through the Agent (absent: no This PC, e.g. the unit tests). */
  local?: LocalApi;
  /** T4 (J8): Electron: each key-file log entry also goes to the main process (`__joltMain.keyfileLog()`). */
  reportKeyfile?: (entry: KeyfileLogEntry) => void;
  /** `cb` on every Agent item.changed. Returns the unsubscribe. */
  onChanged(cb: (path: string | undefined) => void): () => void;
  /** The memory at start (read before the first render). */
  memory: ExplorerMemory;
  saveMemory(m: ExplorerMemory): void;
  /** Electron: Add files through the native dialog. Absent: the page's own <input type="file">. */
  pick?: () => Promise<PickedFile[]>;
  /** T9b, Electron: Add photos (`multiple`) / Add snip through the main process's image dialog. Absent: the page's own input. */
  pickImages?: (multiple: boolean) => Promise<PickedFile[]>;
  /** Electron: Download through the native save dialog. Absent: an <a download>. */
  saveFile?: (name: string, bytes: Uint8Array) => Promise<void>;
  /** Electron: resolveConflict's window requests. */
  conflicts?: {
    onRequest(cb: (id: string, view: ConflictView) => void): () => void;
    answer(id: string, choice: ConflictChoice): Promise<string | undefined>;
  };
}

/** The browser build's memory key (A). */
export const MEMORY_KEY = "jolt.explorer";

export function readLocalMemory(storage: Storage | undefined): ExplorerMemory {
  try {
    const raw = storage?.getItem(MEMORY_KEY);
    return raw ? parseMemory(JSON.parse(raw)) : emptyMemory();
  } catch {
    return emptyMemory();
  }
}

export function writeLocalMemory(storage: Storage | undefined, m: ExplorerMemory): void {
  try {
    storage?.setItem(MEMORY_KEY, JSON.stringify(m));
  } catch {
    /* storage full or blocked: the memory lasts this session */
  }
}

type WithBridge = { jolt?: Partial<JoltBridge> };

/** The Electron bridge's source, with the memory read from explorer.json first; null when there is no bridge. */
export async function bridgeSource(win: Window = window): Promise<ExplorerSource | null> {
  const j = (win as unknown as WithBridge).jolt;
  if (!j?.shared || !j.explorer || !j.files) return null;
  const { shared, explorer, files, conflict, local, keyfile } = j;
  let memory = emptyMemory();
  try {
    memory = parseMemory(await explorer.load());
  } catch {
    /* unreadable: start empty */
  }
  return {
    api: ipcApi((op, args) => shared.call(op, args)),
    local: local ? ipcLocalApi((op, args) => local.call(op, args)) : undefined,
    reportKeyfile: keyfile ? (entry) => void keyfile.report(entry).catch(() => undefined) : undefined,
    onChanged: (cb) => shared.onChanged(cb),
    memory,
    saveMemory: (m) => void explorer.save(m).catch(() => undefined),
    pick: () => files.pick(),
    pickImages: files.pickImages ? (multiple) => files.pickImages({ multiple }) : undefined,
    saveFile: async (name, bytes) => void (await files.save({ name, bytes })),
    conflicts: conflict ? { onRequest: (cb) => conflict.onRequest(cb), answer: (id, c) => conflict.answer(id, c) } : undefined,
  };
}
