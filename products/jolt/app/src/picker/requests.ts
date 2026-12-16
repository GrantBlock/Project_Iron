// SPDX-License-Identifier: AGPL-3.0-only
// R2-2: pick requests in the main window (test/R2-2-CONTRACT.md). A host app's pick opens a request tab with an orange bar;
// the user's Open in <Host> sends references (a Shared or This PC location + id, or a clip id), never the page's own copy:
// `resolvePick` lists the folder (or the clips) again and builds the T8 PickResult from what the Agent itself returned, with
// every T8 rule (accepted types only, a masked or blocked clip never, clips only when the request lists the clipboard source,
// one item unless `multiple`).
// R2-3 (test/R2-3-CONTRACT.md): save requests open a tab the same way; Save here sends `{name, loc}` only (the folder on
// screen as a location), and `resolveSave` checks the name and the place and turns a This PC folder into the OS path itself.
//   Browser build: `httpRequestSource` (the page's Agent: the queue, jolt.* events, /result, /save).
//   Electron: `bridgeRequestSource` over window.jolt.hostApps; the main process (src/native/picker.ts) resolves and answers.
import { JoltRequestsResponseSchema, type Clip, type Item, type JoltQueuedRequest, type PickResult } from "../contract";
import type { SharedApi } from "../explorer/api";
import type { LocalApi } from "../explorer/local";
import { innerOf, isLocation, isSharedPath, nameOf, parentOf, pcOf } from "../explorer/paths";
import { isProtectedRel, osPath } from "../explorer/pcpaths";
import { stripClipList } from "../clipboard/strip";
import { safeFileName } from "../clipboard/saveName";
import type { JoltEvent } from "../native/agentClient";
import { createRequestAnswers, type SaveTarget } from "./api";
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

// ---- R2-3: Save here ----

/** What the page sends for Save here: the name typed and the folder on screen (a Shared path or `<pc>:/…`), nothing else. */
export interface SaveRef {
  name: string;
  loc: string;
}

/** Checks the page's Save here answer (shape only: exactly `{name, loc}` of strings); throws on anything else. */
export function checkSaveRef(raw: unknown): SaveRef {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error("Save here needs a name and a folder.");
  const keys = Object.keys(o).sort();
  if (keys.length !== 2 || keys[0] !== "loc" || keys[1] !== "name" || typeof o.name !== "string" || typeof o.loc !== "string") throw new Error("Save here needs a name and a folder.");
  return { name: o.name, loc: o.loc };
}

/** The longest file name Save here sends (A: the common file-system limit, in characters). */
export const MAX_SAVE_NAME = 255;

/** A segment that is an archive (A: `.jolt` or `.zip`, any case): Jolt shows it read-only, nothing is saved into it. */
const ARCHIVE_SEGMENT = /\.(jolt|zip)$/i;

/** Where the Agent writes for Save here, checked: the name (`safeFileName`, refused, never rewritten), a Shared folder or a
 *  folder of THIS PC (its OS path made here from the Local root), never another PC's or one inside an archive; the folder
 *  must be listable now. Throws a sentence otherwise. */
export async function resolveSave(req: JoltQueuedRequest, raw: SaveRef, deps: Pick<ResolveDeps, "listShared" | "local">): Promise<Required<SaveTarget>> {
  if (req.mode !== "save") throw new Error("This request is not a save.");
  const { name, loc } = checkSaveRef(raw);
  if (Array.from(name).length > MAX_SAVE_NAME) throw new Error(`That name is too long: use at most ${MAX_SAVE_NAME} characters.`);
  if (!safeFileName(name)) throw new Error("That name cannot be used: choose another name.");
  if (!isLocation(loc)) throw new Error("Jolt cannot save there.");
  const pc = pcOf(loc);
  const inner = innerOf(loc);
  if (inner.split("/").some((seg) => ARCHIVE_SEGMENT.test(seg))) throw new Error("Jolt cannot save inside a .jolt or .zip.");
  if (pc === null) {
    try {
      await deps.listShared(inner);
    } catch {
      throw new Error("That Shared folder cannot be opened.");
    }
    return { name, scope: "shared", folder: inner };
  }
  if (!deps.local) throw new Error("Jolt cannot save on This PC here.");
  const info = await deps.local.info();
  if (pc !== info.pc) throw new Error("Jolt cannot save to another device.");
  // Review r1: a protected folder of This PC is refused here, whatever the listing says.
  if (isProtectedRel(inner)) throw new Error("Jolt never saves into a protected folder of This PC.");
  try {
    await deps.local.list(inner);
  } catch {
    throw new Error("That folder of This PC cannot be opened.");
  }
  const folder = osPath(info.root, inner);
  if (folder === null) throw new Error("Jolt cannot save there.");
  return { name, scope: "local", folder };
}

// ---- where the page learns of requests and sends its answer ----

export interface RequestSource {
  /** The open requests, pick and save (R2-3). */
  list(): Promise<JoltQueuedRequest[]>;
  /** Something changed: read the list again. */
  onChange(cb: () => void): () => void;
  /** Open in <Host> (`refs`) or cancel (null, either mode). */
  answer(requestId: string, refs: PickRef[] | null): Promise<void>;
  /** R2-3: Save here into the folder `loc` with the name typed. */
  answerSave(requestId: string, save: SaveRef): Promise<void>;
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
  const answers = createRequestAnswers(fetchFn, agentUrl);
  /** One Save here at a time per request: a second press while one is in flight sends nothing and is refused. */
  const saving = new Set<string>();
  const list = async () => JoltRequestsResponseSchema.parse(await getJson("/v1/jolt/requests")).requests;
  return {
    list,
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
      const req = (await list()).find((r) => r.requestId === requestId);
      if (!req) throw new Error("This request is no longer open.");
      const result = refs === null ? cancelledResult(requestId) : await resolvePick(req, checkRefs(refs), resolveDeps);
      await answers.answer(requestId, result);
    },
    async answerSave(requestId, save) {
      if (saving.has(requestId)) throw new Error("Jolt is already answering this request.");
      saving.add(requestId);
      try {
        const req = (await list()).find((r) => r.requestId === requestId);
        if (!req) throw new Error("This request is no longer open.");
        await answers.save(requestId, await resolveSave(req, save, resolveDeps));
      } finally {
        saving.delete(requestId);
      }
    },
  };
}

/** window.jolt.hostApps' request part (electron/preload.cjs): the main process's own copy of the queue and its answer. */
export interface RequestsBridge {
  requests(): Promise<unknown>;
  /** null cancels (either mode), references answer a pick, `{name, loc}` is Save here (R2-3). */
  answerRequest(requestId: string, answer: PickRef[] | SaveRef | null): Promise<void>;
  onRequestsChanged(cb: () => void): () => void;
}

export function bridgeRequestSource(bridge: RequestsBridge): RequestSource {
  return {
    list: async () => JoltRequestsResponseSchema.parse({ requests: await bridge.requests() }).requests,
    onChange: (cb) => bridge.onRequestsChanged(cb),
    answer: (id, refs) => bridge.answerRequest(id, refs),
    answerSave: (id, save) => bridge.answerRequest(id, save),
  };
}
