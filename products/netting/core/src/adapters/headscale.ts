// SPDX-License-Identifier: AGPL-3.0-only
// Headscale adapter (SPEC 2.1 revoke, 2.2 presence, SPEC 8: behind an adapter with a fake).

/** A Headscale node as the adapter reports it; `id` is the device's `headscaleNodeId`. */
export interface HeadscaleNode { id: string; online: boolean; lastSeen: string /* ISO */; tags: string[] }

export interface HeadscaleAdapter {
  /** Expire the Headscale node so the device drops off the tailnet. */
  expireNode(nodeId: string): Promise<void>;
  /** Every node with its presence (NT04). Optional so older fakes keep working; absent = []. */
  listNodes?(): Promise<HeadscaleNode[]>;
}

/** Default fake: no-op expiry, no nodes. The real client against [headscale-url] is a later ticket. */
export function noopHeadscale(): HeadscaleAdapter {
  return { async expireNode() { /* no-op */ }, async listNodes() { return []; } };
}

/** NR6-2 (A): every Headscale API call (headers and body) must finish within this many ms. */
export const HEADSCALE_TIMEOUT_MS = 2000;

/**
 * NR6-2: minimal HTTP client for the Headscale v0.2x API. Errors name Headscale but never the key or the base URL.
 * Wiring into main.ts waits on ISSUES 43.
 */
export function httpHeadscale(opts: { baseUrl: string; apiKey: string; timeoutMs?: number }): HeadscaleAdapter {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const timeoutMs = opts.timeoutMs ?? HEADSCALE_TIMEOUT_MS;
  async function call(method: "GET" | "POST", path: string): Promise<unknown> {
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
    try {
      const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${opts.apiKey}`, accept: "application/json" }, signal: ctl.signal });
      const text = await res.text();
      if (!res.ok) throw new Error(`headscale: ${method} ${path.split("/").slice(0, 4).join("/")} failed (${res.status})`);
      return text ? JSON.parse(text) : {};
    } catch (e) {
      if (timedOut) throw new Error(`headscale: request timed out after ${timeoutMs} ms`);
      if (e instanceof Error && e.message.startsWith("headscale:")) throw e;
      throw new Error("headscale: request failed");
    } finally { clearTimeout(timer); }
  }
  return {
    async expireNode(nodeId) { await call("POST", `/api/v1/node/${encodeURIComponent(nodeId)}/expire`); },
    async listNodes() {
      const body = (await call("GET", "/api/v1/node")) as { nodes?: Array<Record<string, any>> };
      return (body.nodes ?? []).map((n) => ({
        id: String(n.id ?? ""),
        online: Boolean(n.online),
        lastSeen: typeof n.lastSeen === "string" ? n.lastSeen : new Date(0).toISOString(),
        tags: [...(n.forcedTags ?? []), ...(n.validTags ?? [])].map(String),
      }));
    },
  };
}
