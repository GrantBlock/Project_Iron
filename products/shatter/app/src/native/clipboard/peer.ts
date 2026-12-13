// T5: this PC's answers to peer requests the host relays (improvement 11): "list" → previews of the session's local
// clips without the masked ones; "pull" → one clip with its text and bytes (422 masked, 404 unknown / other session,
// 413 over the 100 MB pin limit: refused before the file is read, review round 1).
import type { ClipPreview, PeerReply, PeerRequest } from "../clip";
import type { ShatterClient } from "../client/index";
import type { ClipHistory } from "./history";
import { PIN_LIMIT } from "./pin";
import { toBase64, type LocalClip } from "./types";

export const previewOf = (c: LocalClip): ClipPreview => ({ id: c.id, sessionId: c.sessionId, type: c.type, origin: c.origin, name: c.name, preview: c.preview, sourcePC: c.sourcePC, createdAt: c.createdAt, size: c.size, files: c.files.map((f) => ({ ...f })) });

/** This PC's answer to one peer request. */
export interface PeerAnswerOptions {
  history: ClipHistory;
  readFile: (path: string) => Promise<Uint8Array>;
  /** A file's size on disk now (it may have grown since the copy); null when unknown. */
  fileSize?: (path: string) => number | null;
}

export function peerAnswerer(opts: PeerAnswerOptions): (r: PeerRequest) => Promise<PeerReply> {
  return async (r) => {
    if (r.kind === "list") return { ok: true, clips: opts.history.list(r.sessionId).filter((c) => !c.flagged).map(previewOf) };
    const entry = opts.history.get(r.clipId);
    if (!entry || entry.clip.sessionId !== r.sessionId) return { ok: false, status: 404 };
    if (entry.clip.flagged) return { ok: false, status: 422 };
    const listed = entry.clip.files.reduce((n, f) => n + (f.size || 0), 0);
    const onDisk = entry.path ? (opts.fileSize?.(entry.path) ?? null) : null;
    if (listed > PIN_LIMIT || (onDisk !== null && onDisk > PIN_LIMIT) || (entry.data?.length ?? 0) > PIN_LIMIT) return { ok: false, status: 413 };
    let data = entry.data;
    if (!data && entry.path) {
      try {
        data = await opts.readFile(entry.path);
      } catch {
        return { ok: false, status: 404 };
      }
      if (data.length > PIN_LIMIT) return { ok: false, status: 413 };
    }
    return { ok: true, clip: previewOf(entry.clip), text: entry.clip.text, files: data ? [{ name: entry.clip.files[0]?.name ?? "clip.txt", data: toBase64(data) }] : [] };
  };
}

export function createPeerResponder(opts: PeerAnswerOptions & { client: Pick<ShatterClient, "peerReply"> }): (e: { type: string }) => void {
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
