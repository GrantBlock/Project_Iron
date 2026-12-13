// SPDX-License-Identifier: AGPL-3.0-only
// T2 (Lydia): where the browser e2e's fakes live and how a test controls them. Test-only; see test/CONTRACT-TESTS.md.
// Playwright's globalSetup (e2e/global-setup.ts) starts the fake core, the fake Agent (pointed at the core) and a tiny
// control server, all on 127.0.0.1 at these fixed ports, once per `pnpm e2e` run. Tests run in other processes, so they
// reach the fakes over HTTP.
export const CORE_PORT = 17810;
export const AGENT_PORT = 17811;
export const CONTROL_PORT = 17812;
export const AGENT_URL = `http://127.0.0.1:${AGENT_PORT}`;
export const CONTROL_URL = `http://127.0.0.1:${CONTROL_PORT}`;

/** The page address that points the browser build at the fake Agent (the contract: query parameter `agent`). */
export const APP_PATH = `/?agent=${encodeURIComponent(AGENT_URL)}`;

/** POST /core/stop or /core/start on the control server (the fake core's stop() / start()). */
export async function control(action: "core/stop" | "core/start"): Promise<void> {
  const res = await fetch(`${CONTROL_URL}/${action}`, { method: "POST" });
  if (!res.ok) throw new Error(`control ${action}: ${res.status}`);
}

// ---- T3 (Lydia): helpers for the shared-explorer specs. They talk to the fake core directly (it listens on CORE_PORT, the
// tests run on the same machine), so a test can arrange and check Shared without going through the UI under test. ----
export const CORE_URL = `http://127.0.0.1:${CORE_PORT}`;

/** A Shared item as the fake core answers it (the fields the T3 specs read). */
export interface CoreItem {
  id: string;
  name: string;
  kind: "file" | "folder";
  size: number;
  modifiedAt: string;
  path: string;
  version?: number;
  sourceDevice: string;
  sourceApp: string;
  trashed: boolean;
}


/** A name nobody else uses in this run (the fake core keeps its data for the whole run, so every test works in its own folder). */
export function uniq(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** A client of a fake core at `base` (the browser e2e's fixed one, or the one the Electron app started in-process). */
export function coreClient(base: string) {
  const coreCall = async (method: string, path: string, init: { body?: BodyInit; json?: unknown } = {}): Promise<Response> => {
    const headers: Record<string, string> = {};
    let body = init.body;
    if (init.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(init.json);
    }
    return fetch(`${base}${path}`, { method, headers, body });
  };
  const core = {
    /** mkdir -p. Returns the path. */
    async mkdirp(path: string): Promise<string> {
      let acc = "";
      for (const part of path.split("/").filter(Boolean)) {
        acc += `/${part}`;
        const res = await coreCall("POST", "/v1/fs/mkdir", { json: { path: acc } });
        if (!res.ok) throw new Error(`core mkdir ${acc}: ${res.status}`);
      }
      return path;
    },
    /** PUT a file (creates it, or writes it when `ifVersion` is not given or matches). Returns the Item, or the status on 409. */
    async put(path: string, data: string | Uint8Array, ifVersion?: number): Promise<CoreItem> {
      const q = `path=${encodeURIComponent(path)}${ifVersion === undefined ? "" : `&ifVersion=${ifVersion}`}`;
      const res = await coreCall("PUT", `/v1/fs/file?${q}`, { body: typeof data === "string" ? data : (data as unknown as BodyInit) });
      if (!res.ok) throw new Error(`core put ${path}: ${res.status}`);
      return (await res.json()) as CoreItem;
    },
    /** GET /v1/fs/stat: the Item, or null when the path does not exist. */
    async stat(path: string): Promise<CoreItem | null> {
      const res = await coreCall("GET", `/v1/fs/stat?path=${encodeURIComponent(path)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`core stat ${path}: ${res.status}`);
      return (await res.json()) as CoreItem;
    },
    /** The names in a folder, folders and files. */
    async names(path: string): Promise<string[]> {
      const res = await coreCall("GET", `/v1/fs/list?path=${encodeURIComponent(path)}`);
      if (!res.ok) throw new Error(`core list ${path}: ${res.status}`);
      return ((await res.json()) as { items: CoreItem[] }).items.map((i) => i.name);
    },
    async bytes(path: string): Promise<Uint8Array> {
      const res = await coreCall("GET", `/v1/fs/file?path=${encodeURIComponent(path)}`);
      if (!res.ok) throw new Error(`core get ${path}: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
    async text(path: string): Promise<string> {
      return new TextDecoder().decode(await core.bytes(path));
    },
    async move(from: string, to: string): Promise<void> {
      const res = await coreCall("POST", "/v1/fs/move", { json: { from, to } });
      if (!res.ok) throw new Error(`core move ${from}: ${res.status}`);
    },
    async trash(path: string): Promise<string> {
      const res = await coreCall("POST", "/v1/fs/trash", { json: { path } });
      if (!res.ok) throw new Error(`core trash ${path}: ${res.status}`);
      return ((await res.json()) as { id: string }).id;
    },
    /** POST /v1/fs/restore: the status (200 restored, 404 unknown id, 409 the path is taken). */
    async restore(id: string): Promise<number> {
      return (await coreCall("POST", "/v1/fs/restore", { json: { id } })).status;
    },
    async search(q: string): Promise<string[]> {
      const res = await coreCall("GET", `/v1/fs/search?q=${encodeURIComponent(q)}`);
      return ((await res.json()) as { items: CoreItem[] }).items.map((i) => i.path);
    },
  };
  return core;
}

export const core = coreClient(CORE_URL);

