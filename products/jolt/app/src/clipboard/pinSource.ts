// SPDX-License-Identifier: AGPL-3.0-only
// T7: where the Clipboard panel's pins and other PCs' clips come from, and where Pin, Unpin and Pull go
// (test/T7-CONTRACT.md sections 3, 4, 6). Every call goes through the Agent's /v1/core/* relay, never to core directly.
//   Browser build: the page's own Agent client on ?agent= (httpPinSource).
//   Electron: window.jolt.pins (bridgePinSource): the main process makes the calls, builds the pin from its own copy of the clip
//   and strips every peer clip before it crosses.
// Both strip again what they receive: a peer clip keeps no content, blobRef or preview until Pull (stripPeer), a pulled clip
// must be clean text (pulledClip), a pin must parse.
import { ErrorSchema, PinnedClipSchema, type Clip, type PinnedClip } from "../contract";
import type { PinEvent } from "../native/agentClient";
import { pinRequest, pulledClip, stripPeer } from "./pins";
import { fromBase64, toBase64 } from "./source";

export type { PinEvent } from "../native/agentClient";

/** A call that failed: the HTTP status (0: the Agent did not answer) and the core's own reason. */
export class PinError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PinError";
  }
}

export interface PeerList {
  clips: Clip[];
  /** The device is offline: this is its last-known list. */
  stale: boolean;
}

export interface PinSource {
  /** Every pin of the core (any PC's). */
  pins(): Promise<PinnedClip[]>;
  /** The clean, unpinned clips of another PC, metadata only. */
  peerClips(deviceId: string): Promise<PeerList>;
  /** Pin a clean clip of this PC's history; `blob` reads an image's bytes (browser build). */
  pin(clip: Clip, thisDeviceId: string, label: string | undefined, blob: () => Promise<Uint8Array>): Promise<PinnedClip>;
  /** Unpin (a 404: someone removed it first, treated as done). */
  unpin(pinId: string): Promise<void>;
  /** The PNG of an image or snip pin. */
  pinImage(pinId: string): Promise<Uint8Array>;
  /** Pull another PC's clip: its content, once. */
  pull(deviceId: string, clipId: string): Promise<Clip>;
  /** pin.added, pin.removed, peer.clips.changed. */
  onEvent(cb: (e: PinEvent) => void): () => void;
  /** The event stream (re)opened, or Netting's subscription came back: everything is listed again (ISSUES 22). */
  onReopen(cb: () => void): () => void;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const DEVICE_ID = /^[A-Za-z0-9._-]{1,100}$/;

/** The pins of a GET /v1/pins answer, each parsed; what does not parse is left out. */
export function parsePins(raw: unknown): PinnedClip[] {
  const list = isObject(raw) && Array.isArray(raw.pins) ? raw.pins : [];
  const out: PinnedClip[] = [];
  for (const p of list) {
    const r = PinnedClipSchema.safeParse(p);
    if (r.success) out.push(r.data);
  }
  return out;
}

/** A GET /v1/peer/clips answer as the page keeps it: every clip stripped (stripPeer), only the asked device's, non-clean dropped. */
export function parsePeerList(raw: unknown, deviceId: string): PeerList {
  const list = isObject(raw) && Array.isArray(raw.clips) ? raw.clips : [];
  const clips: Clip[] = [];
  for (const c of list) {
    const s = stripPeer(c);
    if (s && s.deviceId === deviceId) clips.push(s);
  }
  return { clips, stale: isObject(raw) && raw.stale === true };
}

/** A pin event as it may reach the panel (checked again on the page). */
export function checkPinEvent(raw: unknown): PinEvent | null {
  if (!isObject(raw)) return null;
  if (raw.type === "pin.added") {
    const r = PinnedClipSchema.safeParse(raw.pin);
    return r.success ? { type: "pin.added", pin: r.data } : null;
  }
  if (raw.type === "pin.removed") return typeof raw.id === "string" && raw.id !== "" && raw.id.length <= 200 ? { type: "pin.removed", id: raw.id } : null;
  if (raw.type === "peer.clips.changed") return typeof raw.deviceId === "string" && DEVICE_ID.test(raw.deviceId) ? { type: "peer.clips.changed", deviceId: raw.deviceId } : null;
  return null;
}

export const checkDeviceId = (v: unknown): string => {
  if (typeof v !== "string" || !DEVICE_ID.test(v)) throw new PinError(400, "bad_request", "A device id is a short name.");
  return v;
};
export const checkClipId = (v: unknown): string => {
  if (typeof v !== "string" || v.length === 0 || v.length > 200) throw new PinError(400, "bad_request", "A clip or pin id is a short text.");
  return v;
};

// ---- HTTP (the browser build's page, and the Electron main process) ----

export type PinFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

/** The raw calls through the Agent's core relay (shared by the page and the main process). */
export function pinCalls(fetchFn: PinFetch, agentUrl: string) {
  const core = `${agentUrl.replace(/\/+$/, "")}/v1/core`;
  const enc = encodeURIComponent;
  const call = async (method: string, path: string, body?: unknown) => {
    let res: Awaited<ReturnType<PinFetch>>;
    try {
      res = await fetchFn(`${core}${path}`, {
        method,
        headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json", accept: "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new PinError(0, "agent_unreachable", "The Netting Agent on this PC did not answer.");
    }
    if (!res.ok) {
      let parsed: unknown = null;
      try {
        parsed = await res.json();
      } catch {
        /* no JSON body */
      }
      const e = ErrorSchema.safeParse(parsed);
      if (e.success) throw new PinError(res.status, e.data.error.code, e.data.error.message);
      throw new PinError(res.status, "http_error", `Netting answered ${res.status}.`);
    }
    return res;
  };
  return {
    pins: async () => parsePins(await (await call("GET", "/pins")).json()),
    peerClips: async (deviceId: string) => parsePeerList(await (await call("GET", `/peer/clips?device=${enc(deviceId)}`)).json(), deviceId),
    postPin: async (body: unknown): Promise<PinnedClip> => {
      const r = PinnedClipSchema.safeParse(await (await call("POST", "/pins", body)).json());
      if (!r.success) throw new PinError(502, "bad_answer", "Netting's answer to the pin was not understood.");
      return r.data;
    },
    unpin: async (pinId: string) => {
      try {
        await call("DELETE", `/pins/${enc(pinId)}`);
      } catch (e) {
        if (!(e instanceof PinError && e.status === 404)) throw e;
      }
    },
    pinImage: async (pinId: string) => new Uint8Array(await (await call("GET", `/pins/${enc(pinId)}/blob`)).arrayBuffer()),
    pull: async (deviceId: string, clipId: string): Promise<Clip> => {
      const raw = await (await call("POST", "/peer/pull", { deviceId, clipId })).json();
      const clip = pulledClip(isObject(raw) ? raw.clip : null);
      if (!clip || clip.id !== clipId || clip.deviceId !== deviceId) throw new PinError(502, "bad_answer", "The other PC's clip could not be read.");
      return clip;
    },
  };
}

export interface HttpPinDeps {
  fetch: PinFetch;
  agentUrl: string;
  events: { onPinEvent(cb: (e: PinEvent) => void): () => void; onStreamOpen(cb: () => void): () => void };
}

export function httpPinSource(d: HttpPinDeps): PinSource {
  const c = pinCalls(d.fetch, d.agentUrl);
  return {
    pins: c.pins,
    peerClips: c.peerClips,
    pin: async (clip, thisDeviceId, label, blob) => {
      const image = clip.type === "image" || clip.type === "snip";
      // pinRequest throws for a clip that cannot be pinned, before any request (a stub never gets here at all).
      pinRequest(clip, thisDeviceId, label);
      const body = pinRequest(clip, thisDeviceId, label, image ? toBase64(await blob()) : undefined);
      return c.postPin(body);
    },
    unpin: c.unpin,
    pinImage: c.pinImage,
    pull: c.pull,
    onEvent: (cb) =>
      d.events.onPinEvent((e) => {
        const ok = checkPinEvent(e);
        if (ok) cb(ok);
      }),
    onReopen: (cb) => d.events.onStreamOpen(cb),
  };
}

// ---- Electron ----

export type PinsBridgeEvent = PinEvent | { type: "reopen" };

/** window.jolt.pins (electron/preload.cjs; src/native/pins.ts). */
export interface PinsBridge {
  list(): Promise<PinnedClip[]>;
  peers(deviceId: string): Promise<PeerList>;
  /** The main process pins its own copy of this PC's clip `clipId`. */
  pin(clipId: string, label: string | null): Promise<PinnedClip>;
  unpin(pinId: string): Promise<void>;
  /** base64 PNG of an image pin. */
  blob(pinId: string): Promise<string>;
  pull(deviceId: string, clipId: string): Promise<Clip>;
  onChanged(cb: (e: PinsBridgeEvent) => void): () => void;
}

export function bridgePinSource(b: PinsBridge): PinSource {
  return {
    pins: async () => parsePins({ pins: await b.list() }),
    peerClips: async (deviceId) => {
      const r = await b.peers(deviceId);
      return parsePeerList(r, deviceId);
    },
    pin: async (clip, _thisDeviceId, label) => {
      const r = PinnedClipSchema.safeParse(await b.pin(clip.id, label ?? null));
      if (!r.success) throw new PinError(502, "bad_answer", "Netting's answer to the pin was not understood.");
      return r.data;
    },
    unpin: (id) => b.unpin(id),
    pinImage: async (id) => fromBase64(await b.blob(id)),
    pull: async (deviceId, clipId) => {
      const clip = pulledClip(await b.pull(deviceId, clipId));
      if (!clip || clip.id !== clipId) throw new PinError(502, "bad_answer", "The other PC's clip could not be read.");
      return clip;
    },
    onEvent: (cb) =>
      b.onChanged((e) => {
        const ok = checkPinEvent(e);
        if (ok) cb(ok);
      }),
    onReopen: (cb) =>
      b.onChanged((e) => {
        if (e && (e as { type?: unknown }).type === "reopen") cb();
      }),
  };
}
