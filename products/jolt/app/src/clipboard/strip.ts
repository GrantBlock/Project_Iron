// SPDX-License-Identifier: AGPL-3.0-only
// T6: the stub rule of SPEC "Security" and J7, applied wherever a clip arrives from the Agent (the Electron main process and
// again the page; the browser build's page). A masked, blocked or unknown-status clip keeps only its stub: id, type,
// capturedAt, device, sourceApp, filter.status and filter.reason. Its content, blob reference, preview, rule id, size and
// hash are dropped before anything else reads it, so even an Agent that sends them (a bug) cannot get them shown or passed
// on. The T2 schema requires `size` and `sha256` on every Clip, so a stub carries the placeholders 0 and "" (review r1,
// ISSUES 17): the hash of a blocked secret is a content derivative and never leaves this function.
// Everything is checked with the T2 schema after stripping; what does not parse is dropped (fail closed).
import { ClipSchema, type Clip } from "../contract";

/** What the panel hears from the Agent's event stream. */
export type ClipChange = { type: "captured"; clip: Clip } | { type: "deleted"; id: string };

/** The placeholders a stub carries for the schema's required size and hash (never the Agent's values). */
export const STUB_SIZE = 0;
export const STUB_SHA256 = "";

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The clip as the page may hold it, or null when it is not a clip. */
export function stripClip(raw: unknown): Clip | null {
  if (!isObject(raw)) return null;
  const f = isObject(raw.filter) ? raw.filter : null;
  if (f?.status === "clean") {
    const r = ClipSchema.safeParse(raw);
    return r.success ? r.data : null;
  }
  // Only these fields of a stub are read at all; the rest of the object is never touched.
  const stub = {
    id: raw.id,
    deviceId: raw.deviceId,
    sourceApp: raw.sourceApp,
    capturedAt: raw.capturedAt,
    type: raw.type,
    preview: "",
    size: STUB_SIZE,
    sha256: STUB_SHA256,
    filter: { status: f?.status, ...(f?.reason !== undefined ? { reason: f.reason } : {}) },
  };
  const r = ClipSchema.safeParse(stub);
  if (!r.success || r.data.filter.status === "clean") return null;
  return r.data;
}

/** The clips of a GET /v1/clips answer ({ clips: [...] }), each stripped; anything else is an empty list. */
export function stripClipList(raw: unknown): Clip[] {
  const list = isObject(raw) && Array.isArray(raw.clips) ? raw.clips : [];
  const out: Clip[] = [];
  for (const c of list) {
    const s = stripClip(c);
    if (s) out.push(s);
  }
  return out;
}

/** clip.captured (stripped) or clip.deleted of an Agent event; null for any other event. */
export function clipChangeOf(raw: unknown): ClipChange | null {
  if (!isObject(raw)) return null;
  if (raw.type === "clip.deleted") return typeof raw.id === "string" && raw.id !== "" ? { type: "deleted", id: raw.id } : null;
  if (raw.type === "clip.captured") {
    const clip = stripClip(raw.clip);
    return clip ? { type: "captured", clip } : null;
  }
  return null;
}

/** A change as it may cross to the page again (the page strips what the bridge hands it, too). */
export function stripChange(raw: unknown): ClipChange | null {
  if (!isObject(raw)) return null;
  if (raw.type === "deleted") return typeof raw.id === "string" && raw.id !== "" ? { type: "deleted", id: raw.id } : null;
  if (raw.type === "captured") {
    const clip = stripClip(raw.clip);
    return clip ? { type: "captured", clip } : null;
  }
  return null;
}
