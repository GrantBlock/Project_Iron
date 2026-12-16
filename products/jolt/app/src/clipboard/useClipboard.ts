// SPDX-License-Identifier: AGPL-3.0-only
// T6: the Clipboard panel's state and actions (ticket T6, test/T6-CONTRACT.md section 3). T7 adds Pinned (the core's pins,
// every PC's), Other PCs (their clean, unpinned clips, metadata only until Pull), Pin / Unpin / Pull (test/T7-CONTRACT.md). The panel (ui.tsx) renders what this
// hook holds; the logic that can be pure is in filters.ts, saveName.ts, stub.ts and time.ts.
// The history is the Agent's: the page lists it at start (and when the event stream reopens or Netting comes back), then
// follows clip.captured / clip.deleted. It cuts nothing (J5: the limits are the Agent's). Every clip is stripped to its stub
// when it is not clean (strip.ts) before it reaches this state; no request but Delete ever names a stub.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Clip, Device, PinnedClip, SourceApp } from "../contract";
import { ApiError, type SharedApi } from "../explorer/api";
import { APP_LABELS } from "../explorer/appLabels";
import type { DeviceNames } from "../explorer/format";
import { NO_FILTERS, clipApps, clipDevices, filterClips, newestFirst, type ClipFilters, type TypeFilter } from "./filters";
import { SAVE_FOLDER, canSaveToShared, saveFileName } from "./saveName";
import { canPin, mergeClipboard, normalizeLabel, pinAsClip, prunePulled } from "./pins";
import type { PeerList, PinEvent, PinSource } from "./pinSource";
import type { ClipSource } from "./source";
import type { ClipChange } from "./strip";
import { isStub } from "./stub";

export interface ClipboardDeps {
  source: ClipSource | undefined;
  /** T7: pins and other PCs' clips (absent: no Pinned rows, no Other PCs). */
  pins?: PinSource;
  /** T7: the other PCs as the explorer last read them (polled every 2 s while connected): their online marks. */
  devices?: readonly Device[];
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

function applyPin(map: Map<string, PinnedClip>, e: PinEvent): Map<string, PinnedClip> {
  const next = new Map(map);
  if (e.type === "pin.added") next.set(e.pin.id, e.pin);
  else if (e.type === "pin.removed") next.delete(e.id);
  return next;
}

const NO_DEVICES: readonly Device[] = [];

export function useClipboard({ source, pins: pinSource, devices = NO_DEVICES, api, netting, names, refreshDevices, say, warn }: ClipboardDeps) {
  const offline = netting === "unreachable";
  const connected = netting === "connected";
  const [clips, setClips] = useState<Map<string, Clip>>(() => new Map());
  const [filters, setFilters] = useState<ClipFilters>(NO_FILTERS);
  // T7: one selected row in Pinned and one in Recent (a row's actions stay while a row of the other section is selected).
  const [selected, setSelected] = useState<{ pinned: string | null; recent: string | null }>({ pinned: null, recent: null });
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

  // ---- T7: the pins (core's, every PC's), listed like the history: events that arrive while a list is on its way go on top ----
  const [pins, setPins] = useState<Map<string, PinnedClip>>(() => new Map());
  // A Pin the page just sent shows in Pinned at once (the prototype's one-click move); the core's answer or its pin.added
  // replaces it, a failure takes it back. Keyed by clip id; never in __jolt.state().pins.
  const [pendingPins, setPendingPins] = useState<ReadonlyMap<string, PinnedClip>>(() => new Map());
  const pinListing = useRef<{ seq: number; since: PinEvent[] } | null>(null);
  const pinSeq = useRef(0);
  const relistPins = useCallback(async () => {
    if (!pinSource) return;
    const seq = ++pinSeq.current;
    pinListing.current = { seq, since: [] };
    try {
      const list = await pinSource.pins();
      if (pinListing.current?.seq !== seq) return;
      const since = pinListing.current.since;
      pinListing.current = null;
      let map = new Map(list.map((p) => [p.id, p] as const));
      for (const e of since) map = applyPin(map, e);
      setPins(map);
    } catch {
      if (pinListing.current?.seq === seq) pinListing.current = null;
      /* Netting did not answer: keep the last-known pins (J2) */
    }
  }, [pinSource]);

  // ---- T7: other PCs' clips, one list per device; only the newest answer for a device is applied ----
  const [peers, setPeers] = useState<Map<string, PeerList>>(() => new Map());
  const [pulled, setPulled] = useState<ReadonlyMap<string, Clip>>(() => new Map());
  const [thisDeviceId, setThisDeviceId] = useState<string | null>(null);
  const thisDeviceRef = useRef<string | null>(null);
  const peerSeq = useRef(new Map<string, number>());
  const fetchPeer = useCallback(
    async (deviceId: string) => {
      if (!pinSource || deviceId === thisDeviceRef.current) return;
      const seq = (peerSeq.current.get(deviceId) ?? 0) + 1;
      peerSeq.current.set(deviceId, seq);
      try {
        const list = await pinSource.peerClips(deviceId);
        if (peerSeq.current.get(deviceId) !== seq) return;
        setPeers((m) => new Map(m).set(deviceId, list));
      } catch {
        /* keep the last-known list of that device */
      }
    },
    [pinSource],
  );
  // The api is read through a ref, so a new api object never re-runs the subscription (and its relist).
  const apiRef = useRef(api);
  apiRef.current = api;
  const relistPeers = useCallback(async () => {
    if (!pinSource) return;
    try {
      const [me, list] = await Promise.all([apiRef.current.thisDevice(), apiRef.current.devices()]);
      thisDeviceRef.current = me.id;
      setThisDeviceId(me.id);
      const others = list.filter((d) => d.id !== me.id).map((d) => d.id);
      setPeers((m) => {
        const keep = new Set(others);
        return [...m.keys()].some((k) => !keep.has(k)) ? new Map([...m].filter(([k]) => keep.has(k))) : m;
      });
      await Promise.all(others.map((d) => fetchPeer(d)));
    } catch {
      /* Netting did not answer: keep the last-known lists (J2) */
    }
  }, [pinSource, fetchPeer]);

  /** ISSUES 22: on every stream (re)open, and whenever Netting comes back, everything is listed again and replaces what the
   *  page had, so nothing that happened while nobody was listening is lost. */
  const relistAll = useCallback(() => {
    void relist();
    void relistPins();
    void relistPeers();
  }, [relist, relistPins, relistPeers]);

  useEffect(() => {
    if (!source) return;
    const off = source.onChanged((c) => {
      listing.current?.since.push(c);
      setClips((m) => applyChange(m, c));
    });
    const offPins = pinSource?.onEvent((e) => {
      if (e.type === "peer.clips.changed") {
        void fetchPeer(e.deviceId);
        return;
      }
      pinListing.current?.since.push(e);
      setPins((m) => applyPin(m, e));
    });
    const offReopen = pinSource ? pinSource.onReopen(relistAll) : source.onReopen?.(relistAll);
    relistAll();
    return () => {
      off();
      offPins?.();
      offReopen?.();
    };
  }, [source, pinSource, relistAll, fetchPeer]);

  // Netting (or the Agent) back: read everything again.
  const wasConnected = useRef(false);
  useEffect(() => {
    if (connected && !wasConnected.current) relistAll();
    wasConnected.current = connected;
  }, [connected, relistAll]);

  // A PC that came back online (or that the explorer just learned of): its list is read again (its rows lose `stale`).
  const onlineSeen = useRef(new Map<string, boolean>());
  useEffect(() => {
    if (!connected) return;
    for (const d of devices) {
      const before = onlineSeen.current.get(d.id);
      onlineSeen.current.set(d.id, d.online);
      if (d.id !== thisDeviceRef.current && ((before === false && d.online) || (before === undefined && !peers.has(d.id)))) void fetchPeer(d.id);
    }
  }, [devices, connected, fetchPeer, peers]);

  // The times on the rows move on.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const all = useMemo(() => newestFirst([...clips.values()]), [clips]);
  // T7: Pinned, Recent (without a pinned clip) and Other PCs (pins.ts mergeClipboard), then the header filters on each.
  const merged = useMemo(() => {
    const real = [...pins.values()];
    const have = new Set(real.map((p) => p.clipId));
    const shownPins = [...real, ...[...pendingPins.values()].filter((p) => !have.has(p.clipId))];
    return mergeClipboard({ recent: all, pins: shownPins, peers: [...peers.values()].flatMap((l) => l.clips), thisDeviceId: thisDeviceId ?? "" });
  }, [all, pins, pendingPins, peers, thisDeviceId]);
  // A pulled clip's content stays only while its row is in Other PCs (the unfiltered list; review r1 nit 3).
  useEffect(() => {
    setPulled((m) => prunePulled(m, merged.peers));
  }, [merged.peers]);
  const pinClips = useMemo(() => new Map(merged.pinned.map((p) => [p.id, pinAsClip(p)] as const)), [merged.pinned]);
  const everything = useMemo(() => [...pinClips.values(), ...merged.recent, ...merged.peers], [pinClips, merged]);
  const devicesOf = useMemo(() => clipDevices(everything), [everything]);
  const apps = useMemo(() => clipApps(everything), [everything]);

  // A device or app filter whose last clip is gone falls back to All (A).
  useEffect(() => {
    if ((filters.deviceId !== null && !devicesOf.includes(filters.deviceId)) || (filters.app !== null && !apps.includes(filters.app))) {
      setFilters((f) => ({ ...f, deviceId: f.deviceId !== null && devicesOf.includes(f.deviceId) ? f.deviceId : null, app: f.app !== null && apps.includes(f.app) ? f.app : null }));
    }
  }, [devicesOf, apps, filters.deviceId, filters.app]);

  // A PC the explorer does not know yet: read the device list again (once per new id).
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const unknown = devicesOf.filter((d) => !names.has(d) && !asked.current.has(d));
    if (unknown.length === 0 || netting !== "connected") return;
    for (const d of unknown) asked.current.add(d);
    refreshDevices();
  }, [devicesOf, names, netting, refreshDevices]);

  const pinned = useMemo(() => merged.pinned.filter((p) => filterClips([pinClips.get(p.id)!], filters).length === 1), [merged.pinned, pinClips, filters]);
  const recent = useMemo(() => filterClips(merged.recent, filters), [merged.recent, filters]);
  const peerRows = useMemo(() => filterClips(merged.peers, filters), [merged.peers, filters]);

  // The selection follows the rows: a clip that left (deleted, filtered out) is no longer selected.
  useEffect(() => {
    const r = selected.recent !== null && !recent.some((c) => c.id === selected.recent);
    const p = selected.pinned !== null && !pinned.some((x) => x.clipId === selected.pinned);
    if (r || p) setSelected((s) => ({ recent: r ? null : s.recent, pinned: p ? null : s.pinned }));
  }, [recent, pinned, selected]);

  // T7: a peer row is offline while Netting is unreachable, or its PC is (the explorer's polled marks; its own list's
  // `stale` until the explorer knows the PC).
  const onlineOf = useMemo(() => new Map(devices.map((d) => [d.id, d.online] as const)), [devices]);
  const peerOffline = useCallback(
    (deviceId: string): boolean => {
      if (offline) return true;
      const known = onlineOf.get(deviceId);
      return known === undefined ? !!peers.get(deviceId)?.stale : !known;
    },
    [offline, onlineOf, peers],
  );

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

  // T7: an image pin's picture is read from core (GET /v1/core/pins/:id/blob) once; it is let go with the pin.
  const pinImages = useRef(new Map<string, Promise<Uint8Array>>());
  const pinThumbUrls = useRef(new Map<string, string>());
  const [pinThumbs, setPinThumbs] = useState<ReadonlyMap<string, string>>(() => new Map());
  const pinImageOf = useCallback(
    (pin: PinnedClip): Promise<Uint8Array> => {
      if (!pinSource || (pin.type !== "image" && pin.type !== "snip")) return Promise.reject(new Error("No picture."));
      let p = pinImages.current.get(pin.id);
      if (!p) {
        p = pinSource.pinImage(pin.id);
        pinImages.current.set(pin.id, p);
        p.catch(() => pinImages.current.delete(pin.id));
      }
      return p;
    },
    [pinSource],
  );
  useEffect(() => {
    for (const pin of pins.values()) {
      if ((pin.type !== "image" && pin.type !== "snip") || pinThumbUrls.current.has(pin.id)) continue;
      pinThumbUrls.current.set(pin.id, "");
      pinImageOf(pin).then(
        (bytes) => {
          if (pinThumbUrls.current.get(pin.id) !== "") return;
          pinThumbUrls.current.set(pin.id, URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" })));
          setPinThumbs(new Map([...pinThumbUrls.current].filter(([, u]) => u !== "")));
        },
        () => pinThumbUrls.current.delete(pin.id),
      );
    }
    let gone = false;
    for (const [id, url] of [...pinThumbUrls.current]) {
      if (pins.has(id)) continue;
      if (url) URL.revokeObjectURL(url);
      pinThumbUrls.current.delete(id);
      pinImages.current.delete(id);
      gone = true;
    }
    if (gone) setPinThumbs(new Map([...pinThumbUrls.current].filter(([, u]) => u !== "")));
  }, [pins, pinImageOf]);

  useEffect(
    () => () => {
      for (const url of thumbUrls.current.values()) if (url) URL.revokeObjectURL(url);
      for (const url of pinThumbUrls.current.values()) if (url) URL.revokeObjectURL(url);
      thumbUrls.current.clear();
      images.current.clear();
      pinThumbUrls.current.clear();
      pinImages.current.clear();
    },
    [],
  );

  // ---- actions ----
  const toggleSelect = useCallback((id: string, section: "pinned" | "recent" = "recent") => setSelected((s) => ({ ...s, [section]: s[section] === id ? null : id })), []);
  const isSelected = useCallback((id: string, section: "pinned" | "recent") => selected[section] === id, [selected]);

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
    async (clip: Clip, picture?: () => Promise<Uint8Array>) => {
      if (!canSaveToShared(clip) || offline || saving.current) return;
      saving.current = true;
      try {
        const bytes = clip.type === "image" || clip.type === "snip" ? await (picture ? picture() : imageOf(clip)) : new TextEncoder().encode(clip.content ?? "");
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
      // R2-5: this PC's history only; pins and other PCs' clips stay (the prototype's toast).
      say("Cleared this PC's clip history · pins kept");
    } catch (e) {
      warn(`Clear failed: ${textOf(e)}`);
    }
  }, [source, say, warn]);

  // T6: the switch only says what it would do; its effect on the other PCs comes with T7 (A). It sends nothing.
  const toggleSync = useCallback(() => {
    say(sync ? "Clipboard sync off · copies stay on this PC" : "Clipboard sync on");
    setSync(!sync);
  }, [say, sync]);

  // ---- T7: Pin, Unpin, Pull and the pinned rows' Copy / Save ----
  const busy = useRef(new Set<string>());
  const once = async (key: string, run: () => Promise<void>) => {
    if (busy.current.has(key)) return;
    busy.current.add(key);
    try {
      await run();
    } finally {
      busy.current.delete(key);
    }
  };

  const pin = useCallback(
    (clip: Clip, label: string) =>
      once(`pin:${clip.id}`, async () => {
        if (!pinSource || !canPin(clip, netting)) return;
        const at = new Date().toISOString();
        const pending: PinnedClip = {
          id: `pending:${clip.id}`,
          clipId: clip.id,
          type: clip.type,
          ...(clip.content !== undefined ? { content: clip.content } : {}),
          ...(clip.blobRef !== undefined ? { blobRef: clip.blobRef } : {}),
          sourceDevice: clip.deviceId,
          sourceApp: clip.sourceApp,
          capturedAt: clip.capturedAt,
          pinnedBy: thisDeviceRef.current ?? clip.deviceId,
          pinnedAt: at,
        };
        const l = normalizeLabel(label);
        if (l !== undefined) pending.label = l;
        setPendingPins((m) => new Map(m).set(clip.id, pending));
        setSelected((s) => (s.recent === clip.id ? { recent: null, pinned: clip.id } : s));
        try {
          const me = thisDeviceRef.current ?? (await apiRef.current.thisDevice()).id;
          thisDeviceRef.current = me;
          const made = await pinSource.pin(clip, me, label, () => imageOf(clip));
          setPins((m) => new Map(m).set(made.id, made));
          say(made.label ? `Pinned · ${made.label}` : "Pinned on Netting");
        } catch (e) {
          warn(`Pin failed: ${textOf(e)}`);
        } finally {
          setPendingPins((m) => {
            if (!m.has(clip.id)) return m;
            const next = new Map(m);
            next.delete(clip.id);
            return next;
          });
        }
      }),
    [pinSource, netting, imageOf, say, warn],
  );

  const unpin = useCallback(
    (p: PinnedClip) =>
      once(`unpin:${p.id}`, async () => {
        if (!pinSource || !connected || p.id.startsWith("pending:")) return;
        try {
          await pinSource.unpin(p.id);
          setPins((m) => applyPin(m, { type: "pin.removed", id: p.id }));
          say("Unpinned");
        } catch (e) {
          warn(`Unpin failed: ${textOf(e)}`);
        }
      }),
    [pinSource, connected, say, warn],
  );

  const pull = useCallback(
    (clip: Clip) =>
      once(`pull:${clip.id}`, async () => {
        if (!pinSource || !connected || peerOffline(clip.deviceId) || pulled.has(clip.id)) return;
        try {
          const got = await pinSource.pull(clip.deviceId, clip.id);
          setPulled((m) => new Map(m).set(got.id, got));
        } catch (e) {
          warn(`Pull failed: ${textOf(e)}`);
        }
      }),
    [pinSource, connected, peerOffline, pulled, warn],
  );

  const copyPinned = useCallback(
    async (p: PinnedClip) => {
      if (!source) return;
      try {
        if (p.type === "text" || p.type === "markdown") {
          if (typeof p.content !== "string") throw new Error("The pin has no text.");
          await source.copyText(p.content);
        } else if (p.type === "image" || p.type === "snip") {
          await source.copyImage(await pinImageOf(p));
        } else return;
        say("Copied to this PC's clipboard");
      } catch (e) {
        warn(`Copy failed: ${textOf(e)}`);
      }
    },
    [source, pinImageOf, say, warn],
  );

  const copyPulled = useCallback(
    async (clipId: string) => {
      const c = pulled.get(clipId);
      if (!source || !c || typeof c.content !== "string") return;
      try {
        await source.copyText(c.content);
        say("Copied to this PC's clipboard");
      } catch (e) {
        warn(`Copy failed: ${textOf(e)}`);
      }
    },
    [source, pulled, say, warn],
  );

  const savePinned = useCallback((p: PinnedClip) => save(pinAsClip(p), () => pinImageOf(p)), [save, pinImageOf]);

  const deviceName = useCallback((id: string) => names.get(id) ?? id, [names]);

  return {
    offline,
    connected,
    all,
    pinned,
    pinClip: (p: PinnedClip) => pinClips.get(p.id) ?? pinAsClip(p),
    recent,
    peers: peerRows,
    pulled,
    peerOffline,
    pinThumbs,
    canPin: (clip: Clip) => canPin(clip, netting),
    pin,
    unpin,
    pull,
    copyPinned,
    copyPulled,
    savePinned,
    /** __jolt.state().pins: ids and flags only, never content, labels or previews. */
    pinsState: {
      pinned: pinned.filter((p) => !p.id.startsWith("pending:")).map((p) => p.id),
      peers: peerRows.map((c) => ({ clipId: c.id, deviceId: c.deviceId, pulled: pulled.has(c.id) })),
    },
    count: pinned.length + recent.length,
    filters,
    setType: (type: TypeFilter) => setFilters((f) => ({ ...f, type })),
    setDevice: (deviceId: string | null) => setFilters((f) => ({ ...f, deviceId })),
    setApp: (app: SourceApp | null) => setFilters((f) => ({ ...f, app })),
    deviceOptions: devicesOf.map((id) => ({ id, label: deviceName(id) })),
    appOptions: apps.map((app) => ({ app, label: appLabel(app) })),
    deviceName,
    appLabel,
    selected,
    toggleSelect,
    isSelected,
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
