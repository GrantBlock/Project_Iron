// SPDX-License-Identifier: AGPL-3.0-only
// T3: the Shared explorer's state and actions (README "Prototype layout", ticket T3, test/T3-CONTRACT.md sections 3–8).
// The UI (src/explorer/ui.tsx, src/shell/Shell.tsx) only renders what this hook holds and calls its actions; the logic
// that can be pure lives in history.ts, frequent.ts, merge.ts, resolve.ts and format.ts.
//
// What is on screen: `shown` is the folder whose list the files column shows. It changes only once that folder's list is
// there (a fresh one, or the last one known while Netting is offline), so activePath always matches the rows.
// Writes go through the Agent's /v1/core/* relay (api.ts); none is attempted while Netting is unreachable (J2).
// T4: a location is a Shared path ("/a") or a PC folder ("pc-1:/a": This PC through the Agent's /v1/local/* (local.ts), another
// device through core/peer, read only). This PC works whatever Netting does. Copy and move across the sides (drag, Copy/Cut +
// Paste, Share to Netting) go through `transfer` below: the rules are transfer.ts, the clash prompt clash.ts, the key-file
// warning keyfile.ts (test/T4-CONTRACT.md sections 4–7).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Device, Item } from "../contract";
import { ApiError, type SharedApi } from "./api";
import { addEntries, mergeJolt } from "../../../format/src/index";
import { MAX_ARCHIVE_BYTES, archiveItems, assetPaths, batchProblem, cleanName, isArchiveName, locate, openArchiveBytes, refusalText, withBytes, type ArchiveSummary, type OpenArchive } from "./archive";
import { findClashes, resolveClash, type ClashChoice } from "./clash";
import { copyName, dateText, deviceNames, fromLabel, itemFrom, sortItems, fileKind, type DeviceNames, type SortKey } from "./format";
import { emptyMemory, frequentList, historyList, isPinned, recordOpen, togglePin, type ExplorerMemory } from "./frequent";
import { activeNav, backActive, canBack, canForward, closeTab, createTabs, forwardActive, navigateActive, openTab, selectTab, type Tabs } from "./history";
import { keyFileMatches, keyFilePattern, type KeyPattern } from "./keyfile";
import type { LocalInfo } from "./local";
import { ROOT, ancestors, fromActive, innerOf, isLocation, isRoot, join, isSharedPath, nameOf, nameProblem, parentOf, parseDestination, pcOf, rootOf, toActive, under } from "./paths";
import { displayPath, isProtectedRel } from "./pcpaths";
import { decideDrag, decidePaste, dropCheck, warnsKeyFiles, type Side } from "./transfer";
import { conflictView, performChoice, type ConflictChoice, type ConflictView } from "./resolve";
import type { ExplorerSource, PickedFile } from "./source";

export type NettingNow = "connected" | "connecting" | "unreachable";
export type SectionKey = "frequent" | "history" | "shared" | "pc" | "devices";

export interface Toast {
  id: number;
  text: string;
}

export interface OpenFile {
  item: Item;
  kind: "text" | "image" | "other";
  loading: boolean;
  text?: string;
  url?: string;
  error?: string;
}

export interface NameBox {
  mode: "folder" | "markdown" | "rename";
  initial: string;
  target?: Item;
}

export interface ConflictBox {
  view: ConflictView;
  busy: boolean;
  choose(choice: ConflictChoice): void;
}

export interface TrashEntry {
  id: string;
  name: string;
  path: string;
}

/** T4: a question the page asks before a transfer (test/T4-CONTRACT.md section 1, Dialogs). */
export type Ask =
  | { kind: "key"; names: string[] }
  | { kind: "move"; title: string; text: string }
  | { kind: "clash"; name: string; folder: string };
export interface AskBox {
  ask: Ask;
  answer(choice: string): void;
}

/** T4 (J8): one entry of the key-file log: never a name, a path or content. */
export interface KeyfileEntry {
  at: string;
  pattern: KeyPattern;
  action: "warned" | "copy-anyway" | "cancelled";
}

/** T4: what a drag carries (set on dragstart, read on drop). */
export interface DragLoad {
  items: Item[];
}

export const READ_ONLY_TEXT = "Other devices are read only in this version: nothing was changed.";
/** T9b: inside an archive (A): a generic one is read-only; an app session takes Add photos / Add snip only in Run 1. */
export const ARCHIVE_READ_ONLY_TEXT = "This archive is read-only: Jolt adds photos and snips to an app session only.";
export const SESSION_READ_ONLY_TEXT = "Read-only inside a session archive in this version: use Add photos or Add snip.";
/** At most this many archives stay open in memory for Back and Forward (A). */
const MAX_OPEN_ARCHIVES = 4;
export const OFFLINE_TEXT = "Netting is offline: nothing was copied. Try again when it is back.";
/** A placeholder file the page writes and trashes to make an empty folder on This PC (the Agent has no local mkdir, ISSUES 21). */
export const FOLDER_PLACEHOLDER = ".jolt-new-folder";

export interface TabInfo {
  id: string;
  title: string;
  path: string;
  /** R2-2: the pick request this tab answers (null: an ordinary tab). */
  request: string | null;
  back: string[];
  forward: string[];
}

/** A source with nothing behind it (the unit tests that render the shell alone). */
const NO_API: SharedApi = new Proxy({} as SharedApi, {
  get: () => () => Promise.reject(new ApiError(0, "agent_unreachable", "No Netting Agent.")),
});

const WRITES = new Set(["put", "mkdir", "move", "copy", "trash", "restore"]);

/** The api with every write refused while `offline()` (no request leaves the page, SPEC J2). */
function guard(api: SharedApi, offline: () => boolean): SharedApi {
  return new Proxy(api, {
    get(target, prop: string) {
      const fn = (target as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[prop];
      if (!WRITES.has(prop)) return fn;
      return (...a: unknown[]) => (offline() ? Promise.reject(new ApiError(503, "offline", "Netting is offline: nothing was changed.")) : fn.apply(target, a));
    },
  });
}

const textOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const MAX_PREVIEW_TEXT = 2 * 1024 * 1024;
const MAX_PREVIEW_IMAGE = 20 * 1024 * 1024;

export interface ExplorerOptions {
  /** R2-2: the user pressed a request tab's ✕: the caller cancels the request and closes the tab (closeRequestTab). */
  onRequestTabClosed?: (requestId: string) => void;
}

export function useExplorer(source: ExplorerSource | undefined, netting: NettingNow, opts: ExplorerOptions = {}) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const offline = netting === "unreachable";
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const api = useMemo(() => guard(source?.api ?? NO_API, () => offlineRef.current), [source]);
  const local = source?.local;

  // ---- tabs and navigation ----
  const tabSeq = useRef(1);
  // R2-2: `req[i]` is the pick request tab i answers (null for an ordinary tab).
  const [tabs, setTabs] = useState<{ ids: string[]; req: (string | null)[]; t: Tabs<string> }>(() => ({ ids: ["tab-1"], req: [null], t: createTabs(ROOT) }));
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const nav = activeNav(tabs.t);
  const current = nav.current;
  const currentRef = useRef(current);
  currentRef.current = current;

  // ---- This PC and the devices ----
  const [pcInfo, setPcInfo] = useState<LocalInfo | null>(null);
  const pcRef = useRef(pcInfo);
  pcRef.current = pcInfo;
  const [devices, setDevices] = useState<Device[]>([]);
  const devicesRef = useRef(devices);
  devicesRef.current = devices;

  // ---- lists ----
  const cache = useRef(new Map<string, Item[]>());
  const [cacheTick, setCacheTick] = useState(0);
  const [shownState, setShown] = useState<{ path: string; items: Item[] }>({ path: ROOT, items: [] });
  // A folder whose last list is known is on screen in the same render its tab or location comes to the front.
  const known = shownState.path === current ? undefined : cache.current.get(current);
  const shown = known ? { path: current, items: known } : shownState;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const loads = useRef(new Map<string, number>());
  // T9b: the archives opened like folders, by the Shared path of the file; a location under one is read from its bytes.
  const archives = useRef(new Map<string, OpenArchive>());
  const [, setArchiveTick] = useState(0);

  const [memory, setMemory] = useState<ExplorerMemory>(() => source?.memory ?? emptyMemory());
  const [devNames, setNames] = useState<DeviceNames>(() => new Map());
  // This PC's own id -> name, also while Netting (and so /v1/devices) is unreachable.
  const names = useMemo<DeviceNames>(() => (pcInfo && !devNames.has(pcInfo.deviceId) ? new Map([...devNames, [pcInfo.deviceId, pcInfo.pc]]) : devNames), [devNames, pcInfo]);
  const namesRef = useRef(names);
  namesRef.current = names;
  const thisPc = pcInfo?.pc ?? "this PC";
  const thisPcRef = useRef(thisPc);
  thisPcRef.current = thisPc;
  const offlineDevices = useMemo(() => devices.filter((d) => !d.online && d.id !== pcInfo?.deviceId).map((d) => d.name), [devices, pcInfo]);

  const [selection, setSelection] = useState<string[]>([]);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const anchor = useRef<string | null>(null);
  const [view, setView] = useState<"list" | "grid">("list");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Item[] | null>(null);
  const [clip, setClip] = useState<{ mode: "cut" | "copy"; items: Item[] } | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [sections, setSections] = useState<Record<SectionKey, boolean>>({ frequent: true, history: false, shared: true, pc: true, devices: true });
  const [trashLog, setTrashLog] = useState<TrashEntry[]>([]);
  const [open, setOpen] = useState<OpenFile | null>(null);
  const baseTexts = useRef(new Map<string, { version: number | undefined; text: string }>());
  const [nameBox, setNameBox] = useState<NameBox | null>(null);
  const [moveBox, setMoveBox] = useState<{ initial: string } | null>(null);
  const [trashBox, setTrashBox] = useState(false);
  const [conflicts, setConflicts] = useState<ConflictBox[]>([]);
  const [status, setStatus] = useState<Toast | null>(null);
  const [alertMsg, setAlertMsg] = useState<Toast | null>(null);
  const [askBox, setAskBox] = useState<AskBox | null>(null);
  const [keyfileLog, setKeyfileLog] = useState<KeyfileEntry[]>([]);
  const drag = useRef<DragLoad | null>(null);
  const toastSeq = useRef(0);

  const say = useCallback((text: string) => setStatus({ id: ++toastSeq.current, text }), []);
  const warn = useCallback((text: string) => setAlertMsg({ id: ++toastSeq.current, text }), []);
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus((s) => (s?.id === status.id ? null : s)), 4000);
    return () => clearTimeout(t);
  }, [status]);
  useEffect(() => {
    if (!alertMsg) return;
    const t = setTimeout(() => setAlertMsg((s) => (s?.id === alertMsg.id ? null : s)), 6000);
    return () => clearTimeout(t);
  }, [alertMsg]);

  // ---- memory: saved on every change (localStorage, or explorer.json through the main process) ----
  const firstMemory = useRef(true);
  useEffect(() => {
    if (firstMemory.current) {
      firstMemory.current = false;
      return;
    }
    source?.saveMemory(memory);
  }, [memory, source]);

  // ---- sides: where a location is, and how it is read and written ----
  const sideOfLoc = useCallback((loc: string): Side => {
    const pc = pcOf(loc);
    if (pc === null) return "shared";
    return pc === thisPcRef.current ? "pc" : "device";
  }, []);
  const deviceOf = useCallback((loc: string): Device | undefined => {
    const pc = pcOf(loc);
    return pc === null ? undefined : devicesRef.current.find((d) => d.name === pc && d.id !== pcRef.current?.deviceId);
  }, []);
  const needLocal = useCallback(() => {
    if (!local) throw new ApiError(0, "agent_unreachable", "This PC is not reachable: the Netting Agent did not answer.");
    return local;
  }, [local]);
  const needDevice = useCallback(
    (loc: string): Device => {
      const d = deviceOf(loc);
      if (!d) throw new ApiError(404, "not_found", `${pcOf(loc) ?? "That device"} is not one of the other PCs Jolt knows.`);
      return d;
    },
    [deviceOf],
  );

  /** A folder's items with `path` = their location (`pc-1:/a/b.txt` for a PC); `stale`: a device's last-known list. */
  const listLoc = useCallback(
    async (loc: string): Promise<{ items: Item[]; stale?: boolean }> => {
      const inArchive = locate(archives.current, loc);
      if (inArchive) {
        const items = archiveItems(inArchive.archive, inArchive.inner);
        if (!items) throw new ApiError(404, "not_found", `There is no folder ${inArchive.inner} in ${nameOf(inArchive.archive.path)}.`);
        return { items };
      }
      const side = sideOfLoc(loc);
      if (side === "shared") return { items: await api.list(loc) };
      const pc = pcOf(loc)!;
      if (side === "pc") {
        const items = await needLocal().list(innerOf(loc));
        return { items: items.filter((i) => !isProtectedRel(i.path)).map((i) => ({ ...i, path: `${pc}:${i.path}` })) };
      }
      const r = await api.peerList(needDevice(loc).id, innerOf(loc));
      return { items: r.items.map((i) => ({ ...i, path: `${pc}:${i.path}` })), stale: r.stale };
    },
    [api, sideOfLoc, needLocal, needDevice],
  );
  const readLoc = useCallback(
    (loc: string): Promise<Uint8Array> => {
      const inArchive = locate(archives.current, loc);
      if (inArchive) {
        const bytes = inArchive.archive.files.get(inArchive.inner);
        return bytes ? Promise.resolve(bytes) : Promise.reject(new ApiError(404, "not_found", `${nameOf(loc)} is not in ${nameOf(inArchive.archive.path)}.`));
      }
      const side = sideOfLoc(loc);
      if (side === "shared") return api.read(loc);
      if (side === "pc") return needLocal().read(innerOf(loc));
      return api.peerRead(needDevice(loc).id, innerOf(loc));
    },
    [api, sideOfLoc, needLocal, needDevice],
  );
  const writeLoc = useCallback(
    async (loc: string, bytes: Uint8Array): Promise<void> => {
      if (locate(archives.current, loc)) throw new ApiError(403, "read_only", ARCHIVE_READ_ONLY_TEXT);
      const side = sideOfLoc(loc);
      if (side === "shared") await api.put(loc, bytes);
      else if (side === "pc") await needLocal().write(innerOf(loc), bytes);
      else throw new ApiError(403, "read_only", READ_ONLY_TEXT);
    },
    [api, sideOfLoc, needLocal],
  );
  const mkdirLoc = useCallback(
    async (loc: string): Promise<void> => {
      if (locate(archives.current, loc)) throw new ApiError(403, "read_only", ARCHIVE_READ_ONLY_TEXT);
      const side = sideOfLoc(loc);
      if (side === "shared") await api.mkdir(loc);
      else if (side === "pc") {
        // The Agent has no local mkdir (A, ISSUES 21): a placeholder written into the folder makes it, then goes to the Recycle Bin.
        const l = needLocal();
        const placeholder = `${innerOf(join(loc, FOLDER_PLACEHOLDER))}`;
        await l.write(placeholder, new Uint8Array());
        await l.trash(placeholder);
      } else throw new ApiError(403, "read_only", READ_ONLY_TEXT);
    },
    [api, sideOfLoc, needLocal],
  );
  const trashLoc = useCallback(
    async (loc: string): Promise<void> => {
      if (locate(archives.current, loc)) throw new ApiError(403, "read_only", ARCHIVE_READ_ONLY_TEXT);
      const side = sideOfLoc(loc);
      if (side === "shared") {
        const t = await api.trash(loc);
        setTrashLog((log) => [{ id: t.id, name: nameOf(loc), path: loc }, ...log]);
      } else if (side === "pc") await needLocal().trash(innerOf(loc));
      else throw new ApiError(403, "read_only", READ_ONLY_TEXT);
    },
    [api, sideOfLoc, needLocal],
  );

  // ---- loading folders ----
  const reloadDevice = useRef<(name: string) => void>(() => undefined);
  const refreshDevices = useCallback(async () => {
    try {
      const list = await api.devices();
      const before = new Map(devicesRef.current.map((d) => [d.name, d.online]));
      devicesRef.current = list;
      setDevices(list);
      setNames(deviceNames(list));
      for (const d of list) if (before.has(d.name) && before.get(d.name) !== d.online) reloadDevice.current(d.name);
    } catch {
      /* keep the names we have */
    }
  }, [api]);

  const load = useCallback(
    async (path: string): Promise<Item[] | null> => {
      const seq = (loads.current.get(path) ?? 0) + 1;
      loads.current.set(path, seq);
      try {
        if (pcOf(path) !== null && !pcRef.current && local) {
          const info = await local.info();
          pcRef.current = info;
          thisPcRef.current = info.pc;
          setPcInfo(info);
        }
        if (sideOfLoc(path) === "device" && !deviceOf(path)) await refreshDevices();
        const { items } = await listLoc(path);
        if (loads.current.get(path) !== seq) return items;
        cache.current.set(path, items);
        setCacheTick((n) => n + 1);
        if (items.some((i) => !namesRef.current.has(i.sourceDevice))) await refreshDevices();
        if (currentRef.current === path) setShown({ path, items });
        return items;
      } catch {
        if (loads.current.get(path) === seq && currentRef.current === path && shownRef.current.path !== path) {
          setShown({ path, items: cache.current.get(path) ?? [] });
        }
        return null;
      }
    },
    [listLoc, refreshDevices, sideOfLoc, deviceOf, local],
  );
  reloadDevice.current = (name: string) => {
    for (const p of cache.current.keys()) if (pcOf(p) === name) void load(p);
    if (pcOf(currentRef.current) === name) void load(currentRef.current);
  };

  // This PC: the Agent's device name and Local root, asked until the Agent answers; then its root's folders (the tree).
  useEffect(() => {
    if (!local) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      local.info().then(
        (info) => {
          if (!live) return;
          pcRef.current = info;
          thisPcRef.current = info.pc;
          setPcInfo(info);
          void load(`${info.pc}:/`);
        },
        () => {
          if (live) timer = setTimeout(ask, 2000);
        },
      );
    };
    ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [local, load]);

  // The devices' online marks follow core within a few seconds (the Agent's stream carries no device events, A).
  useEffect(() => {
    if (netting !== "connected") return;
    // Not while the window is hidden (review r1 nit 4).
    const t = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) void refreshDevices();
    }, 2000);
    return () => clearInterval(t);
  }, [netting, refreshDevices]);

  // The folder in front: its last known list at once, then a fresh one.
  useEffect(() => {
    const known = cache.current.get(current);
    if (known) setShown({ path: current, items: known });
    void load(current);
    // The tree shows the way to the folder in front.
    const up = ancestors(current).slice(0, -1);
    if (up.length) setExpanded((e) => (up.every((p) => e.has(p)) ? e : new Set([...e, ...up])));
  }, [current, load]);

  // A new folder on screen: nothing selected.
  useEffect(() => {
    setSelection([]);
    anchor.current = null;
  }, [shown.path]);

  // T8: a host app's `open`: the item's folder comes to the front, and the item is selected once its row is listed.
  const [reveal, setReveal] = useState<{ folder: string; name: string } | null>(null);
  useEffect(() => {
    if (!reveal || shown.path !== reveal.folder || !shown.items.some((i) => i.name === reveal.name)) return;
    anchor.current = reveal.name;
    setSelection([reveal.name]);
    setReveal(null);
  }, [reveal, shown]);

  // Netting back (or first reached): the folder in front, the tree's root and the device names are read again.
  useEffect(() => {
    if (netting !== "connected") return;
    void refreshDevices();
    void load(currentRef.current);
    if (currentRef.current !== ROOT) void load(ROOT);
    for (const p of cache.current.keys()) if (p !== ROOT && p !== currentRef.current && sideOfLoc(p) !== "pc") void load(p);
  }, [netting, load, refreshDevices, sideOfLoc]);

  // Live updates: the Agent's item.changed (core fs.changed, or a change of This PC with its OS path). Reload the folder in
  // front when the change is in it, and any other folder we know whose entry changed (the tree). A few events in a row (a
  // move sends two) make one reload.
  useEffect(() => {
    if (!source) return;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const soon = (path: string) => {
      if (timers.has(path)) return;
      timers.set(
        path,
        setTimeout(() => {
          timers.delete(path);
          void load(path);
        }, 60),
      );
    };
    const off = source.onChanged((raw) => {
      const front = currentRef.current;
      if (!raw) {
        soon(front);
        return;
      }
      const info = pcRef.current;
      const p = (info && displayPath(info.pc, info.root, raw)) || raw;
      if (under(p, front)) soon(front);
      const parent = parentOf(p);
      if (parent !== front && cache.current.has(parent)) soon(parent);
      if (p !== front && cache.current.has(p)) soon(p);
    });
    return () => {
      off();
      for (const t of timers.values()) clearTimeout(t);
    };
  }, [source, load]);

  // ---- search ----
  const shownSide = sideOfLoc(shown.path);
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      return;
    }
    let live = true;
    // This PC and the devices: the folder on screen, by name (Netting's search is Shared's).
    if (shownSide !== "shared") {
      const needle = q.toLowerCase();
      setResults(shownRef.current.items.filter((i) => i.name.toLowerCase().includes(needle)));
      return;
    }
    const t = setTimeout(() => {
      api.search(q).then(
        (items) => live && setResults(items.filter((i) => i.kind === "file")),
        () => live && setResults([]),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, api, shownSide]);

  // ---- what the files column lists ----
  const rows = useMemo(() => (results ? sortItems(results, sort.key, sort.dir, names) : sortItems(shown.items, sort.key, sort.dir, names)), [results, shown.items, sort, names]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const selectedItems = useMemo(() => rows.filter((r) => selection.includes(r.name)), [rows, selection]);
  const selectedRef = useRef(selectedItems);
  selectedRef.current = selectedItems;

  // ---- Open: the selected file's last save ----
  const single = selectedItems.length === 1 && selectedItems[0]!.kind === "file" ? selectedItems[0]! : null;
  const openKey = single ? `${single.path}@${single.version ?? 0}@${single.modifiedAt}` : "";
  useEffect(() => {
    if (!single) {
      setOpen(null);
      return;
    }
    const item = single;
    const kind = fileKind(item.name);
    let live = true;
    let url: string | undefined;
    if ((kind === "text" && item.size <= MAX_PREVIEW_TEXT) || (kind === "image" && item.size <= MAX_PREVIEW_IMAGE)) {
      setOpen({ item, kind, loading: true });
      readLoc(item.path).then(
        (bytes) => {
          if (!live) return;
          if (kind === "text") {
            const text = new TextDecoder().decode(bytes);
            baseTexts.current.set(item.path, { version: item.version, text });
            setOpen({ item, kind, loading: false, text });
          } else {
            url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: item.mime }));
            setOpen({ item, kind, loading: false, url });
          }
        },
        (e) => live && setOpen({ item, kind, loading: false, error: textOf(e) }),
      );
    } else setOpen({ item, kind: kind === "image" || kind === "text" ? "other" : kind, loading: false });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
    // openKey stands for `single`.
  }, [openKey, readLoc]);

  // ---- navigation actions ----
  const go = useCallback((path: string) => {
    if (!isLocation(path)) return;
    setTabs((s) => {
      const t = navigateActive(s.t, path);
      return t === s.t ? s : { ...s, t };
    });
    // An archive and its folders add nothing to History or Frequent (A, T9b).
    if (path !== currentRef.current && !isRoot(path) && !locate(archives.current, path)) setMemory((m) => recordOpen(m, toActive(path)));
    setQuery("");
  }, []);
  /** T8: show the Shared item at `path` (its folder in front, the item selected). */
  const revealItem = useCallback(
    (path: string) => {
      if (!isSharedPath(path) || path === ROOT) return;
      const folder = parentOf(path);
      setReveal({ folder, name: nameOf(path) });
      setQuery("");
      go(folder);
      void load(folder);
    },
    [go, load],
  );
  const back = useCallback(() => setTabs((s) => ({ ...s, t: backActive(s.t) })), []);
  const forward = useCallback(() => setTabs((s) => ({ ...s, t: forwardActive(s.t) })), []);
  const up = useCallback(() => {
    if (!isRoot(currentRef.current)) go(parentOf(currentRef.current));
  }, [go]);
  const refresh = useCallback(() => {
    void load(currentRef.current);
    void refreshDevices();
  }, [load, refreshDevices]);
  const newTab = useCallback(() => {
    setTabs((s) => ({ ids: [...s.ids, `tab-${++tabSeq.current}`], req: [...s.req, null], t: openTab(s.t, ROOT) }));
    setQuery("");
  }, []);
  const pickTab = useCallback((i: number) => setTabs((s) => ({ ...s, t: selectTab(s.t, i) })), []);
  /** Closes the tab with this id (none: nothing). */
  const dropTab = useCallback((id: string) => {
    setTabs((s) => {
      const i = s.ids.indexOf(id);
      if (i < 0) return s;
      if (s.ids.length === 1) return { ids: [`tab-${++tabSeq.current}`], req: [null], t: closeTab(s.t, i, ROOT) };
      return { ids: s.ids.filter((_, j) => j !== i), req: s.req.filter((_, j) => j !== i), t: closeTab(s.t, i, ROOT) };
    });
  }, []);
  const closeTabAt = useCallback(
    (i: number) => {
      const s = tabsRef.current;
      const id = s.ids[i];
      if (id === undefined) return;
      const request = s.req[i] ?? null;
      // R2-2: a request tab's ✕ cancels its request; the caller closes the tab (review r1: a cancel that fails keeps the
      // request and brings its tab back; a ✕ during Open in waits for it).
      const onClosed = optsRef.current.onRequestTabClosed;
      if (request && onClosed) {
        onClosed(request);
        return;
      }
      dropTab(id);
    },
    [dropTab],
  );
  /** R2-2: a new tab in front for the pick request `requestId`, at `start` when it can be listed, else at the Shared root.
   *  One tab per request: nothing happens when it has one, or when `wanted()` says the request is gone meanwhile. */
  const openRequestTab = useCallback(
    async (requestId: string, start: string | undefined, wanted: () => boolean = () => true) => {
      if (tabsRef.current.req.includes(requestId)) return;
      let at = ROOT;
      const loc = start && start !== ROOT ? start.replace(/(.)\/+$/, "$1") : undefined;
      if (loc && isLocation(loc) && !isRoot(loc) && !locate(archives.current, loc)) {
        const items = await load(loc);
        if (items) at = loc;
      }
      if (!wanted()) return;
      setTabs((s) => (s.req.includes(requestId) ? s : { ids: [...s.ids, `tab-${++tabSeq.current}`], req: [...s.req, requestId], t: openTab(s.t, at) }));
      setQuery("");
    },
    [load],
  );
  /** R2-2: the request's tab closes (answered, cancelled or closed by the host); nothing is sent. */
  const closeRequestTab = useCallback(
    (requestId: string) => {
      const s = tabsRef.current;
      const i = s.req.indexOf(requestId);
      if (i >= 0) dropTab(s.ids[i]!);
    },
    [dropTab],
  );
  /** R2-2: brings the request's tab to the front. */
  const showRequestTab = useCallback((requestId: string) => {
    setTabs((s) => {
      const i = s.req.indexOf(requestId);
      return i < 0 ? s : { ...s, t: selectTab(s.t, i) };
    });
  }, []);

  const fail = useCallback(
    (e: unknown, what: string) => {
      if (e instanceof ApiError && e.code === "offline") return;
      warn(`${what}: ${textOf(e)}`);
    },
    [warn],
  );

  // ---- T9b: archives open like folders ----
  /** A .jolt or .zip file of Shared (not one inside an archive) opens like a folder. */
  const opensAsArchive = useCallback(
    (item: Item): boolean => item.kind === "file" && isArchiveName(item.name) && sideOfLoc(item.path) === "shared" && !locate(archives.current, item.path),
    [sideOfLoc],
  );
  const putArchive = useCallback((a: OpenArchive) => {
    const map = archives.current;
    map.delete(a.path);
    map.set(a.path, a);
    for (const p of map.keys()) {
      if (map.size <= MAX_OPEN_ARCHIVES) break;
      if (p !== a.path && !under(currentRef.current, p)) map.delete(p);
    }
    setArchiveTick((n) => n + 1);
  }, []);
  /** The lists of an archive's folders the page knows, read again from its bytes. */
  const relistArchive = useCallback(
    (path: string) => {
      for (const p of [...cache.current.keys()]) if (p === path || p.startsWith(`${path}/`)) void load(p);
      if (under(currentRef.current, path)) void load(currentRef.current);
    },
    [load],
  );
  /** Reads the file once (GET), at the version of the folder's last listing; a refused archive shows an alert and opens nothing. */
  const openArchive = useCallback(
    async (item: Item) => {
      if (offlineRef.current) {
        warn(`Netting is offline: ${item.name} cannot be opened until it is back.`);
        return;
      }
      if (item.size > MAX_ARCHIVE_BYTES) {
        warn(`Jolt can't open ${item.name}: it is larger than Jolt reads at once (512 MB).`);
        return;
      }
      let a: OpenArchive;
      try {
        const bytes = await api.read(item.path);
        a = openArchiveBytes(item, bytes, item.version);
      } catch (e) {
        if (e instanceof ApiError) fail(e, `Open ${item.name}`);
        else warn(refusalText(item.name, e));
        return;
      }
      for (const p of [...cache.current.keys()]) if (p === item.path || p.startsWith(`${item.path}/`)) cache.current.delete(p);
      putArchive(a);
      go(item.path);
    },
    [api, fail, warn, go, putArchive],
  );

  // ---- selection ----
  const clickItem = useCallback(
    (item: Item, mods: { ctrl: boolean; shift: boolean; selectOnly?: boolean }) => {
      if (opensAsArchive(item) && !mods.ctrl && !mods.shift && !mods.selectOnly) {
        void openArchive(item);
        return;
      }
      if (item.kind === "folder" && !mods.ctrl && !mods.shift && !mods.selectOnly) {
        // A plain click opens a folder, always (contract section 3); Ctrl-click selects it without opening (section 4).
        go(item.path);
        return;
      }
      const list = rowsRef.current.map((r) => r.name);
      if (mods.shift && anchor.current && list.includes(anchor.current)) {
        const a = list.indexOf(anchor.current);
        const b = list.indexOf(item.name);
        const [lo, hi] = a < b ? [a, b] : [b, a];
        setSelection(list.slice(lo, hi + 1));
        return;
      }
      if (mods.ctrl) {
        // Ctrl-click adds or removes one row. The range start of Shift-click stays where the selection began, unless there
        // is none or that row was just removed (A, ISSUES 15).
        const sel = selectionRef.current;
        const removing = sel.includes(item.name);
        if (!anchor.current || !sel.includes(anchor.current) || (removing && anchor.current === item.name)) anchor.current = removing ? null : item.name;
        setSelection((cur) => (cur.includes(item.name) ? list.filter((n) => cur.includes(n) && n !== item.name) : list.filter((n) => cur.includes(n) || n === item.name)));
      } else {
        anchor.current = item.name;
        setSelection([item.name]);
      }
    },
    [go, opensAsArchive, openArchive],
  );

  // ---- writes (Shared: never while offline; another device: never) ----
  const afterWrite = useCallback(
    (...folders: string[]) => {
      const set = new Set([currentRef.current, ...folders]);
      for (const f of set) void load(f);
    },
    [load],
  );

  const listed = (folder: string) => cache.current.get(folder) ?? [];
  /** The folder in front cannot be written: Shared while Netting is unreachable, or another device (read only). */
  const frontBlocked = useCallback(() => {
    const side = sideOfLoc(currentRef.current);
    return side === "device" || (side === "shared" && offlineRef.current) || !!locate(archives.current, currentRef.current);
  }, [sideOfLoc]);

  const commitName = useCallback(
    async (box: NameBox, value: string) => {
      if (frontBlocked()) return;
      const problem = nameProblem(value);
      if (problem) {
        warn(problem);
        return;
      }
      const name = value.trim();
      setNameBox(null);
      if (box.mode === "rename") {
        const item = box.target!;
        if (name === item.name) return;
        const folder = parentOf(item.path);
        try {
          if (sideOfLoc(item.path) === "pc") {
            if (listed(folder).some((i) => i.name === name)) throw new ApiError(409, "exists", "exists");
            await needLocal().rename(innerOf(item.path), name);
          } else await api.move(item.path, join(folder, name));
          setSelection([name]);
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) warn(`“${name}” already exists in this folder. Nothing was renamed.`);
          else fail(e, "Rename");
        }
        afterWrite(folder);
        return;
      }
      const folder = currentRef.current;
      if (listed(folder).some((i) => i.name === name)) {
        warn(`“${name}” already exists in this folder.`);
        return;
      }
      try {
        if (box.mode === "folder") await mkdirLoc(join(folder, name));
        else await writeLoc(join(folder, name), new TextEncoder().encode(`# ${name.replace(/\.(md|markdown)$/i, "")}\n`));
        if (currentRef.current === folder) {
          setSelection([name]);
          anchor.current = name;
        }
      } catch (e) {
        fail(e, box.mode === "folder" ? "New folder" : "New Markdown file");
      }
      afterWrite(folder);
    },
    [api, afterWrite, fail, warn, frontBlocked, sideOfLoc, needLocal, mkdirLoc, writeLoc],
  );

  const startNew = useCallback(
    (mode: "folder" | "markdown") => {
      if (frontBlocked()) return;
      setNameBox({ mode, initial: mode === "folder" ? "New folder" : "Untitled.md" });
    },
    [frontBlocked],
  );

  const startRename = useCallback(() => {
    if (frontBlocked() || selectedRef.current.length !== 1) return;
    const target = selectedRef.current[0]!;
    setNameBox({ mode: "rename", initial: target.name, target });
  }, [frontBlocked]);

  const deleteSelected = useCallback(async () => {
    if (frontBlocked()) return;
    const items = selectedRef.current;
    if (items.length === 0) return;
    const gone = new Set(items.map((i) => i.path));
    setShown((s) => ({ path: s.path, items: s.items.filter((i) => !gone.has(i.path)) }));
    setResults((r) => (r ? r.filter((i) => !gone.has(i.path)) : r));
    setSelection([]);
    for (const item of items) {
      try {
        await trashLoc(item.path);
      } catch (e) {
        fail(e, `Delete ${item.name}`);
      }
    }
    afterWrite(...items.map((i) => parentOf(i.path)));
  }, [afterWrite, fail, frontBlocked, trashLoc]);

  const restore = useCallback(
    async (entry: TrashEntry) => {
      if (offlineRef.current) return;
      try {
        await api.restore(entry.id);
        setTrashLog((log) => log.filter((e) => e.id !== entry.id));
        say(`${entry.name} is back in ${parentOf(entry.path) === ROOT ? "Shared" : nameOf(parentOf(entry.path))}.`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) warn(`“${entry.name}” already exists where it came from. Move that one away first.`);
        else fail(e, "Restore");
      }
      afterWrite(parentOf(entry.path));
    },
    [api, afterWrite, fail, say, warn],
  );

  const cutOrCopy = useCallback(
    (mode: "cut" | "copy") => {
      const items = selectedRef.current;
      if (items.length === 0) return;
      if (locate(archives.current, items[0]!.path)) {
        warn(ARCHIVE_READ_ONLY_TEXT);
        return;
      }
      if (mode === "cut" && sideOfLoc(items[0]!.path) === "device") {
        warn(READ_ONLY_TEXT);
        return;
      }
      setClip({ mode, items: [...items] });
      say(`${items.length === 1 ? items[0]!.name : `${items.length} items`} ${mode === "cut" ? "cut" : "copied"}: Paste puts ${items.length === 1 ? "it" : "them"} in the folder you open.`);
    },
    [say, warn, sideOfLoc],
  );

  // ---- conflicts ----
  const showConflict = useCallback((view: ConflictView, perform: (choice: ConflictChoice) => Promise<void>): Promise<ConflictChoice> => {
    return new Promise((resolve) => {
      const box: ConflictBox = {
        view,
        busy: false,
        choose: (choice) => {
          if (box.busy) return;
          box.busy = true;
          // T9b: a .jolt's window closes on the choice (the work is reported by a toast or an alert, and a second 409 opens it
          // again); a plain file's window stays, busy, until the choice is done (T3).
          if (view.jolt) setConflicts((q) => q.filter((b) => b.view !== view));
          else setConflicts((q) => q.map((b) => (b === box ? { ...b, busy: true } : b)));
          void perform(choice).finally(() => {
            setConflicts((q) => q.filter((b) => b.view !== view));
            resolve(choice);
          });
        },
      };
      setConflicts((q) => [...q, box]);
    });
  }, []);


  /** A Shared write refused with 409 `conflict`: the Conflict window (T3 section 7) for `mine` against the version in Shared. */
  const conflictOnPut = useCallback(
    async (path: string, mine: { name: string; bytes: Uint8Array; modifiedAt: string }, current: Item, knownVersion: number | undefined, what: string): Promise<void> => {
      let theirs: Uint8Array;
      try {
        theirs = await api.read(path);
      } catch (err) {
        fail(err, what);
        return;
      }
      const pc = thisPcRef.current;
      const theirsPc = namesRef.current.get(current.sourceDevice) ?? current.sourceDevice;
      const view = conflictView(
        path,
        { name: mine.name, size: mine.bytes.byteLength, modifiedAt: mine.modifiedAt, from: fromLabel(pc, "jolt") },
        { name: current.name, size: current.size, modifiedAt: current.modifiedAt, from: itemFrom(current, namesRef.current) },
        mine.bytes,
        theirs,
      );
      const base = baseTexts.current.get(path);
      await showConflict(view, async (choice) => {
        if (choice === "cancel") return;
        try {
          const r = await performChoice(api, choice, {
            path,
            mine: mine.bytes,
            theirs,
            theirsVersion: current.version ?? 0,
            baseText: base && base.version === knownVersion ? base.text : "",
            pc,
            theirsPc,
          });
          if (r.trashed) setTrashLog((log) => [r.trashed!, ...log]);
        } catch (err) {
          fail(err, choice === "copy" ? "Save as a copy" : choice === "merge" ? "Merge" : "Overwrite");
        }
      });
    },
    [api, fail, showConflict],
  );

  // ---- T9b: Add photos / Add snip into an app-session .jolt, and its Conflict window (Update / Merge / Cancel) ----
  const saving = useRef(false);

  /** A .jolt save answered 409: Update (newest manifest.modified wins), Merge (mergeJolt) or Cancel (test/T9b-CONTRACT.md). */
  const joltConflict = useCallback(
    async (a: OpenArchive, mine: Uint8Array, current: Item, what: string): Promise<void> => {
      const name = nameOf(a.path);
      let theirs: Uint8Array;
      let theirsArc: OpenArchive;
      let mineArc: OpenArchive;
      try {
        theirs = await api.read(a.path);
      } catch (err) {
        fail(err, what);
        return;
      }
      try {
        theirsArc = openArchiveBytes(a.item, theirs, current.version);
        mineArc = openArchiveBytes(a.item, mine, a.version);
      } catch (err) {
        warn(refusalText(name, err));
        return;
      }
      const view: ConflictView = {
        path: a.path,
        mine: { name, size: mine.byteLength, modifiedAt: mineArc.modified, from: fromLabel(thisPcRef.current, "jolt") },
        theirs: { name, size: theirs.byteLength, modifiedAt: theirsArc.modified, from: itemFrom(current, namesRef.current) },
        merge: { ok: true },
        jolt: true,
      };
      let again: { a: OpenArchive; mine: Uint8Array; current: Item } | null = null;
      await showConflict(view, async (choice) => {
        if (choice === "cancel") return;
        try {
          if (choice === "update") {
            // Newest wins and the replaced version is kept (Grant's Update rule, review r1).
            if (Date.parse(mineArc.modified) > Date.parse(theirsArc.modified)) {
              // Mine is newer: only the version shown goes to Trash, then mine is written create-only (ifVersion=0): a file
              // that appeared at the path in between is never overwritten, and the window opens again for it (ISSUES 25).
              const now = await api.stat(a.path);
              if (now.version !== current.version) throw new ApiError(409, "conflict", `${name} was saved again while the window was open. Nothing was replaced.`, now);
              const t = await api.trash(a.path);
              setTrashLog((log) => [{ id: t.id, name, path: a.path }, ...log]);
              try {
                const item = await api.put(a.path, mine, 0);
                putArchive(withBytes(a, mine, item.version));
                say(`${name}: your version is newer and was saved; the other one is in Trash.`);
              } catch (err) {
                if (!(err instanceof ApiError && err.code === "conflict" && err.current)) throw err;
                again = { a, mine, current: err.current };
              }
            } else {
              // Theirs is newer (or as new): the path is not written; my version is kept in Trash as a copy beside it
              // (`name (<this PC>).jolt`, written create-only, then trashed, restorable), and the view shows theirs.
              const folder = parentOf(a.path);
              const names = new Set((await api.list(folder)).map((i) => i.name.toLowerCase()));
              const copy = join(folder, copyName(name, thisPcRef.current, (n) => names.has(n.toLowerCase())));
              await api.put(copy, mine, 0);
              const t = await api.trash(copy);
              setTrashLog((log) => [{ id: t.id, name: nameOf(copy), path: copy }, ...log]);
              putArchive(withBytes(a, theirs, current.version));
              say(`${name}: the other version is newer, so it is kept and shown. Your version is in Trash as ${nameOf(copy)}.`);
            }
          } else if (choice === "merge") {
            const device = namesRef.current.get(current.sourceDevice) ?? current.sourceDevice;
            let merged: Uint8Array;
            try {
              merged = mergeJolt(a.bytes, mine, theirs, { theirDevice: device }).bytes;
            } catch (err) {
              if (!(err instanceof Error && "code" in err && err.code === "bad_name")) throw err;
              merged = mergeJolt(a.bytes, mine, theirs, { theirDevice: "other PC" }).bytes;
            }
            try {
              const item = await api.put(a.path, merged, current.version);
              putArchive(withBytes(a, merged, item.version));
              say(`${name}: both versions were merged.`);
            } catch (err) {
              if (!(err instanceof ApiError && err.code === "conflict" && err.current)) throw err;
              // Saved again in between: the window opens again for the merge against the newest version.
              again = { a: withBytes(a, theirs, current.version), mine: merged, current: err.current };
            }
          }
        } catch (err) {
          fail(err, choice === "update" ? "Update" : "Merge");
        }
        relistArchive(a.path);
        afterWrite(parentOf(a.path));
      });
      const next = again as { a: OpenArchive; mine: Uint8Array; current: Item } | null;
      if (next) await joltConflict(next.a, next.mine, next.current, what);
    },
    // joltConflict calls itself for a second 409 (the latest closure is the same function).
    [api, fail, warn, say, showConflict, putArchive, relistArchive, afterWrite],
  );

  /** Writes the picked images into `assets/` of the app session in front, then one PUT with ifVersion (test/T9b-CONTRACT.md). */
  const addToArchive = useCallback(
    async (kind: "photo" | "snip", picked: PickedFile[]) => {
      const what = kind === "photo" ? "Add photos" : "Add snip";
      const at = locate(archives.current, currentRef.current);
      if (!at || !at.archive.writable || offlineRef.current || picked.length === 0 || saving.current) return;
      const list = kind === "snip" ? picked.slice(0, 1) : picked;
      const names = list.map((f) => cleanName(f.name));
      // Count, type and size again on the bytes themselves (the batch cap, review r1); the archive's total is addEntries' check.
      const problem = batchProblem(list.map((f, i) => ({ name: names[i]!, size: f.bytes.byteLength })), kind === "photo");
      if (problem) {
        warn(`${what}: ${problem}`);
        return;
      }
      const a = at.archive;
      const paths = assetPaths(a, names);
      saving.current = true;
      try {
        let next: Uint8Array;
        try {
          next = addEntries(a.bytes, list.map((f, i) => ({ path: paths[i]!, bytes: f.bytes, kind })), { modified: new Date().toISOString() });
        } catch (e) {
          warn(`${what}: ${textOf(e)}`);
          return;
        }
        try {
          const item = await api.put(a.path, next, a.version);
          putArchive(withBytes(a, next, item.version));
          say(`${paths.length === 1 ? nameOf(paths[0]!) : `${paths.length} images`} added to ${nameOf(a.path)}.`);
        } catch (e) {
          if (e instanceof ApiError && e.code === "conflict" && e.current) await joltConflict(a, next, e.current, what);
          else fail(e, what);
        }
        relistArchive(a.path);
        afterWrite(parentOf(a.path));
      } finally {
        saving.current = false;
      }
    },
    [api, fail, warn, say, putArchive, relistArchive, afterWrite, joltConflict],
  );

  /** Add photos (several) / Add snip (one): Electron asks the main process (image dialog); the browser build uses its input. */
  const addImages = useCallback(
    async (kind: "photo" | "snip"): Promise<"input" | "done"> => {
      const at = locate(archives.current, currentRef.current);
      if (!at?.archive.writable || offlineRef.current) return "done";
      if (!source?.pickImages) return "input";
      try {
        await addToArchive(kind, await source.pickImages(kind === "photo"));
      } catch (e) {
        fail(e, kind === "photo" ? "Add photos" : "Add snip");
      }
      return "done";
    },
    [source, addToArchive, fail],
  );

  // ---- T4: copy and move across the sides (test/T4-CONTRACT.md section 4) ----
  const askUser = useCallback((ask: Ask): Promise<string> => new Promise((resolve) => setAskBox({ ask, answer: (choice) => {
    setAskBox(null);
    resolve(choice);
  } })), []);

  const logKey = useCallback(
    (patterns: KeyPattern[], action: KeyfileEntry["action"]) => {
      const at = new Date().toISOString();
      const entries = patterns.map((pattern) => ({ at, pattern, action }));
      setKeyfileLog((log) => [...log, ...entries].slice(-1000));
      for (const e of entries) source?.reportKeyfile?.(e);
    },
    [source],
  );

  /** Every file and folder of the items, top item first (pre-order); `rel` is the path from the item's own folder. */
  const expand = useCallback(
    async (item: Item): Promise<{ src: string; rel: string; kind: "file" | "folder"; empty?: boolean }[]> => {
      if (item.kind === "file") return [{ src: item.path, rel: item.name, kind: "file" }];
      const out: { src: string; rel: string; kind: "file" | "folder"; empty?: boolean }[] = [];
      const walk = async (loc: string, rel: string, depth: number) => {
        if (depth > 32) throw new ApiError(400, "too_deep", `${item.name} has folders more than 32 deep.`);
        const { items } = await listLoc(loc);
        out.push({ src: loc, rel, kind: "folder", empty: items.length === 0 });
        for (const child of items) {
          if (child.kind === "folder") await walk(child.path, `${rel}/${child.name}`, depth + 1);
          else out.push({ src: child.path, rel: `${rel}/${child.name}`, kind: "file" });
        }
      };
      await walk(item.path, item.name, 0);
      return out;
    },
    [listLoc],
  );

  const pasteWithinShared = useCallback(
    async (mode: "cut" | "copy", items: Item[], folder: string) => {
      const taken = new Set(listed(folder).map((i) => i.name));
      for (const item of items) {
        const from = item.path;
        let name = nameOf(from);
        if (mode === "copy" && taken.has(name)) name = copyName(name, "copy", (n) => taken.has(n));
        const to = join(folder, name);
        try {
          if (mode === "cut") {
            if (to !== from) await api.move(from, to);
          } else await api.copy(from, to);
          taken.add(name);
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) warn(`“${name}” already exists in ${folder === currentRef.current ? "this folder" : nameOf(folder)}.`);
          else fail(e, mode === "cut" ? "Move" : "Paste");
        }
      }
      afterWrite(folder, ...items.map((i) => parentOf(i.path)));
    },
    [api, afterWrite, fail, warn],
  );

  /** Replace, a file over a file: the old version into the Trash of its side before the new bytes go in place. */
  const keepOldVersion = useCallback(
    async (dest: string, old: Item): Promise<"ok" | Item> => {
      const hidden = join(parentOf(dest), `.${nameOf(dest)}.replaced-${Date.now().toString(36)}`);
      if (sideOfLoc(dest) === "pc") {
        const l = needLocal();
        await l.write(innerOf(hidden), await l.read(innerOf(dest)));
        await l.trash(innerOf(hidden));
        return "ok";
      }
      const now = await api.stat(dest);
      if (now.version !== old.version) return now;
      await api.copy(dest, hidden);
      await trashLoc(hidden);
      return "ok";
    },
    [api, sideOfLoc, needLocal, trashLoc],
  );

  const sideLabel = (loc: string): string => (sideOfLoc(loc) === "shared" ? (loc === ROOT ? "Shared" : `Shared · ${nameOf(loc)}`) : nameOf(loc));

  /**
   * Copy or move `items` into the folder `target`. `how`: a drag (Shift held or not) or a Paste (after Cut or Copy).
   * Order of prompts (A): key-file warning -> Move question -> one clash prompt per clashing item; Cancel stops it all, and
   * nothing is written before the questions are answered. A move removes each original only after all of it was copied.
   */
  const transfer = useCallback(
    async (items: Item[], target: string, how: { drag: true; shift: boolean } | { drag: false; cut: boolean }, opts: { share?: boolean } = {}): Promise<boolean> => {
      if (items.length === 0 || !isLocation(target)) return false;
      if (locate(archives.current, target) || items.some((i) => locate(archives.current, i.path))) {
        warn(ARCHIVE_READ_ONLY_TEXT);
        return false;
      }
      const src = sideOfLoc(items[0]!.path);
      const tgt = sideOfLoc(target);
      const d = how.drag ? decideDrag({ source: src, target: tgt, shift: how.shift }) : decidePaste({ source: src, target: tgt, cut: how.cut });
      // Netting unreachable: nothing to or from Shared or another device leaves the page (J2).
      if (offlineRef.current && (src !== "pc" || tgt !== "pc")) {
        warn(OFFLINE_TEXT);
        return false;
      }
      if (d.action === "refuse") {
        warn(READ_ONLY_TEXT);
        return false;
      }
      if (src === "device") {
        const dev = deviceOf(items[0]!.path);
        if (!dev?.online) {
          warn(`${pcOf(items[0]!.path)} is offline: its files cannot be copied until it is back. Nothing was copied.`);
          return false;
        }
      }
      let list = items;
      if (src === tgt && d.action === "move") {
        const check = dropCheck(list.map((i) => ({ path: i.path, kind: i.kind })), target);
        if (check !== "ok") return false;
        list = list.filter((i) => parentOf(i.path) !== target);
        if (src === "shared") {
          await pasteWithinShared("cut", list, target);
          return true;
        }
      }
      if (src === "shared" && tgt === "shared") {
        await pasteWithinShared("copy", list, target);
        return true;
      }

      // The whole tree of what is copied, before anything is asked or written.
      let plan: { item: Item; entries: Awaited<ReturnType<typeof expand>> }[];
      try {
        plan = [];
        for (const item of list) plan.push({ item, entries: await expand(item) });
      } catch (e) {
        fail(e, "Copy");
        return false;
      }

      // J8: a key or secrets file going into Shared from outside it, also inside a folder.
      if (warnsKeyFiles(src, tgt)) {
        const files = plan.flatMap((p) => p.entries.filter((e) => e.kind === "file").map((e) => nameOf(e.src)));
        const patterns = files.map((n) => keyFilePattern(n)).filter((p): p is KeyPattern => p !== null);
        if (patterns.length > 0) {
          logKey(patterns, "warned");
          const choice = await askUser({ kind: "key", names: keyFileMatches(files).map((m) => m.name) });
          logKey(patterns, choice === "copy-anyway" ? "copy-anyway" : "cancelled");
          if (choice !== "copy-anyway") return false;
        }
      }

      const move = d.action === "move";
      if (d.confirm) {
        const n = list.length;
        const what = n === 1 ? list[0]!.name : `${n} items`;
        const choice = await askUser({
          kind: "move",
          title: `Move ${what} to ${sideLabel(target)}?`,
          text: `${what} ${n === 1 ? "is" : "are"} copied to ${sideLabel(target)} first. The original${n === 1 ? " is" : "s are"} removed after ${n === 1 ? "it is" : "they are"} copied.`,
        });
        if (choice !== "move") return false;
      }

      // Clashes against a fresh list of the target folder, one prompt per clashing item, in list order.
      let existing: string[] = [];
      const existingItem = new Map<string, Item>();
      try {
        const there = (await listLoc(target)).items;
        existing = there.map((i) => i.name);
        for (const i of there) existingItem.set(i.name.toLowerCase(), i);
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) {
          fail(e, "Copy");
          return false;
        }
      }
      const taken = [...existing];
      const clashing = new Set(findClashes(list.map((i) => i.name), existing).map((n) => n.toLowerCase()));
      const writes: { item: Item; entries: (typeof plan)[number]["entries"]; name: string; replace: boolean }[] = [];
      for (const p of plan) {
        const name = p.item.name;
        if (src === tgt && parentOf(p.item.path) === target) {
          // A copy into its own folder: a new name, as Copy/Paste in Shared does (T3).
          const fresh = copyName(name, "copy", (c) => taken.some((t) => t.toLowerCase() === c.toLowerCase()));
          taken.push(fresh);
          writes.push({ ...p, name: fresh, replace: false });
          continue;
        }
        if (!clashing.has(name.toLowerCase())) {
          taken.push(name);
          writes.push({ ...p, name, replace: false });
          continue;
        }
        const choice = (await askUser({ kind: "clash", name, folder: sideLabel(target) })) as ClashChoice;
        const r = resolveClash(name, taken, choice === "keep-both" || choice === "replace" ? choice : "skip");
        if (r.action === "skip") continue;
        taken.push(r.name);
        writes.push({ ...p, name: r.name, replace: !!r.replace });
      }

      let done = 0;
      try {
        if (opts.share && writes.length > 0) {
          try {
            await api.mkdir(target);
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 409)) throw e;
          }
        }
        for (const w of writes) {
          const dest = join(target, w.name);
          // Replace (contract section 5, review r1): the old version goes to the Trash of its side. A file over a file: a hidden
          // copy of the old bytes is trashed, then the new bytes are written in place (no moment without the file); in Shared
          // the write carries the version seen when the clash was found, so a change made since opens the Conflict window.
          // Anything else (a folder on either side): the old one is trashed first.
          const old = w.replace ? existingItem.get(w.name.toLowerCase()) : undefined;
          if (old && (old.kind !== "file" || w.item.kind !== "file")) await trashLoc(dest);
          else if (old) {
            const keep = await keepOldVersion(dest, old);
            if (keep !== "ok") {
              // Changed by another PC since the clash was found: the Conflict window; the original (of a move) stays.
              const bytes = await readLoc(w.item.path);
              await conflictOnPut(dest, { name: w.name, bytes, modifiedAt: w.item.modifiedAt }, keep, old.version, "Replace");
              continue;
            }
          }
          let conflicted = false;
          for (const e of w.entries) {
            const to = join(target, w.name + e.rel.slice(w.item.name.length));
            if (e.kind === "folder") {
              if (tgt === "shared") await mkdirLoc(to);
              else if (e.empty) await mkdirLoc(to);
            } else if (old && tgt === "shared") {
              const bytes = await readLoc(e.src);
              try {
                await api.put(to, bytes, old.version ?? 0);
              } catch (err) {
                if (!(err instanceof ApiError && err.code === "conflict" && err.current)) throw err;
                await conflictOnPut(to, { name: w.name, bytes, modifiedAt: w.item.modifiedAt }, err.current, old.version, "Replace");
                conflicted = true;
              }
            } else await writeLoc(to, await readLoc(e.src));
          }
          if (conflicted) continue;
          if (move) await trashLoc(w.item.path);
          done++;
        }
      } catch (e) {
        const left = move ? " The original was not removed." : "";
        warn(`${move ? "Move" : "Copy"} stopped: ${textOf(e)}${left}`);
        afterWrite(target, ...list.map((i) => parentOf(i.path)));
        return false;
      }
      if (move && how.drag === false) setClip(null);
      afterWrite(target, ...list.map((i) => parentOf(i.path)));
      if (opts.share && done > 0) say(`${done === 1 ? writes[0]!.name : `${done} items`} shared to Netting · Inbox`);
      else if (done > 0) say(`${done === 1 ? writes[0]!.name : `${done} items`} ${move ? "moved" : "copied"} to ${sideLabel(target)}.`);
      return done > 0;
    },
    [sideOfLoc, deviceOf, warn, say, fail, expand, listLoc, readLoc, writeLoc, mkdirLoc, trashLoc, askUser, logKey, pasteWithinShared, afterWrite, api, keepOldVersion, conflictOnPut],
  );

  const paste = useCallback(async () => {
    if (!clip || frontBlocked()) return;
    const folder = currentRef.current;
    if (sideOfLoc(clip.items[0]!.path) === "shared" && sideOfLoc(folder) === "shared") {
      await pasteWithinShared(clip.mode, clip.items, folder);
      if (clip.mode === "cut") setClip(null);
      return;
    }
    await transfer(clip.items, folder, { drag: false, cut: clip.mode === "cut" });
  }, [clip, frontBlocked, sideOfLoc, pasteWithinShared, transfer]);

  /** Share to Netting: a copy of the selected This PC items into Shared /Inbox (A: the original stays). */
  const shareSelected = useCallback(async () => {
    const items = selectedRef.current;
    if (items.length === 0 || sideOfLoc(items[0]!.path) !== "pc") return;
    await transfer(items, "/Inbox", { drag: false, cut: false }, { share: true });
  }, [sideOfLoc, transfer]);

  // Drag and drop: rows and tiles start it, sidebar rows and folder rows take it.
  const startDrag = useCallback((item: Item): DragLoad => {
    let items = selectedRef.current;
    if (!items.some((i) => i.path === item.path)) {
      anchor.current = item.name;
      setSelection([item.name]);
      items = [item];
    }
    const load: DragLoad = { items: [...items] };
    drag.current = load;
    return load;
  }, []);
  const endDrag = useCallback(() => {
    drag.current = null;
  }, []);
  const dragging = useCallback(() => drag.current !== null, []);
  const dropOn = useCallback(
    (target: string, shift: boolean) => {
      const load = drag.current;
      drag.current = null;
      if (!load) return;
      // A drop that did its work leaves nothing selected (A, ISSUES 21); a cancelled or refused one keeps the selection.
      void transfer(load.items, target, { drag: true, shift }).then((done) => {
        if (done) {
          setSelection([]);
          anchor.current = null;
        }
      });
    },
    [transfer],
  );

  const moveTo = useCallback(
    async (text: string): Promise<boolean> => {
      if (offlineRef.current) return false;
      const dest = parseDestination(text);
      if (!dest) {
        warn("Type a Shared folder, such as /Projects/Jolt.");
        return false;
      }
      const items = selectedRef.current;
      if (items.some((i) => locate(archives.current, i.path))) {
        warn(ARCHIVE_READ_ONLY_TEXT);
        return false;
      }
      let ok = true;
      for (const item of items) {
        if (parentOf(item.path) === dest) continue;
        try {
          await api.move(item.path, join(dest, item.name));
        } catch (e) {
          ok = false;
          if (e instanceof ApiError && e.status === 409) warn(`“${item.name}” already exists in ${dest}.`);
          else if (e instanceof ApiError && e.status === 404) warn(`There is no folder ${dest} in Shared.`);
          else fail(e, "Move");
        }
      }
      afterWrite(dest, ...items.map((i) => parentOf(i.path)));
      if (ok) setMoveBox(null);
      return ok;
    },
    [api, afterWrite, fail, warn],
  );

  const download = useCallback(async () => {
    if (offlineRef.current) return;
    const item = selectedRef.current.length === 1 ? selectedRef.current[0]! : null;
    if (!item || item.kind !== "file") {
      warn("Select one file to download.");
      return;
    }
    try {
      const bytes = await readLoc(item.path);
      if (source?.saveFile) {
        await source.saveFile(item.name, bytes);
        return;
      }
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: item.mime || "application/octet-stream" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = item.name;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      fail(e, "Download");
    }
  }, [readLoc, source, fail, warn]);

  const uploadFiles = useCallback(
    async (files: PickedFile[]) => {
      if (frontBlocked() || files.length === 0) return;
      const folder = currentRef.current;
      const listing = listed(folder);
      if (sideOfLoc(folder) === "pc") {
        // This PC: a local copy of each picked file, under a free name.
        const taken = listing.map((i) => i.name);
        for (const f of files) {
          const r = resolveClash(f.name, taken, "keep-both");
          if (r.action !== "write") continue;
          taken.push(r.name);
          try {
            await writeLoc(join(folder, r.name), f.bytes);
          } catch (e) {
            fail(e, `Add ${f.name}`);
          }
        }
        afterWrite(folder);
        return;
      }
      // J8 (review r1): a key or secrets file picked into Shared warns first; Cancel uploads nothing of the batch.
      const patterns = files.map((f) => keyFilePattern(f.name)).filter((p): p is KeyPattern => p !== null);
      if (patterns.length > 0) {
        logKey(patterns, "warned");
        const choice = await askUser({ kind: "key", names: keyFileMatches(files.map((f) => f.name)).map((m) => m.name) });
        logKey(patterns, choice === "copy-anyway" ? "copy-anyway" : "cancelled");
        if (choice !== "copy-anyway") return;
      }
      for (const f of files) {
        const path = join(folder, f.name);
        if (!isSharedPath(path)) {
          warn(`“${f.name}” is not a name Shared can hold.`);
          continue;
        }
        const known = listing.find((i) => i.name === f.name && i.kind === "file");
        try {
          await api.put(path, f.bytes, known?.version);
        } catch (e) {
          if (!(e instanceof ApiError && e.code === "conflict" && e.current)) {
            fail(e, `Add ${f.name}`);
            continue;
          }
          await conflictOnPut(path, f, e.current, known?.version, `Add ${f.name}`);
        }
      }
      afterWrite(folder);
    },
    [api, afterWrite, fail, warn, conflictOnPut, frontBlocked, sideOfLoc, writeLoc, askUser, logKey],
  );

  const addFiles = useCallback(async (): Promise<"input" | "done"> => {
    if (frontBlocked()) return "done";
    if (!source?.pick) return "input";
    try {
      await uploadFiles(await source.pick());
    } catch (e) {
      fail(e, "Add files");
    }
    return "done";
  }, [source, uploadFiles, fail, frontBlocked]);

  // resolveConflict (Electron): the main process asks, the window shows, the main process performs the choice.
  useEffect(() => {
    const c = source?.conflicts;
    if (!c) return;
    return c.onRequest((id, view) => {
      void showConflict(view, async (choice) => {
        try {
          const err = await c.answer(id, choice);
          if (err) warn(err);
        } catch (e) {
          fail(e, "Conflict");
        }
        afterWrite(parentOf(view.path));
      });
    });
  }, [source, showConflict, afterWrite, fail, warn]);

  // ---- sidebar ----
  const togglePinKey = useCallback((key: string) => {
    setMemory((m) => togglePin(m, key));
  }, []);
  const toggleSection = useCallback((k: SectionKey) => setSections((s) => ({ ...s, [k]: !s[k] })), []);
  const toggleTree = useCallback(
    (path: string) => {
      setExpanded((e) => {
        const n = new Set(e);
        if (n.has(path)) n.delete(path);
        else {
          n.add(path);
          if (!cache.current.has(path)) void load(path);
        }
        return n;
      });
    },
    [load],
  );
  const openKeyPath = useCallback((key: string) => go(fromActive(key)), [go]);

  /** The folders inside `path` the tree knows (its last list), by name; null when its list was never read. */
  const treeChildren = useCallback(
    (path: string): Item[] =>
      (cache.current.get(path) ?? []).filter((i) => i.kind === "folder").sort((a, b) => a.name.localeCompare(b.name)),
    // cacheTick: the tree re-reads the cache when a list arrives.
    [cacheTick],
  );
  const treeKnown = useCallback(
    (path: string): boolean => cache.current.has(path),
    [cacheTick],
  );

  const frequent = useMemo(() => frequentList(memory).map((e) => ({ key: e.key, name: nameOf(fromActive(e.key)), pinned: e.pinned })), [memory]);
  const history = useMemo(() => historyList(memory).map((k) => ({ key: k, name: nameOf(fromActive(k)) })), [memory]);

  const tabInfo: TabInfo[] = tabs.t.tabs.map((n, i) => ({
    id: tabs.ids[i]!,
    request: tabs.req[i] ?? null,
    title: n.current === ROOT ? "Shared" : nameOf(n.current),
    path: toActive(n.current),
    back: n.back.map(toActive),
    forward: n.forward.map(toActive),
  }));

  // ---- the folder on screen: its side, whether its list is current, the location suffix ----
  const otherDevices = useMemo(() => devices.filter((d) => d.id !== pcInfo?.deviceId), [devices, pcInfo]);
  const shownDevice = shownSide === "device" ? otherDevices.find((d) => d.name === pcOf(shown.path)) : undefined;
  const deviceOnline = (name: string): boolean => !offline && !!otherDevices.find((d) => d.name === name)?.online;
  const stale = shownSide === "shared" ? offline : shownSide === "device" ? !deviceOnline(pcOf(shown.path) ?? "") : false;
  const staleText = !stale
    ? null
    : shownSide === "device"
      ? `${pcOf(shown.path)} is offline · showing its last known file list${shownDevice ? ` (${dateText(shownDevice.lastSeen)})` : ""}`
      : "Netting is offline: showing its last known file list. Changes are off until it is back.";
  const suffix = shownSide === "pc" ? "this PC" : shownSide === "device" ? (stale ? "offline" : "Local over VPN") : offline ? "offline" : "Netting";

  /** README Status: Shared · on Netting, Local · this PC, Local · <device> (offline). */
  const statusOf = useCallback(
    (item: Item): string => {
      const side = sideOfLoc(item.path);
      if (side === "shared") return "Shared · on Netting";
      if (side === "pc") return "Local · this PC";
      const name = pcOf(item.path)!;
      return `Local · ${name}${deviceOnline(name) ? "" : " (offline)"}`;
    },
    [sideOfLoc, offline, otherDevices],
  );

  // T9b: the archive on screen (activePath's rule: only once its list is on screen).
  const shownArchive = locate(archives.current, shown.path)?.archive ?? null;
  const archive: ArchiveSummary | null = shownArchive ? { path: shownArchive.path, kind: shownArchive.kind, writable: shownArchive.writable } : null;
  const readOnlyReason = shownArchive ? (shownArchive.writable ? SESSION_READ_ONLY_TEXT : ARCHIVE_READ_ONLY_TEXT) : null;
  const writable = !shownArchive && (shownSide === "pc" || (shownSide === "shared" && !offline));
  const sel = selectedItems;
  const can = {
    back: canBack(nav),
    forward: canForward(nav),
    up: !isRoot(current),
    create: writable,
    add: writable,
    cut: writable && sel.length > 0,
    copy: !shownArchive && sel.length > 0,
    paste: writable && !!clip,
    rename: writable && sel.length === 1,
    // Share to Netting is for This PC's items (T4): a copy into Shared /Inbox.
    share: shownSide === "pc" && sel.length > 0,
    delete: writable && sel.length > 0,
    download: shownSide !== "pc" && !stale && sel.length === 1 && sel[0]!.kind === "file",
    move: shownSide === "shared" && writable && sel.length > 0,
    restore: shownSide === "shared" && writable,
    addImages: !!shownArchive?.writable && !offline,
  };

  return {
    netting,
    offline,
    tabs: tabInfo,
    activeTab: tabs.t.active,
    /** R2-2: the pick request of the tab in front (null: an ordinary tab). */
    activeRequest: tabs.req[tabs.t.active] ?? null,
    shownPath: shown.path,
    activePath: toActive(shown.path),
    shownSide,
    stale,
    staleText,
    suffix,
    rootPath: rootOf(shown.path),
    rows,
    searching: results !== null,
    query,
    setQuery,
    selection: rows.filter((r) => selection.includes(r.name)).map((r) => r.name),
    selectedItems: sel,
    view,
    setView,
    sort,
    setSort,
    names,
    thisPc,
    pcReady: pcInfo !== null,
    otherDevices,
    deviceOnline,
    offlineDevices,
    memory,
    frequent,
    history,
    isPinned: (key: string) => isPinned(memory, key),
    sections,
    toggleSection,
    expanded,
    toggleTree,
    treeChildren,
    treeKnown,
    sideOf: sideOfLoc,
    statusOf,
    open,
    can,
    nameBox,
    setNameBox,
    moveBox,
    setMoveBox,
    trashBox,
    setTrashBox,
    trashLog,
    conflict: conflicts[0] ?? null,
    ask: askBox,
    keyfileLog,
    status,
    alert: alertMsg,
    say,
    warn,
    // T6: the Clipboard panel saves through the same guarded api and asks for device names it does not know.
    api,
    refreshDevices,
    // actions
    go,
    revealItem,
    back,
    forward,
    up,
    refresh,
    newTab,
    pickTab,
    closeTab: closeTabAt,
    openRequestTab,
    closeRequestTab,
    showRequestTab,
    clickItem,
    togglePin: togglePinKey,
    openKey: openKeyPath,
    startNew,
    startRename,
    commitName,
    deleteSelected,
    restore,
    cutOrCopy,
    paste,
    shareSelected,
    transfer,
    startDrag,
    endDrag,
    dragging,
    dropOn,
    moveTo,
    download,
    addFiles,
    uploadFiles,
    // T9b
    archive,
    readOnlyReason,
    opensAsArchive,
    openArchive,
    addImages,
    addToArchive,
  };
}

export type Explorer = ReturnType<typeof useExplorer>;
