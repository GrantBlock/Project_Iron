// T5: Pin (D7) to the host's communal clipboard of the session, with the 100 MB pin limit (D20); a masked clip is
// never pinned (improvement 9).
import type { Clip, NewClip } from "../clip";
import type { ShatterClient } from "../client/index";
import type { ClipHistory } from "./history";
import { toBase64, type LocalClip } from "./types";

export const PIN_LIMIT = 100 * 1024 * 1024;
export type RefusedReason = "flagged" | "too-large" | "not-found";

export class ClipRefusedError extends Error {
  constructor(readonly reason: RefusedReason) {
    super(reason === "flagged" ? "This copy was masked because it holds a password, key or token, so Shatter does not share it." : reason === "too-large" ? "This copy is larger than 100 MB, so it cannot be pinned. Other PCs can still pull it." : "This copy is no longer in this PC's history.");
    this.name = "ClipRefusedError";
  }
}

export function canPin(clip: LocalClip): null | "flagged" | "too-large" {
  if (clip.flagged) return "flagged";
  const total = clip.files.reduce((n, f) => n + (f.size || 0), 0);
  return total > PIN_LIMIT ? "too-large" : null;
}

export async function pinClip(opts: { client: Pick<ShatterClient, "addClip">; history: ClipHistory; readFile: (path: string) => Promise<Uint8Array>; clipId: string }): Promise<Clip> {
  const entry = opts.history.get(opts.clipId);
  if (!entry) throw new ClipRefusedError("not-found");
  const why = canPin(entry.clip);
  if (why) throw new ClipRefusedError(why);
  const c = entry.clip;
  const data = entry.data ?? (entry.path ? await opts.readFile(entry.path) : null);
  if (!data) throw new ClipRefusedError("not-found");
  if (data.length > PIN_LIMIT) throw new ClipRefusedError("too-large");
  const body: NewClip = { type: c.type, origin: c.origin, name: c.name, sourcePC: c.sourcePC, files: [{ name: c.files[0]?.name ?? "clip.txt", data: toBase64(data) }] };
  return opts.client.addClip(c.sessionId, body);
}
