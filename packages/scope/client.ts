// T7: a Connected PC's client of the Frag host (hostServer.ts): REST + Server-Sent Events over `fetch` (passed in,
// default the global one). Every request carries `x-frag-key`. A host that cannot be reached is HostUnreachable;
// any other non-2xx answer is ScopeHttpError. No pictures are ever sent (`image` / `dataUrl` are left out).
import type { SharedThread } from "./merge";

export const KEY_HEADER = "x-frag-key";
/** How long one request may take before the host counts as away (A). */
export const REQUEST_TIMEOUT_MS = 8000;
export const REFUSED_PASSWORD = "The Frag host refused the access password. Check it in Settings → This computer.";

export class ScopeHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(status === 401 ? REFUSED_PASSWORD : message);
    this.name = "ScopeHttpError";
  }
}

export class HostUnreachable extends Error {
  constructor(message = "The Frag host cannot be reached.") {
    super(message);
    this.name = "HostUnreachable";
  }
}

export type ScopeEvent = { type: "thread-changed"; thread: SharedThread };

export interface ScopeClient {
  list(): Promise<SharedThread[]>;
  get(id: string): Promise<SharedThread | null>;
  push(thread: unknown): Promise<SharedThread>;
  subscribe(onEvent: (e: ScopeEvent) => void, onEnd?: () => void): Promise<() => void>;
}

export interface ClientDeps {
  baseUrl: string;
  password: string;
  fetch?: typeof fetch;
}

/** A copy without `image` and `dataUrl` anywhere in it. */
export function withoutPictures<T>(v: T): T {
  if (Array.isArray(v)) return v.map(withoutPictures) as T;
  if (!v || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (k !== "image" && k !== "dataUrl") out[k] = withoutPictures(x);
  return out as T;
}

export function createClient(deps: ClientDeps): ScopeClient {
  const base = deps.baseUrl.replace(/\/+$/, "");
  const doFetch = deps.fetch ?? ((url: string | URL | Request, init?: RequestInit) => fetch(url, init));
  const headers = (json: boolean) => ({ [KEY_HEADER]: deps.password, ...(json ? { "content-type": "application/json" } : {}) });

  async function call(route: string, init: RequestInit, timeout = true): Promise<Response> {
    const ac = new AbortController();
    const timer = timeout ? setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS) : undefined;
    let res: Response;
    try {
      res = await doFetch(`${base}${route}`, { ...init, signal: init.signal ?? ac.signal });
    } catch (e) {
      throw new HostUnreachable(`The Frag host at ${base} cannot be reached (${e instanceof Error ? e.message : String(e)}).`);
    } finally {
      if (timer) clearTimeout(timer);
    }
    return res;
  }

  async function failure(res: Response): Promise<ScopeHttpError> {
    let text = "";
    try {
      const body = (await res.json()) as { error?: unknown };
      if (typeof body?.error === "string") text = body.error;
    } catch {
      /* no JSON body */
    }
    return new ScopeHttpError(res.status, text ? `The Frag host refused that (${res.status}): ${text}` : `The Frag host answered ${res.status}.`);
  }

  async function json<T>(res: Response): Promise<T> {
    try {
      return (await res.json()) as T;
    } catch {
      throw new HostUnreachable("The Frag host's answer was cut off.");
    }
  }

  return {
    async list() {
      const res = await call("/threads", { headers: headers(false) });
      if (!res.ok) throw await failure(res);
      return json<SharedThread[]>(res);
    },
    async get(id) {
      const res = await call(`/threads/${encodeURIComponent(id)}`, { headers: headers(false) });
      if (res.status === 404) return null;
      if (!res.ok) throw await failure(res);
      return json<SharedThread>(res);
    },
    async push(thread) {
      const t = withoutPictures(thread) as { id: string };
      const res = await call(`/threads/${encodeURIComponent(t.id)}`, { method: "PUT", headers: headers(true), body: JSON.stringify(t) });
      if (!res.ok) throw await failure(res);
      return json<SharedThread>(res);
    },
    async subscribe(onEvent, onEnd) {
      const ac = new AbortController();
      const res = await call("/events", { headers: headers(false), signal: ac.signal }, false);
      if (!res.ok) throw await failure(res);
      let stopped = false;
      const body = res.body;
      const ended = () => {
        if (!stopped) {
          stopped = true;
          onEnd?.();
        }
      };
      if (!body) {
        ended();
        return () => undefined;
      }
      const reader = body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      const block = (text: string) => {
        let event = "message";
        const data: string[] = [];
        for (const line of text.split("\n")) {
          if (!line || line.startsWith(":")) continue;
          const i = line.indexOf(":");
          const field = i < 0 ? line : line.slice(0, i);
          const value = i < 0 ? "" : line.slice(i + 1).replace(/^ /, "");
          if (field === "event") event = value;
          else if (field === "data") data.push(value);
        }
        if (event !== "thread-changed" || !data.length) return;
        try {
          onEvent({ type: "thread-changed", thread: JSON.parse(data.join("\n")) as SharedThread });
        } catch {
          /* a broken event is skipped */
        }
      };
      void (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
            let i: number;
            while ((i = buf.indexOf("\n\n")) >= 0) {
              const one = buf.slice(0, i);
              buf = buf.slice(i + 2);
              if (!stopped) block(one);
            }
          }
        } catch {
          /* aborted or cut off */
        }
        ended();
      })();
      return () => {
        stopped = true;
        ac.abort();
      };
    },
  };
}
