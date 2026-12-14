// SPDX-License-Identifier: AGPL-3.0-only
// T8: where the Picker page gets its request and its cards from, and where its answer goes (test/T8-CONTRACT.md section 4).
//   Browser build: the page's own HTTP calls to the Agent on ?agent= (createHttpPickerApi).
//   Electron: window.jolt.picker (bridgePickerApi), which the main process serves with the same createHttpPickerApi, bound
//   to the request its window was opened for: the page names no request id and can only answer its own.
// Sources (A): Recent = the Agent's /v1/jolt/list (items and pins, newest first, the request's sessionRef), Clipboard = this
// PC's clean clips (/v1/clips; a masked or blocked clip never becomes a card), Local / Shared = files found under the Local
// roots / Shared "/", newest first.
import {
  AppRegisterResponseSchema,
  DevicesResponseSchema,
  FsListResponseSchema,
  ItemSchema,
  JoltListResponseSchema,
  JoltQueuedRequestSchema,
  LocalListResponseSchema,
  LocalRootsResponseSchema,
  PickResultSchema,
  PinnedClipSchema,
  type Device,
  type Item,
  type JoltQueuedRequest,
  type PickResult,
} from "../contract";
import { stripClipList } from "../clipboard/strip";
import { clipEntry, itemEntry, newestFirst, pinEntry, type PickerEntry, type PickSource } from "./model";

export interface SaveTarget {
  name: string;
  scope: "local" | "shared";
}

export interface PickerApi {
  /** The request this Picker answers; null when the Agent holds no such request any more. */
  request(): Promise<JoltQueuedRequest | null>;
  /** The device list (PC names of the cards). */
  devices(): Promise<Device[]>;
  /** The cards of one source (before the `accept` filter). */
  list(source: PickSource): Promise<PickerEntry[]>;
  /** A pick's answer: ok with the chosen entry, or cancelled. */
  answer(result: PickResult): Promise<void>;
  /** A save's answer: the Agent writes the held bytes; resolves with the result the host got. */
  save(target: SaveTarget): Promise<PickResult>;
}

export type PickerFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** How far the Local and Shared tabs look (A): 8 folders deep, 500 files. */
export const MAX_DEPTH = 8;
export const MAX_FILES = 500;

export class PickerError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function errorOf(res: { status: number; json(): Promise<unknown> }): Promise<PickerError> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  const e = (body as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  return new PickerError(res.status, typeof e?.code === "string" ? e.code : "error", typeof e?.message === "string" ? e.message : `The Agent answered ${res.status}.`);
}

/** The Agent's own pages as seen by Jolt: the request `requestId`, the sources, the answer. */
export function createHttpPickerApi(fetchFn: PickerFetch, agentUrl: string, requestId: string): PickerApi {
  const base = agentUrl.replace(/\/+$/, "");
  const enc = encodeURIComponent(requestId);
  const getJson = async (path: string, headers: Record<string, string> = {}): Promise<unknown> => {
    const res = await fetchFn(base + path, { headers: { accept: "application/json", ...headers } });
    if (!res.ok) throw await errorOf(res);
    return res.json();
  };
  const postJson = async (path: string, body: unknown, headers: Record<string, string> = {}): Promise<unknown> => {
    const res = await fetchFn(base + path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...headers }, body: JSON.stringify(body) });
    if (!res.ok) throw await errorOf(res);
    return res.json();
  };

  // Recent reads the Agent's host-app list, which needs a token: Jolt registers as itself (A: the Agent trusts Jolt's own
  // registration without a prompt; ISSUES 19). Registered again once after a 401 (the Agent was reset or restarted).
  let token: Promise<string> | null = null;
  const joltToken = (fresh = false): Promise<string> => {
    if (!token || fresh) {
      token = postJson("/v1/apps/register", { app: "jolt", grants: [] }).then((j) => AppRegisterResponseSchema.parse(j).token);
      token.catch(() => (token = null));
    }
    return token;
  };
  const hostList = async (query: string): Promise<unknown> => {
    for (let attempt = 0; ; attempt++) {
      const t = await joltToken(attempt > 0);
      try {
        return await getJson(`/v1/jolt/list${query}`, { authorization: `Bearer ${t}` });
      } catch (e) {
        if (attempt === 0 && e instanceof PickerError && e.status === 401) continue;
        throw e;
      }
    }
  };

  let req: JoltQueuedRequest | null | undefined;
  const request = async (): Promise<JoltQueuedRequest | null> => {
    try {
      req = JoltQueuedRequestSchema.parse(await getJson(`/v1/jolt/requests/${enc}`));
    } catch (e) {
      if (e instanceof PickerError && e.status === 404) req = null;
      else throw e;
    }
    return req;
  };

  /** Files below `start` (breadth first), up to MAX_DEPTH folders down and MAX_FILES files. */
  const walk = async (start: string[], listDir: (p: string) => Promise<Item[]>): Promise<Item[]> => {
    const files: Item[] = [];
    let level = start;
    for (let depth = 0; level.length && depth <= MAX_DEPTH && files.length < MAX_FILES; depth++) {
      const lists = await Promise.all(level.map((p) => listDir(p).catch(() => [] as Item[])));
      const next: string[] = [];
      for (const items of lists) {
        for (const i of items) {
          if (i.trashed) continue;
          if (i.kind === "folder") next.push(i.path);
          else if (files.length < MAX_FILES) files.push(i);
        }
      }
      level = next;
    }
    return files;
  };

  return {
    request,
    async devices() {
      return DevicesResponseSchema.parse(await getJson("/v1/core/devices")).devices;
    },
    async list(source) {
      const r = req === undefined ? await request() : req;
      if (source === "clipboard") {
        // Stripped first, then only clean clips become cards: a stub is never shown and never returned.
        return stripClipList(await getJson("/v1/clips"))
          .map(clipEntry)
          .filter((e): e is PickerEntry => e !== null)
          .sort(newestFirst);
      }
      if (source === "recent") {
        const sess = r?.sessionRef ? `&sessionRef=${encodeURIComponent(r.sessionRef)}` : "";
        const [items, pins] = await Promise.all([hostList(`?type=item&limit=200${sess}`), hostList(`?type=pinned&limit=200${sess}`).catch(() => ({ items: [] }))]);
        const out: PickerEntry[] = [];
        for (const x of JoltListResponseSchema.parse(items).items) {
          const i = ItemSchema.safeParse(x);
          if (i.success && i.data.kind === "file") out.push(itemEntry(i.data));
        }
        for (const x of JoltListResponseSchema.parse(pins).items) {
          const p = PinnedClipSchema.safeParse(x);
          if (p.success) out.push(pinEntry(p.data));
        }
        return out.sort(newestFirst);
      }
      if (source === "local") {
        const roots = LocalRootsResponseSchema.parse(await getJson("/v1/local/roots")).roots.map((x) => x.path);
        const files = await walk(roots, async (p) => LocalListResponseSchema.parse(await getJson(`/v1/local/list?path=${encodeURIComponent(p)}`)).items);
        return files.map(itemEntry).sort(newestFirst);
      }
      const files = await walk(["/"], async (p) => FsListResponseSchema.parse(await getJson(`/v1/core/fs/list?path=${encodeURIComponent(p)}`)).items);
      return files.map(itemEntry).sort(newestFirst);
    },
    async answer(result) {
      await postJson(`/v1/jolt/requests/${enc}/result`, { ...result, requestId });
    },
    async save(target) {
      return PickResultSchema.parse(await postJson(`/v1/jolt/requests/${enc}/save`, { name: target.name, scope: target.scope }));
    },
  };
}

/** window.jolt.picker (electron/preload.cjs): the main process's Picker of this window's own request. */
export interface PickerBridge {
  request(): Promise<JoltQueuedRequest | null>;
  devices(): Promise<Device[]>;
  list(source: PickSource): Promise<PickerEntry[]>;
  answer(result: PickResult): Promise<void>;
  save(target: SaveTarget): Promise<PickResult>;
}

export function bridgePickerApi(bridge: PickerBridge): PickerApi {
  return {
    request: () => bridge.request(),
    devices: () => bridge.devices(),
    list: (s) => bridge.list(s),
    answer: (r) => bridge.answer(r),
    save: (t) => bridge.save(t),
  };
}
