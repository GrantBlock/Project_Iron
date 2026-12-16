// SPDX-License-Identifier: AGPL-3.0-only
// R2-2: pick requests in the main window (test/R2-2-CONTRACT.md). A host app's pick opens a request tab with an orange bar;
// the user's Open in <Host> sends references (a Shared or This PC location + id, or a clip id), never the page's own copy:
// `resolvePick` lists the folder (or the clips) again and builds the T8 PickResult from what the Agent itself returned, with
// every T8 rule (accepted types only, a masked or blocked clip never, clips only when the request lists the clipboard source,
// one item unless `multiple`).
//   Browser build: `httpRequestSource` (the page's Agent: the queue, jolt.* events, /result).
//   Electron: `bridgeRequestSource` over window.jolt.requests; the main process (src/native/picker.ts) resolves and answers.
import { JoltRequestsResponseSchema, type Clip, type Item, type JoltQueuedRequest, type PickResult } from "../contract";
import type { SharedApi } from "../explorer/api";
import type { LocalApi } from "../explorer/local";
import { innerOf, isLocation, isSharedPath, nameOf, parentOf, pcOf } from "../explorer/paths";
import { osPath } from "../explorer/pcpaths";
import { stripClipList } from "../clipboard/strip";
import type { JoltEvent } from "../native/agentClient";
import { accepts, cancelledResult, clipMime, sourcesOf } from "./model";

/** What the page sends for one chosen entry: where it is, never what it is. */
export type PickRef = { kind: "item"; loc: string; id: string } | { kind: "clip"; id: string };

/** At most this many references in one answer (A). */
export const MAX_REFS = 100;

/** Checks the page's references (shape only); throws on anything else. */
export function checkRefs(raw: unknown): PickRef[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_REFS) throw new Error("Choose at least one file.");
  return raw.map((r) => {
    const o = r as { kind?: unknown; loc?: unknown; id?: unknown } | null;
    if (o && o.kind === "item" && isLocation(o.loc) && typeof o.id === "string" && o.id.length > 0 && o.id.length <= 512) return { kind: "item", loc: o.loc, id: o.id };
    if (o && o.kind === "clip" && typeof o.id === "string" && o.id.length > 0 && o.id.length <= 512) return { kind: "clip", id: o.id };
    throw new Error("That is not something Jolt can send.");
  });
}

export interface ResolveDeps {
  /** A Shared folder's items (the Agent's own copies). */
  listShared(path: string): Promise<Item[]>;
  /** This PC (paths below the Local root). */
  local?: Pick<LocalApi, "info" | "list">;
  /** This PC's clips, stripped (a stub keeps no content). */
  clips(): Promise<Clip[]>;
}

/** A clip's request type (T8 section 4). */
export const clipAccepted = (req: Pick<JoltQueuedRequest, "accept" | "sources">, clip: Clip): boolean =>
  clip.filter.status === "clean" && sourcesOf(req).includes("clipboard") && accepts(req.accept, clipMime(clip.type));

/** The T8 result for `refs`, built from fresh listings. Throws with a sentence when something cannot be sent. */
export async function resolvePick(req: JoltQueuedRequest, refs: PickRef[], deps: ResolveDeps): Promise<PickResult> {
  if (req.mode !== "pick") throw new Error("This request is not a pick.");
  if (refs.length === 0) throw new Error("Choose at least one file.");
  if (refs.length > 1 && !req.multiple) throw new Error("This app takes one file.");
  const items: NonNullable<PickResult["items"]> = [];
  let clips: Clip[] | null = null;
  for (const ref of refs) {
    if (ref.kind === "clip") {
      clips ??= await deps.clips();
      const clip = clips.find((c) => c.id === ref.id);
      if (!clip || !clipAccepted(req, clip)) throw new Error("That clip cannot be sent to this app.");
      items.push({ kind: "clip", clip });
      continue;
    }
    // Review r1: the request's sources hold for files too: a Shared file needs "shared", a This PC file "local".
    const source = pcOf(ref.loc) === null ? "shared" : "local";
    if (!sourcesOf(req).includes(source)) throw new Error(`This app does not take ${source === "shared" ? "Shared" : "Local"} files.`);
    const item = await findItem(ref, deps);
    if (!item || item.kind !== "file" || item.trashed) throw new Error("That file is no longer there.");
    if (!accepts(req.accept, item.mime)) throw new Error("This app can't open that type.");
    items.push({ kind: "item", item });
  }
  return { requestId: req.requestId, status: "ok", items };
}

async function findItem(ref: { loc: string; id: string }, deps: ResolveDeps): Promise<Item | undefined> {
  const pc = pcOf(ref.loc);
  if (pc === null) {
    if (!isSharedPath(ref.loc) || ref.loc === "/") return undefined;
    const list = await deps.listShared(parentOf(ref.loc));
    return list.find((i) => i.name === nameOf(ref.loc) && i.id === ref.id);
  }
  // This PC only (A): a file of another PC cannot be sent.
  if (!deps.local) return undefined;
  const info = await deps.local.info();
  if (pc !== info.pc) return undefined;
  const rel = innerOf(ref.loc);
  if (rel === "/") return undefined;
  const found = (await deps.local.list(parentOf(rel))).find((i) => i.name === nameOf(rel) && i.id === ref.id);
  if (!found) return undefined;
  // The Agent's own path (an OS path), so it can give the host the file's localPath.
  const os = osPath(info.root, found.path);
  return os === null ? undefined : { ...found, path: os };
}

// ---- where the page learns of requests and sends its answer ----

export interface RequestSource {
  /** The open pick requests (save requests keep their window until R2-3). */
  list(): Promise<JoltQueuedRequest[]>;
  /** Something changed: read the list again. */
  onChange(cb: () => void): () => void;
  /** Open in <Host> (`refs`) or cancel (null). */
  answer(requestId: string, refs: PickRef[] | null): Promise<void>;
}

export type RequestFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

async function errorText(res: { status: number; json(): Promise<unknown> }): Promise<string> {
  const body = (await res.json().catch(() => undefined)) as { error?: { message?: unknown } } | undefined;
  return typeof body?.error?.message === "string" ? body.error.message : `The Agent answered ${res.status}.`;
}

/** The browser build: the page's own Agent. */
export function httpRequestSource(
  fetchFn: RequestFetch,
  agentUrl: string,
  events: { onJoltEvent(cb: (e: JoltEvent) => void): () => void; onStreamOpen(cb: () => void): () => void },
  deps: { shared: Pick<SharedApi, "list">; local?: Pick<LocalApi, "info" | "list"> },
): RequestSource {
  const base = agentUrl.replace(/\/+$/, "");
  const getJson = async (path: string): Promise<unknown> => {
    const res = await fetchFn(base + path, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(await errorText(res));
    return res.json();
  };
  const resolveDeps: ResolveDeps = {
    listShared: (p) => deps.shared.list(p),
    local: deps.local,
    clips: async () => stripClipList(await getJson("/v1/clips")),
  };
  return {
    async list() {
      return JoltRequestsResponseSchema.parse(await getJson("/v1/jolt/requests")).requests.filter((r) => r.mode === "pick");
    },
    onChange(cb) {
      const a = events.onJoltEvent((e) => {
        if (e.type === "jolt.pick.requested" || e.type === "jolt.pick.closed") cb();
      });
      const b = events.onStreamOpen(cb);
      return () => {
        a();
        b();
      };
    },
    async answer(requestId, refs) {
      const req = (await this.list()).find((r) => r.requestId === requestId);
      if (!req) throw new Error("This request is no longer open.");
      const result = refs === null ? cancelledResult(requestId) : await resolvePick(req, checkRefs(refs), resolveDeps);
      const res = await fetchFn(`${base}/v1/jolt/requests/${encodeURIComponent(requestId)}/result`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(result),
      });
      if (!res.ok) throw new Error(await errorText(res));
    },
  };
}

/** window.jolt.hostApps' request part (electron/preload.cjs): the main process's own copy of the queue and its answer. */
export interface RequestsBridge {
  requests(): Promise<unknown>;
  answerRequest(requestId: string, refs: PickRef[] | null): Promise<void>;
  onRequestsChanged(cb: () => void): () => void;
}

export function bridgeRequestSource(bridge: RequestsBridge): RequestSource {
  return {
    list: async () => JoltRequestsResponseSchema.parse({ requests: await bridge.requests() }).requests.filter((r) => r.mode === "pick"),
    onChange: (cb) => bridge.onRequestsChanged(cb),
    answer: (id, refs) => bridge.answerRequest(id, refs),
  };
}
