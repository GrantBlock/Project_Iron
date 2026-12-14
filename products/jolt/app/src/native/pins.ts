// SPDX-License-Identifier: AGPL-3.0-only
// T7: the main-process side of window.jolt.pins (test/T7-CONTRACT.md section 6). The page's pin list, Pin, Unpin, the peer
// lists and Pull go through the main process's own calls to the Agent's /v1/core/* relay (src/clipboard/pinSource.ts
// pinCalls). Every argument from the page is checked here:
//   - Pin names a clip id of this PC's history only; the main process pins its own copy of that clip (the page's copy is
//     never sent), refuses a stub or anything canPin refuses before any request, and reads an image's bytes itself;
//   - a peer list is stripped (stripPeer: no content, blobRef or preview) before it crosses; Pull is allowed only for a clip
//     this module listed for that device, and its answer must be a clean text clip;
//   - writes (Pin, Unpin, Pull) are refused while Netting is unreachable (J2).
// Peer content is never logged (this module has no log; the JOLT_E2E IPC log records jolt:clipboard-* only).
import type { Clip, PinnedClip } from "../contract";
import { canPin, normalizeLabel, pinRequest } from "../clipboard/pins";
import { PinError, checkClipId, checkDeviceId, checkPinEvent, pinCalls, type PeerList, type PinEvent, type PinFetch, type PinsBridgeEvent } from "../clipboard/pinSource";
import { toBase64 } from "../clipboard/source";
import type { ClipboardMain } from "./clipboard";

export interface PinsMainDeps {
  fetch: PinFetch;
  agentUrl: string;
  /** This PC's clips as the main process knows them (stripped), and the PNG of a clean image. */
  clipboard: Pick<ClipboardMain, "get" | "content">;
  /** This PC's device id (the Agent's GET /v1/status). */
  thisDevice(): Promise<string>;
  /** Netting's state now (the main process's Agent client). */
  netting(): "connected" | "connecting" | "unreachable";
}

export interface PinsMain {
  list(): Promise<PinnedClip[]>;
  peers(deviceId: unknown): Promise<PeerList>;
  pin(clipId: unknown, label: unknown): Promise<PinnedClip>;
  unpin(pinId: unknown): Promise<void>;
  blob(pinId: unknown): Promise<string>;
  pull(deviceId: unknown, clipId: unknown): Promise<Clip>;
  /** A pin event as it may go to the page (checked again), or null. */
  noteEvent(raw: unknown): PinEvent | null;
  /** The devices whose listed ids are remembered (tests). */
  listedDevices(): string[];
}

/** Most devices whose listed peer clip ids are remembered. */
export const MAX_LISTED_DEVICES = 64;

const offlineError = () => new PinError(503, "offline", "Netting is offline: nothing was changed.");

export function createPinsMain(d: PinsMainDeps): PinsMain {
  const calls = pinCalls(d.fetch, d.agentUrl);
  /** The peer clip ids this module listed, per device (Pull is allowed for these only): each device's entry holds only the ids
   *  of its latest list, a device whose list fails with 404 (no longer a PC of the tailnet) is dropped, and at most
   *  MAX_LISTED_DEVICES devices are kept, the least recently listed going first (review r1 nit 2). */
  const listed = new Map<string, Set<string>>();
  const writable = () => {
    if (d.netting() !== "connected") throw offlineError();
  };
  return {
    list: () => calls.pins(),
    async peers(rawDevice) {
      const deviceId = checkDeviceId(rawDevice);
      let r: PeerList;
      try {
        r = await calls.peerClips(deviceId);
      } catch (e) {
        if (e instanceof PinError && e.status === 404) listed.delete(deviceId);
        throw e;
      }
      listed.delete(deviceId);
      listed.set(deviceId, new Set(r.clips.map((c) => c.id)));
      while (listed.size > MAX_LISTED_DEVICES) listed.delete(listed.keys().next().value as string);
      return { clips: r.clips, stale: r.stale };
    },
    async pin(rawId, rawLabel) {
      const id = checkClipId(rawId);
      if (rawLabel !== null && rawLabel !== undefined && (typeof rawLabel !== "string" || rawLabel.length > 1000)) throw new PinError(400, "bad_request", "A pin label is a short text.");
      const clip = d.clipboard.get(id);
      // Refused before any request: a clip the list never gave, a stub, a file, a text without content.
      if (!clip || !canPin(clip, "connected")) throw new PinError(403, "clip_refused", "This clip cannot be pinned.");
      writable();
      const label = typeof rawLabel === "string" ? normalizeLabel(rawLabel) : undefined;
      const image = clip.type === "image" || clip.type === "snip";
      let blob: string | undefined;
      if (image) {
        const c = await d.clipboard.content(id);
        if (!("base64" in c)) throw new PinError(502, "bad_answer", "The clip has no picture.");
        blob = c.base64;
      }
      return calls.postPin(pinRequest(clip, await d.thisDevice(), label, blob));
    },
    async unpin(rawId) {
      const id = checkClipId(rawId);
      writable();
      await calls.unpin(id);
    },
    async blob(rawId) {
      const id = checkClipId(rawId);
      return toBase64(await calls.pinImage(id));
    },
    async pull(rawDevice, rawClip) {
      const deviceId = checkDeviceId(rawDevice);
      const clipId = checkClipId(rawClip);
      if (!listed.get(deviceId)?.has(clipId)) throw new PinError(404, "not_listed", "That clip is not listed for that PC.");
      writable();
      return calls.pull(deviceId, clipId);
    },
    noteEvent: (raw) => checkPinEvent(raw),
    listedDevices: () => [...listed.keys()],
  };
}

/** The bridge events of window.jolt.pins.onChanged. */
export type { PinsBridgeEvent };
