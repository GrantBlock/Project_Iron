// SPDX-License-Identifier: AGPL-3.0-only
// T9: the main process's integration channels (test/T9-CONTRACT.md "The main process"). Jolt and Collide through the Netting Agent
// (`<agent>/agent/...`, the app token), clips and Frag through the Netting core of the Shared host (`<host>/jolt/clips`, `/frag/...`,
// the device token). The page sends { library, path }; the Agent's path is resolved here from libraries.json, so the page never learns
// a disk path, and neither token reaches a reply, a log or an error text. Clips Jolt flagged as secrets are dropped here (A).
import { z } from "zod";
import { REQUEST_TIMEOUT_MS } from "../store/shared";
import { fragSessionInfo, hostFragSession, isFlagged, pickReply, pickRequest } from "../integrations/schema";
import type { Library } from "./libraries";
import { HANDOFF_APP } from "../model/apps";

/** An integration failure; the reply's error is `<code>: <message>`. */
export class IntegrationError extends Error {
  constructor(
    public code: "unavailable" | "not-found" | "bad-path" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "IntegrationError";
  }
}

/** How long the Agent's status probe and the host's may take (A: the page asks every 4 s). */
export const STATUS_TIMEOUT_MS = 1500;

type Handle = <A extends unknown[]>(channel: string, args: z.ZodType<A>, fn: (a: A) => Promise<unknown> | unknown) => void;

export interface IntegrationDeps {
  handle: Handle;
  libraries: () => Promise<Library[]>;
  netting: { url: string; token: string } | null;
  agent: { url: string; token: string } | null;
  pcName: string;
  fetch?: typeof fetch;
}

const NO_AGENT = "no Netting Agent is configured on this PC";
const AGENT_DOWN = "the Netting Agent did not answer";
const AGENT_REFUSED = "the Netting Agent refused this app's token";
const NO_HOST = "no Netting host is configured";
const HOST_DOWN = "the Netting host is offline";
const HOST_REFUSED = "the Netting host refused this device's token (sign in again)";

const revealArg = z.object({ library: z.string().min(1).max(200), path: z.string().max(4096) }).strict();
const openArg = z.object({ app: z.literal(HANDOFF_APP), library: z.string().min(1).max(200), path: z.string().min(1).max(4096) }).strict();
const limitArg = z.number().int().min(1).max(500);
const idArg = z.string().min(1).max(200);

export function registerIntegrations(deps: IntegrationDeps): void {
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const { handle } = deps;

  /** One request with a deadline (its body too); a timeout, a refused or dropped connection is null. */
  async function request(url: string, init: RequestInit, ms: number): Promise<{ status: number; body: unknown } | null> {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms);
    try {
      const res = await doFetch(url, { ...init, signal: ac.signal });
      let body: unknown = null;
      try {
        const text = await res.text();
        body = text ? (JSON.parse(text) as unknown) : null;
      } catch {
        body = undefined;
      }
      return { status: res.status, body };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- the Agent --------------------------------------------------------------------------------------------------------------------
  const agentHeaders = (json: boolean): Record<string, string> => ({ Authorization: `Bearer ${deps.agent!.token}`, ...(json ? { "Content-Type": "application/json" } : {}) });
  async function agentCall(route: string, body: unknown): Promise<unknown> {
    if (!deps.agent) throw new IntegrationError("unavailable", NO_AGENT);
    const r = await request(deps.agent.url + route, { method: "POST", headers: agentHeaders(true), body: JSON.stringify(body) }, REQUEST_TIMEOUT_MS);
    if (!r) throw new IntegrationError("unavailable", AGENT_DOWN);
    if (r.status === 401 || r.status === 403) throw new IntegrationError("unavailable", AGENT_REFUSED);
    if (r.status < 200 || r.status > 299) throw new IntegrationError("invalid", `the Netting Agent answered ${r.status}`);
    return r.body;
  }
  async function agentUp(): Promise<boolean> {
    if (!deps.agent) return false;
    const r = await request(deps.agent.url + "/agent/status", { method: "GET", headers: agentHeaders(false) }, STATUS_TIMEOUT_MS);
    return !!r && r.status >= 200 && r.status <= 299;
  }

  // ---- the core of the Shared host --------------------------------------------------------------------------------------------------
  const hostHeaders = (): Record<string, string> => ({ Authorization: `Bearer ${deps.netting!.token}`, "X-Distill-PC": deps.pcName });
  async function coreGet(route: string): Promise<{ status: number; body: unknown }> {
    if (!deps.netting) throw new IntegrationError("unavailable", NO_HOST);
    const r = await request(deps.netting.url + route, { method: "GET", headers: hostHeaders() }, REQUEST_TIMEOUT_MS);
    if (!r) throw new IntegrationError("unavailable", HOST_DOWN);
    if (r.status === 401 || r.status === 403) throw new IntegrationError("unavailable", HOST_REFUSED);
    return r;
  }
  const coreOk = (r: { status: number; body: unknown }) => {
    if (r.status < 200 || r.status > 299) throw new IntegrationError("invalid", `the Netting host answered ${r.status}`);
    return r.body;
  };
  /** The T3 probe's question (a listing the host answers), with the status deadline: any answer but a refused token is online. */
  async function hostUp(): Promise<boolean> {
    if (!deps.netting) return false;
    const r = await request(deps.netting.url + "/files?scope=shared&path=", { method: "GET", headers: hostHeaders() }, STATUS_TIMEOUT_MS);
    return !!r && r.status !== 401 && r.status !== 403;
  }

  // ---- paths: the page's { library, path } as the Agent's path ----------------------------------------------------------------------
  async function agentPath(library: string, path: string): Promise<string> {
    if (path.includes("\\") || path.startsWith("/") || path.includes("\0") || path.split("/").some((s) => s === ".." || s === ".")) throw new IntegrationError("bad-path", path);
    const l = (await deps.libraries()).find((x) => x.id === library);
    if (!l) throw new IntegrationError("not-found", `library ${library}`);
    const root = l.scope === "local" ? l.root.replace(/\\/g, "/").replace(/\/+$/, "") : l.root.split("/").filter(Boolean).join("/");
    const rel = path.split("/").filter(Boolean).join("/");
    return rel ? `${root}/${rel}` : root;
  }

  handle("distill:integrations:status", z.tuple([]), async () => {
    const [agent, host] = await Promise.all([agentUp().catch(() => false), hostUp().catch(() => false)]);
    return { agent, host };
  });
  handle("distill:integrations:jolt-pick", z.tuple([pickRequest]), async ([req]) => {
    const r = pickReply.safeParse(await agentCall("/agent/jolt/pick", { types: req.types }));
    if (!r.success) throw new IntegrationError("invalid", "Jolt's answer was not a file in Jolt");
    const p = r.data.pick;
    return p === null ? null : { scope: p.scope, path: p.path, name: p.name, ...(p.device !== undefined ? { device: p.device } : {}) };
  });
  handle("distill:integrations:jolt-reveal", z.tuple([revealArg]), async ([a]) => {
    await agentCall("/agent/jolt/reveal", { path: await agentPath(a.library, a.path) });
    return null;
  });
  // Send to Collide (O12): the path and nothing else; whatever the Agent answers is discarded, nothing is read or written.
  handle("distill:integrations:apps-open", z.tuple([openArg]), async ([a]) => {
    await agentCall("/agent/apps/open", { app: HANDOFF_APP, path: await agentPath(a.library, a.path) });
    return null;
  });
  handle("distill:integrations:clips", z.tuple([limitArg]), async ([limit]) => {
    const body = coreOk(await coreGet(`/jolt/clips?limit=${limit}`));
    const r = z.object({ clips: z.array(z.unknown()) }).safeParse(body);
    if (!r.success) throw new IntegrationError("invalid", "the Netting host's clips were not the expected shape");
    // Defence in depth (A): the host already drops secrets; a clip it still lists flagged never leaves the main process.
    return r.data.clips.filter((c) => typeof c === "object" && c !== null && !isFlagged(c)).map((c) => {
      const { secret: _secret, ...rest } = c as Record<string, unknown>;
      void _secret;
      return rest;
    });
  });
  handle("distill:integrations:frag-sessions", z.tuple([]), async () => {
    const r = z.object({ sessions: z.array(fragSessionInfo) }).safeParse(coreOk(await coreGet("/frag/sessions")));
    if (!r.success) throw new IntegrationError("invalid", "the Netting host's Frag sessions were not the expected shape");
    return r.data.sessions;
  });
  handle("distill:integrations:frag-session", z.tuple([idArg]), async ([id]) => {
    const res = await coreGet(`/frag/sessions/${encodeURIComponent(id)}`);
    if (res.status === 404) throw new IntegrationError("not-found", id);
    const r = hostFragSession.safeParse(coreOk(res));
    if (!r.success) throw new IntegrationError("invalid", "the Netting host's Frag session was not the expected shape");
    return r.data;
  });
}
