// SPDX-License-Identifier: AGPL-3.0-only
// T3: the Shared explorer's state and actions (README "Prototype layout", ticket T3, test/T3-CONTRACT.md sections 3–8).
// The UI (src/explorer/ui.tsx, src/shell/Shell.tsx) only renders what this hook holds and calls its actions; the logic
// that can be pure lives in history.ts, frequent.ts, merge.ts, resolve.ts and format.ts.
//
// What is on screen: `shown` is the folder whose list the files column shows. It changes only once that folder's list is
// there (a fresh one, or the last one known while Netting is offline), so activePath always matches the rows.
// Writes go through the Agent's /v1/core/* relay (api.ts); none is attempted while Netting is unreachable (J2).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Item } from "../contract";
import { ApiError, type SharedApi } from "./api";
import { copyName, deviceNames, fromLabel, itemFrom, sortItems, fileKind, type DeviceNames, type SortKey } from "./format";
import { emptyMemory, frequentList, historyList, isPinned, recordOpen, togglePin, type ExplorerMemory } from "./frequent";
import { activeNav, backActive, canBack, canForward, closeTab, createTabs, forwardActive, navigateActive, openTab, selectTab, type Tabs } from "./history";
import { ROOT, ancestors, fromActive, join, isSharedPath, nameOf, nameProblem, parentOf, parseDestination, toActive, under } from "./paths";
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

export interface TabInfo {
  id: string;
  title: string;
  path: string;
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

export function useExplorer(source: ExplorerSource | undefined, netting: NettingNow) {
  const offline = netting === "unreachable";
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const api = useMemo(() => guard(source?.api ?? NO_API, () => offlineRef.current), [source]);

  // ---- tabs and navigation ----
  const tabSeq = useRef(1);
  const [tabs, setTabs] = useState<{ ids: string[]; t: Tabs<string> }>(() => ({ ids: ["tab-1"], t: createTabs(ROOT) }));
  const nav = activeNav(tabs.t);
  const current = nav.current;
  const currentRef = useRef(current);
  currentRef.current = current;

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

  const [memory, setMemory] = useState<ExplorerMemory>(() => source?.memory ?? emptyMemory());
  const [names, setNames] = useState<DeviceNames>(() => new Map());
  const namesRef = useRef(names);
  namesRef.current = names;
  const [thisPc, setThisPc] = useState("this PC");
  const thisPcRef = useRef(thisPc);
  thisPcRef.current = thisPc;
  const [offlineDevices, setOfflineDevices] = useState<string[]>([]);

  const [selection, setSelection] = useState<string[]>([]);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const anchor = useRef<string | null>(null);
  const [view, setView] = useState<"list" | "grid">("list");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Item[] | null>(null);
  const [clip, setClip] = useState<{ mode: "cut" | "copy"; paths: string[] } | null>(null);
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

  // ---- loading folders ----
  const refreshDevices = useCallback(async () => {
    try {
      const list = await api.devices();
      setNames(deviceNames(list));
      setOfflineDevices(list.filter((d) => !d.online).map((d) => d.name));
    } catch {
      /* keep the names we have */
    }
  }, [api]);

  const load = useCallback(
    async (path: string): Promise<Item[] | null> => {
      const seq = (loads.current.get(path) ?? 0) + 1;
      loads.current.set(path, seq);
      try {
        const items = await api.list(path);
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
    [api, refreshDevices],
  );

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
    for (const p of cache.current.keys()) if (p !== ROOT && p !== currentRef.current) void load(p);
    api.thisDevice().then(
      (d) => setThisPc(d.name),
      () => undefined,
    );
  }, [netting, api, load, refreshDevices]);

  // Live updates: the Agent's item.changed (core fs.changed). Reload the folder in front when the change is in it, and any
  // other folder we know whose entry changed (the tree). A few events in a row (a move sends two) make one reload.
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
    const off = source.onChanged((p) => {
      const front = currentRef.current;
      if (!p) {
        soon(front);
        return;
      }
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
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      return;
    }
    let live = true;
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
  }, [query, api]);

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
      api.read(item.path).then(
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
  }, [openKey, api]);

  // ---- navigation actions ----
  const go = useCallback((path: string) => {
    if (!isSharedPath(path)) return;
    setTabs((s) => {
      const t = navigateActive(s.t, path);
      return t === s.t ? s : { ids: s.ids, t };
    });
    if (path !== currentRef.current && path !== ROOT) setMemory((m) => recordOpen(m, toActive(path)));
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
  const back = useCallback(() => setTabs((s) => ({ ids: s.ids, t: backActive(s.t) })), []);
  const forward = useCallback(() => setTabs((s) => ({ ids: s.ids, t: forwardActive(s.t) })), []);
  const up = useCallback(() => {
    if (currentRef.current !== ROOT) go(parentOf(currentRef.current));
  }, [go]);
  const refresh = useCallback(() => {
    void load(currentRef.current);
    void refreshDevices();
  }, [load, refreshDevices]);
  const newTab = useCallback(() => {
    setTabs((s) => ({ ids: [...s.ids, `tab-${++tabSeq.current}`], t: openTab(s.t, ROOT) }));
    setQuery("");
  }, []);
  const pickTab = useCallback((i: number) => setTabs((s) => ({ ids: s.ids, t: selectTab(s.t, i) })), []);
  const closeTabAt = useCallback((i: number) => {
    setTabs((s) => {
      if (i < 0 || i >= s.ids.length) return s;
      if (s.ids.length === 1) return { ids: [`tab-${++tabSeq.current}`], t: closeTab(s.t, i, ROOT) };
      return { ids: s.ids.filter((_, j) => j !== i), t: closeTab(s.t, i, ROOT) };
    });
  }, []);

  // ---- selection ----
  const clickItem = useCallback(
    (item: Item, mods: { ctrl: boolean; shift: boolean }) => {
      if (item.kind === "folder" && !mods.ctrl && !mods.shift) {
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
    [go],
  );

  // ---- writes (never while offline) ----
  const afterWrite = useCallback(
    (...folders: string[]) => {
      const set = new Set([currentRef.current, ...folders]);
      for (const f of set) void load(f);
    },
    [load],
  );

  const fail = useCallback(
    (e: unknown, what: string) => {
      if (e instanceof ApiError && e.code === "offline") return;
      warn(`${what}: ${textOf(e)}`);
    },
    [warn],
  );

  const listed = (folder: string) => cache.current.get(folder) ?? [];

  const commitName = useCallback(
    async (box: NameBox, value: string) => {
      if (offlineRef.current) return;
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
          await api.move(item.path, join(folder, name));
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
        if (box.mode === "folder") await api.mkdir(join(folder, name));
        else await api.put(join(folder, name), new TextEncoder().encode(`# ${name.replace(/\.(md|markdown)$/i, "")}\n`));
        if (currentRef.current === folder) {
          setSelection([name]);
          anchor.current = name;
        }
      } catch (e) {
        fail(e, box.mode === "folder" ? "New folder" : "New Markdown file");
      }
      afterWrite(folder);
    },
    [api, afterWrite, fail, warn],
  );

  const startNew = useCallback((mode: "folder" | "markdown") => {
    if (offlineRef.current) return;
    setNameBox({ mode, initial: mode === "folder" ? "New folder" : "Untitled.md" });
  }, []);

  const startRename = useCallback(() => {
    if (offlineRef.current || selectedRef.current.length !== 1) return;
    const target = selectedRef.current[0]!;
    setNameBox({ mode: "rename", initial: target.name, target });
  }, []);

  const deleteSelected = useCallback(async () => {
    if (offlineRef.current) return;
    const items = selectedRef.current;
    if (items.length === 0) return;
    const gone = new Set(items.map((i) => i.path));
    setShown((s) => ({ path: s.path, items: s.items.filter((i) => !gone.has(i.path)) }));
    setResults((r) => (r ? r.filter((i) => !gone.has(i.path)) : r));
    setSelection([]);
    for (const item of items) {
      try {
        const t = await api.trash(item.path);
        setTrashLog((log) => [{ id: t.id, name: item.name, path: item.path }, ...log]);
      } catch (e) {
        fail(e, `Delete ${item.name}`);
      }
    }
    afterWrite(...items.map((i) => parentOf(i.path)));
  }, [api, afterWrite, fail]);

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
      setClip({ mode, paths: items.map((i) => i.path) });
      say(`${items.length === 1 ? items[0]!.name : `${items.length} items`} ${mode === "cut" ? "cut" : "copied"}: Paste puts ${items.length === 1 ? "it" : "them"} in the folder you open.`);
    },
    [say],
  );

  const paste = useCallback(async () => {
    if (offlineRef.current || !clip) return;
    const folder = currentRef.current;
    const taken = new Set(listed(folder).map((i) => i.name));
    for (const from of clip.paths) {
      let name = nameOf(from);
      if (clip.mode === "copy" && taken.has(name)) {
        name = copyName(name, "copy", (n) => taken.has(n));
      }
      const to = join(folder, name);
      try {
        if (clip.mode === "cut") {
          if (to !== from) await api.move(from, to);
        } else await api.copy(from, to);
        taken.add(name);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) warn(`“${name}” already exists in this folder.`);
        else fail(e, "Paste");
      }
    }
    if (clip.mode === "cut") setClip(null);
    afterWrite(...clip.paths.map(parentOf));
  }, [api, clip, afterWrite, fail, warn]);

  const moveTo = useCallback(
    async (text: string): Promise<boolean> => {
      if (offlineRef.current) return false;
      const dest = parseDestination(text);
      if (!dest) {
        warn("Type a Shared folder, such as /Projects/Jolt.");
        return false;
      }
      const items = selectedRef.current;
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
      const bytes = await api.read(item.path);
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
  }, [api, source, fail, warn]);

  // ---- conflicts ----
  const showConflict = useCallback((view: ConflictView, perform: (choice: ConflictChoice) => Promise<void>): Promise<ConflictChoice> => {
    return new Promise((resolve) => {
      const box: ConflictBox = {
        view,
        busy: false,
        choose: (choice) => {
          if (box.busy) return;
          box.busy = true;
          setConflicts((q) => q.map((b) => (b === box ? { ...b, busy: true } : b)));
          void perform(choice).finally(() => {
            setConflicts((q) => q.filter((b) => b.view !== view));
            resolve(choice);
          });
        },
      };
      setConflicts((q) => [...q, box]);
    });
  }, []);

  const uploadFiles = useCallback(
    async (files: PickedFile[]) => {
      if (offlineRef.current || files.length === 0) return;
      const folder = currentRef.current;
      const listing = listed(folder);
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
          const current = e.current;
          let theirs: Uint8Array;
          try {
            theirs = await api.read(path);
          } catch (err) {
            fail(err, `Add ${f.name}`);
            continue;
          }
          const pc = thisPcRef.current;
          const theirsPc = namesRef.current.get(current.sourceDevice) ?? current.sourceDevice;
          const view = conflictView(
            path,
            { name: f.name, size: f.bytes.byteLength, modifiedAt: f.modifiedAt, from: fromLabel(pc, "jolt") },
            { name: current.name, size: current.size, modifiedAt: current.modifiedAt, from: itemFrom(current, namesRef.current) },
            f.bytes,
            theirs,
          );
          const base = baseTexts.current.get(path);
          await showConflict(view, async (choice) => {
            if (choice === "cancel") return;
            try {
              const r = await performChoice(api, choice, {
                path,
                mine: f.bytes,
                theirs,
                theirsVersion: current.version ?? 0,
                baseText: base && base.version === known?.version ? base.text : "",
                pc,
                theirsPc,
              });
              if (r.trashed) setTrashLog((log) => [r.trashed!, ...log]);
            } catch (err) {
              fail(err, choice === "copy" ? "Save as a copy" : choice === "merge" ? "Merge" : "Overwrite");
            }
          });
        }
      }
      afterWrite(folder);
    },
    [api, afterWrite, fail, warn, showConflict],
  );

  const addFiles = useCallback(async (): Promise<"input" | "done"> => {
    if (offlineRef.current) return "done";
    if (!source?.pick) return "input";
    try {
      await uploadFiles(await source.pick());
    } catch (e) {
      fail(e, "Add files");
    }
    return "done";
  }, [source, uploadFiles, fail]);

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
    setMemory((m) => {
      const next = togglePin(m, key);
      return next;
    });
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

  /** The folders inside `path` the tree knows (its last list), by name. */
  const treeChildren = useCallback(
    (path: string): Item[] =>
      (cache.current.get(path) ?? []).filter((i) => i.kind === "folder").sort((a, b) => a.name.localeCompare(b.name)),
    // cacheTick: the tree re-reads the cache when a list arrives.
    [cacheTick],
  );

  const frequent = useMemo(() => frequentList(memory).map((e) => ({ key: e.key, name: nameOf(fromActive(e.key)), pinned: e.pinned })), [memory]);
  const history = useMemo(() => historyList(memory).map((k) => ({ key: k, name: nameOf(fromActive(k)) })), [memory]);

  const tabInfo: TabInfo[] = tabs.t.tabs.map((n, i) => ({
    id: tabs.ids[i]!,
    title: n.current === ROOT ? "Shared" : nameOf(n.current),
    path: toActive(n.current),
    back: n.back.map(toActive),
    forward: n.forward.map(toActive),
  }));

  const writable = !offline;
  const sel = selectedItems;
  const can = {
    back: canBack(nav),
    forward: canForward(nav),
    up: current !== ROOT,
    create: writable,
    add: writable,
    cut: writable && sel.length > 0,
    copy: sel.length > 0,
    paste: writable && !!clip,
    rename: writable && sel.length === 1,
    // Share to Netting is for local items (T4); everything here is in Shared already.
    share: writable && sel.length > 0 && sel.some((i) => i.scope !== "shared"),
    delete: writable && sel.length > 0,
    download: writable && sel.length === 1 && sel[0]!.kind === "file",
    move: writable && sel.length > 0,
    restore: writable,
  };

  return {
    netting,
    offline,
    tabs: tabInfo,
    activeTab: tabs.t.active,
    shownPath: shown.path,
    activePath: toActive(shown.path),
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
    moveTo,
    download,
    addFiles,
    uploadFiles,
  };
}

export type Explorer = ReturnType<typeof useExplorer>;
