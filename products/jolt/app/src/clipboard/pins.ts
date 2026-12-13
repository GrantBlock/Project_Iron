// SPDX-License-Identifier: AGPL-3.0-only
// T7: the pure logic of Pinned, Recent and Other PCs in the Clipboard panel (SPEC screen 3, terms "Pinned clip" and "Peer
// pull", J4, J5; test/T7-CONTRACT.md section 7). Immutable: inputs and their items are never changed, every answer is new.
import { ClipSchema, type Clip, type PinnedClip } from "../contract";
import { newestFirst } from "./filters";

/** Most characters of a pin's label. */
export const LABEL_MAX = 80;
/** Characters of a pin's or a pulled clip's text shown on its row (as T6's preview). */
export const PREVIEW_MAX = 200;

export type NettingState = "connected" | "connecting" | "unreachable";

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The label as it is sent: tab and newline are white space, other control characters go, runs of white space become one
 *  space, trimmed, at most LABEL_MAX characters (trimmed again). Nothing left: undefined (no `label` key is sent). */
export function normalizeLabel(raw: string): string | undefined {
  const s = String(raw)
    .replace(/[\t\n]/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LABEL_MAX)
    .trim();
  return s === "" ? undefined : s;
}

/** A clip may be pinned: Netting connected, the clip clean, and text/markdown with content or an image/snip with a blob. */
export function canPin(clip: Clip, netting: NettingState): boolean {
  if (netting !== "connected" || !clip || clip.filter?.status !== "clean") return false;
  if (clip.type === "text" || clip.type === "markdown") return typeof clip.content === "string" && clip.content !== "";
  if (clip.type === "image" || clip.type === "snip") return typeof clip.blobRef === "string" && clip.blobRef !== "";
  return false;
}

export interface PinBody {
  clip: Clip;
  pinnedBy: string;
  label?: string;
  blobBase64?: string;
}

/** The body of POST /v1/pins. Throws for a clip canPin refuses (nothing is built for a stub). */
export function pinRequest(clip: Clip, pinnedBy: string, label?: string, blobBase64?: string): PinBody {
  if (!canPin(clip, "connected")) throw new Error("This clip cannot be pinned.");
  const l = label === undefined ? undefined : normalizeLabel(label);
  return { clip, pinnedBy, ...(l !== undefined ? { label: l } : {}), ...(blobBase64 !== undefined ? { blobBase64 } : {}) };
}

/** A pin as the filters and rows see it: a clean Clip with the pin's clip id and source device. */
export function pinAsClip(pin: PinnedClip): Clip {
  return {
    id: pin.clipId,
    deviceId: pin.sourceDevice,
    sourceApp: pin.sourceApp,
    capturedAt: pin.capturedAt,
    type: pin.type,
    ...(pin.content !== undefined ? { content: pin.content } : {}),
    ...(pin.blobRef !== undefined ? { blobRef: pin.blobRef } : {}),
    preview: (pin.content ?? "").slice(0, PREVIEW_MAX),
    size: pin.content?.length ?? 0,
    sha256: "",
    filter: { status: "clean" },
  };
}

const instant = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : -Infinity;
};

export interface MergeInput {
  recent: readonly Clip[];
  pins: readonly PinnedClip[];
  peers: readonly Clip[];
  thisDeviceId: string;
}
export interface Merged {
  pinned: PinnedClip[];
  recent: Clip[];
  peers: Clip[];
}

/** Pinned (one per clip, the newest pin wins, newest first), Recent (this PC's clips that are not pinned, newest first) and
 *  Other PCs (clean clips of other devices that are not pinned, each once, newest first). */
export function mergeClipboard({ recent, pins, peers, thisDeviceId }: MergeInput): Merged {
  const byClip = new Map<string, PinnedClip>();
  for (const p of pins) {
    const had = byClip.get(p.clipId);
    if (!had || instant(p.pinnedAt) > instant(had.pinnedAt)) byClip.set(p.clipId, p);
  }
  const pinned = [...byClip.values()]
    .map((p, i) => ({ p, i, t: instant(p.pinnedAt) }))
    .sort((a, b) => (b.t === a.t ? a.i - b.i : b.t > a.t ? 1 : -1))
    .map((x) => x.p);
  const rec = newestFirst(recent.filter((c) => !byClip.has(c.id)));
  const seen = new Set<string>();
  const peerList: Clip[] = [];
  for (const c of peers) {
    if (!c || c.filter?.status !== "clean" || c.deviceId === thisDeviceId || byClip.has(c.id) || seen.has(c.id)) continue;
    seen.add(c.id);
    peerList.push(c);
  }
  return { pinned, recent: rec, peers: newestFirst(peerList) };
}

/** Another PC's clip as the page keeps it before Pull: a clean clip without content, blobRef or preview; null for a masked,
 *  blocked or unknown-status clip and for anything that is not a clip. */
export function stripPeer(raw: unknown): Clip | null {
  if (!isObject(raw)) return null;
  const f = isObject(raw.filter) ? raw.filter : null;
  if (f?.status !== "clean") return null;
  const copy: Record<string, unknown> = { ...raw, preview: "", filter: { status: "clean" } };
  delete copy.content;
  delete copy.blobRef;
  const r = ClipSchema.safeParse(copy);
  return r.success ? r.data : null;
}

/** The pulled clips whose peer row is still listed (review r1 nit 3): a pulled clip's content is dropped from the page's
 *  state as soon as its row leaves Other PCs (the clip was deleted on its PC, pinned, or its PC left). Returns `pulled`
 *  itself when nothing is dropped. */
export function prunePulled(pulled: ReadonlyMap<string, Clip>, peers: readonly Clip[]): ReadonlyMap<string, Clip> {
  const still = new Set(peers.map((c) => `${c.deviceId}/${c.id}`));
  const keep = [...pulled].filter(([, c]) => still.has(`${c.deviceId}/${c.id}`));
  return keep.length === pulled.size ? pulled : new Map(keep);
}

/** A pulled clip as the page may hold it: clean, parsed, text or markdown with its content; anything else null. */
export function pulledClip(raw: unknown): Clip | null {
  if (!isObject(raw)) return null;
  const f = isObject(raw.filter) ? raw.filter : null;
  if (f?.status !== "clean") return null;
  const r = ClipSchema.safeParse(raw);
  if (!r.success || (r.data.type !== "text" && r.data.type !== "markdown") || typeof r.data.content !== "string") return null;
  return r.data;
}
