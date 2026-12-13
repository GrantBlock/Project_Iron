// SPDX-License-Identifier: AGPL-3.0-only
// T6: the Clipboard panel's state and actions (ticket T6, test/T6-CONTRACT.md section 3). The panel (ui.tsx) renders what this
// hook holds; the logic that can be pure is in filters.ts, saveName.ts, stub.ts and time.ts.
// The history is the Agent's: the page lists it at start (and when the event stream reopens or Netting comes back), then
// follows clip.captured / clip.deleted. It cuts nothing (J5: the limits are the Agent's). Every clip is stripped to its stub
// when it is not clean (strip.ts) before it reaches this state; no request but Delete ever names a stub.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Clip, SourceApp } from "../contract";
import { ApiError, type SharedApi } from "../explorer/api";
import { APP_LABELS } from "../explorer/appLabels";
import type { DeviceNames } from "../explorer/format";
import { NO_FILTERS, clipApps, clipDevices, filterClips, newestFirst, type ClipFilters, type TypeFilter } from "./filters";
import { SAVE_FOLDER, canSaveToShared, saveFileName } from "./saveName";
import type { ClipSource } from "./source";
import type { ClipChange } from "./strip";
import { isStub } from "./stub";

export interface ClipboardDeps {
  source: ClipSource | undefined;
  /** The explorer's Shared api (writes refused while offline). */
  api: SharedApi;
  netting: "connected" | "connecting" | "unreachable";
  names: DeviceNames;
  /** Ask the explorer to read the device list again (a clip from a PC it does not know yet). */
  refreshDevices: () => void;
  say: (text: string) => void;
  warn: (text: string) => void;
}

const textOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const appLabel = (app: string): string => (APP_LABELS as Record<string, string>)[app] ?? app;

function applyChange(map: Map<string, Clip>, c: ClipChange): Map<string, Clip> {
  const next = new Map(map);
  if (c.type === "captured") next.set(c.clip.id, c.clip);
  else next.delete(c.id);
  return next;
}

export function useClipboard({ source, api, netting, names, refreshDevices, say, warn }: ClipboardDeps) {
  const offline = netting === "unreachable";
  const [clips, setClips] = useState<Map<string, Clip>>(() => new Map());
  const [filters, setFilters] = useState<ClipFilters>(NO_FILTERS);
  const [selected, setSelected] = useState<string | null>(null);
  const [sync, setSync] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, string>>(() => new Map());
  const images = useRef(new Map<string, Promise<Uint8Array>>());
  const thumbUrls = useRef(new Map<string, string>());

  // ---- the history: subscribe first, then list; changes that arrive while a list is on its way are applied on top ----
  const listing = useRef<{ seq: number; since: ClipChange[] } | null>(null);
  const listSeq = useRef(0);
  const relist = useCallback(async () => {
    if (!source) return;
    const seq = ++listSeq.current;
    listing.current = { seq, since: [] };
    try {
      const list = await source.list();
      if (listing.current?.seq !== seq) return;
      const since = listing.current.since;
      listing.current = null;
      let map = new Map(list.map((c) => [c.id, c] as const));
      for (const c of since) map = applyChange(map, c);
      setClips(map);
    } catch {
      if (listing.current?.seq === seq) listing.current = null;
      /* the Agent did not answer: keep what we have; the next reopen lists again */
    }
  }, [source]);

  useEffect(() => {
    if (!source) return;
    const off = source.onChanged((c) => {
      listing.current?.since.push(c);
      setClips((m) => applyChange(m, c));
    });
    const offReopen = source.onReopen?.(() => void relist());
    void relist();
    return () => {
      off();
      offReopen?.();
    };
  }, [source, relist]);

  // Netting (or the Agent) back: read the list again.
  const wasConnected = useRef(false);
  useEffect(() => {
    const connected = netting === "connected";
    if (connected && !wasConnected.current) void relist();
    wasConnected.current = connected;
  }, [netting, relist]);

  // The times on the rows move on.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const all = useMemo(() => newestFirst([...clips.values()]), [clips]);
  const devices = useMemo(() => clipDevices(all), [all]);
  const apps = useMemo(() => clipApps(all), [all]);

  // A device or app filter whose last clip is gone falls back to All (A).
  useEffect(() => {
    if ((filters.deviceId !== null && !devices.includes(filters.deviceId)) || (filters.app !== null && !apps.includes(filters.app))) {
      setFilters((f) => ({ ...f, deviceId: f.deviceId !== null && devices.includes(f.deviceId) ? f.deviceId : null, app: f.app !== null && apps.includes(f.app) ? f.app : null }));
    }
  }, [devices, apps, filters.deviceId, filters.app]);

  // A PC the explorer does not know yet: read the device list again (once per new id).
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const unknown = devices.filter((d) => !names.has(d) && !asked.current.has(d));
    if (unknown.length === 0 || netting !== "connected") return;
    for (const d of unknown) asked.current.add(d);
    refreshDevices();
  }, [devices, names, netting, refreshDevices]);

  const shown = useMemo(() => filterClips(all, filters), [all, filters]);
  // T7 fills Pinned; in T6 every clip is under Recent.
  const pinned: Clip[] = [];
  const recent = shown;

  // The selection follows the rows: a clip that left (deleted, filtered out) is no longer selected.
  useEffect(() => {
    if (selected !== null && !shown.some((c) => c.id === selected)) setSelected(null);
  }, [shown, selected]);

  // ---- pictures: a clean image's blob is read once (thumbnail, Copy and Save share it); never a stub's ----
  const imageOf = useCallback(
    (clip: Clip): Promise<Uint8Array> => {
      if (!source || isStub(clip)) return Promise.reject(new Error("No picture."));
      let p = images.current.get(clip.id);
      if (!p) {
        p = source.imageBytes(clip);
        images.current.set(clip.id, p);
        p.catch(() => images.current.delete(clip.id));
      }
      return p;
    },
    [source],
  );

  useEffect(() => {
    for (const c of clips.values()) {
      if (isStub(c) || (c.type !== "image" && c.type !== "snip") || !c.blobRef || thumbUrls.current.has(c.id)) continue;
      thumbUrls.current.set(c.id, "");
      imageOf(c).then(
        (bytes) => {
          if (thumbUrls.current.get(c.id) !== "") return;
          const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" }));
          thumbUrls.current.set(c.id, url);
          setThumbs(new Map([...thumbUrls.current].filter(([, u]) => u !== "")));
        },
        () => thumbUrls.current.delete(c.id),
      );
    }
    // Pictures of clips that left, or that came back as a stub (review r1), are let go: bytes and blob URL.
    let gone = false;
    for (const [id, url] of [...thumbUrls.current]) {
      const now = clips.get(id);
      if (now && !isStub(now)) continue;
      if (url) URL.revokeObjectURL(url);
      thumbUrls.current.delete(id);
      images.current.delete(id);
      gone = true;
    }
    for (const id of [...images.current.keys()]) {
      const now = clips.get(id);
      if (!now || isStub(now)) images.current.delete(id);
    }
    if (gone) setThumbs(new Map([...thumbUrls.current].filter(([, u]) => u !== "")));
  }, [clips, imageOf]);

  useEffect(
    () => () => {
      for (const url of thumbUrls.current.values()) if (url) URL.revokeObjectURL(url);
      thumbUrls.current.clear();
      images.current.clear();
    },
    [],
  );

  // ---- actions ----
  const toggleSelect = useCallback((id: string) => setSelected((s) => (s === id ? null : id)), []);

  const copy = useCallback(
    async (clip: Clip) => {
      if (!source || isStub(clip)) return;
      try {
        if (clip.type === "text" || clip.type === "markdown") {
          if (typeof clip.content !== "string") throw new Error("The clip has no text.");
          await source.copyText(clip.content);
        } else if (clip.type === "image" || clip.type === "snip") {
          await source.copyImage(await imageOf(clip));
        } else return;
        say("Copied to this PC's clipboard");
      } catch (e) {
        warn(`Copy failed: ${textOf(e)}`);
      }
    },
    [source, imageOf, say, warn],
  );

  const saving = useRef(false);
  const save = useCallback(
    async (clip: Clip) => {
      if (!canSaveToShared(clip) || offline || saving.current) return;
      saving.current = true;
      try {
        const bytes = clip.type === "image" || clip.type === "snip" ? await imageOf(clip) : new TextEncoder().encode(clip.content ?? "");
        const names = async (): Promise<string[]> => {
          try {
            return (await api.list(SAVE_FOLDER)).map((i) => i.name);
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 404)) throw e;
            await api.mkdir(SAVE_FOLDER);
            return [];
          }
        };
        let name = saveFileName(clip, await names());
        try {
          await api.put(`${SAVE_FOLDER}/${name}`, bytes);
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e;
          name = saveFileName(clip, await names());
          await api.put(`${SAVE_FOLDER}/${name}`, bytes);
        }
        say(`Saved to Shared / Inbox · ${name}`);
      } catch (e) {
        warn(`Save to Shared failed: ${textOf(e)}`);
      } finally {
        saving.current = false;
      }
    },
    [api, offline, imageOf, say, warn],
  );

  const remove = useCallback(
    async (clip: Clip) => {
      if (!source) return;
      try {
        await source.remove(clip.id);
        setClips((m) => applyChange(m, { type: "deleted", id: clip.id }));
      } catch (e) {
        warn(`Delete failed: ${textOf(e)}`);
      }
    },
    [source, warn],
  );

  const clearAll = useCallback(async () => {
    setConfirmClear(false);
    if (!source) return;
    try {
      await source.clear();
      setClips(new Map());
    } catch (e) {
      warn(`Clear failed: ${textOf(e)}`);
    }
  }, [source, warn]);

  // T6: the switch only says what it would do; its effect on the other PCs comes with T7 (A). It sends nothing.
  const toggleSync = useCallback(() => {
    say(sync ? "Clipboard sync off · copies stay on this PC" : "Clipboard sync on");
    setSync(!sync);
  }, [say, sync]);

  const deviceName = useCallback((id: string) => names.get(id) ?? id, [names]);

  return {
    offline,
    all,
    pinned,
    recent,
    count: pinned.length + recent.length,
    filters,
    setType: (type: TypeFilter) => setFilters((f) => ({ ...f, type })),
    setDevice: (deviceId: string | null) => setFilters((f) => ({ ...f, deviceId })),
    setApp: (app: SourceApp | null) => setFilters((f) => ({ ...f, app })),
    deviceOptions: devices.map((id) => ({ id, label: deviceName(id) })),
    appOptions: apps.map((app) => ({ app, label: appLabel(app) })),
    deviceName,
    appLabel,
    selected,
    toggleSelect,
    sync,
    toggleSync,
    now,
    thumbs,
    confirmClear,
    askClear: () => setConfirmClear(true),
    cancelClear: () => setConfirmClear(false),
    clearAll,
    copy,
    save,
    remove,
  };
}

export type Clipboard = ReturnType<typeof useClipboard>;
