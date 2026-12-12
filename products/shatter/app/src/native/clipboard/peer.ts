// T5: this PC's answers to peer requests the host relays (improvement 11): "list" → previews of the session's local
// clips without the masked ones; "pull" → one clip with its text and bytes (422 masked, 404 unknown / other session).
import type { ClipPreview, PeerReply, PeerRequest } from "../clip";
import type { ShatterClient } from "../client/index";
import type { ClipHistory } from "./history";
import { toBase64, type LocalClip } from "./types";

export const previewOf = (c: LocalClip): ClipPreview => ({ id: c.id, sessionId: c.sessionId, type: c.type, origin: c.origin, name: c.name, preview: c.preview, sourcePC: c.sourcePC, createdAt: c.createdAt, size: c.size, files: c.files.map((f) => ({ ...f })) });

/** This PC's answer to one peer request. */
export function peerAnswerer(opts: { history: ClipHistory; readFile: (path: string) => Promise<Uint8Array> }): (r: PeerRequest) => Promise<PeerReply> {
  return async (r) => {
    if (r.kind === "list") return { ok: true, clips: opts.history.list(r.sessionId).filter((c) => !c.flagged).map(previewOf) };
    const entry = opts.history.get(r.clipId);
    if (!entry || entry.clip.sessionId !== r.sessionId) return { ok: false, status: 404 };
    if (entry.clip.flagged) return { ok: false, status: 422 };
    let data = entry.data;
    if (!data && entry.path) {
      try {
        data = await opts.readFile(entry.path);
      } catch {
        return { ok: false, status: 404 };
      }
    }
    return { ok: true, clip: previewOf(entry.clip), text: entry.clip.text, files: data ? [{ name: entry.clip.files[0]?.name ?? "clip.txt", data: toBase64(data) }] : [] };
  };
}

export function createPeerResponder(opts: { client: Pick<ShatterClient, "peerReply">; history: ClipHistory; readFile: (path: string) => Promise<Uint8Array> }): (e: { type: string }) => void {
  const answer = peerAnswerer(opts);
  return (e) => {
    if (e?.type !== "peer-request") return;
    const r = (e as { request?: PeerRequest }).request;
    if (!r?.requestId) return;
    void answer(r)
      .catch((): PeerReply => ({ ok: false, status: 404 }))
      .then((reply) => opts.client.peerReply(r.requestId, reply))
      .catch(() => undefined);
  };
}
