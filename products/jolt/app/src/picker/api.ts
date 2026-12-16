// SPDX-License-Identifier: AGPL-3.0-only
// T8, trimmed in R2-3 (test/R2-3-CONTRACT.md section 5): Jolt's answers to a host's request, sent to the Agent's Jolt-facing
// routes. A pick's answer (or a cancel of either mode) goes to POST /v1/jolt/requests/:id/result; Save here goes to
// POST /v1/jolt/requests/:id/save with {name, scope, folder}. Used by the Electron main process (src/native/picker.ts) and the
// browser build's request source (src/picker/requests.ts). The Picker page's sources (cards) went with its window.
import { PickResultSchema, type PickResult } from "../contract";

/** What the Agent writes for Save here: a checked name, a scope and the folder (Shared path or Local OS path). */
export interface SaveTarget {
  name: string;
  scope: "local" | "shared";
  folder?: string;
}

export type PickerFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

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

export interface RequestAnswers {
  /** A pick's answer, or a cancel of either mode. */
  answer(requestId: string, result: PickResult): Promise<void>;
  /** Save here: the Agent writes the bytes it holds; resolves with the result the host got. */
  save(requestId: string, target: SaveTarget): Promise<PickResult>;
}

export function createRequestAnswers(fetchFn: PickerFetch, agentUrl: string): RequestAnswers {
  const base = agentUrl.replace(/\/+$/, "");
  const postJson = async (path: string, body: unknown): Promise<unknown> => {
    const res = await fetchFn(base + path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw await errorOf(res);
    return res.json();
  };
  const at = (id: string) => `/v1/jolt/requests/${encodeURIComponent(id)}`;
  return {
    async answer(requestId, result) {
      await postJson(`${at(requestId)}/result`, { ...result, requestId });
    },
    async save(requestId, target) {
      const body = { name: target.name, scope: target.scope, ...(target.folder !== undefined ? { folder: target.folder } : {}) };
      return PickResultSchema.parse(await postJson(`${at(requestId)}/save`, body));
    },
  };
}
