// SPDX-License-Identifier: AGPL-3.0-only
// The fake Netting Agent for T9 (Lydia): a node:http server on a free loopback port that answers the three Agent calls Distill uses
// (test/T9-CONTRACT.md "The fake Agent"). `jolt.pick` answers what the test scripted (the real Agent shows Jolt's picker window and answers with the
// chosen file; here nothing is shown), `jolt.reveal` and `apps/open` only record. Base path as the Netting contract: `/api/v1/agent/...`, app token.
// Nothing is read from disk and nothing is sent anywhere: the calls are the whole of what the fake knows.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";

export const AGENT_BASE = "/api/v1";

/** What `jolt.pick` answers (the contract's `JoltPick`). */
export interface FakePick {
  scope: "local" | "shared";
  /** The Jolt path after the scope: `Drawings/Line 3/Line3_infeed_layout.pdf` (shared) or `pc-1/Desktop/guide-measurements.xlsx` (local). */
  path: string;
  name: string;
  device?: string;
}

export interface AgentCall {
  seq: number;
  /** "pick" | "reveal" | "open" | "status" */
  call: "pick" | "reveal" | "open" | "status";
  /** The JSON body exactly as it arrived (null for status). */
  body: unknown;
  /** Header `Authorization` was `Bearer <token>`. */
  authorized: boolean;
  /** Date.now() when handled. */
  at: number;
}

export interface FakeAgent {
  /** `http://127.0.0.1:<port>/api/v1` (what DISTILL_AGENT_URL gets). */
  url: string;
  port: number;
  token: string;
  stop(): Promise<void>;
  /** Listen again on the same port with the same log (an Agent that was stopped and started). */
  start(): Promise<void>;
  /** The answers of the next `jolt.pick` calls, used once each, in order; `null` = the user closed Jolt's window. A call with none left answers `null`. */
  answerPick(...next: (FakePick | null)[]): void;
  /** While on, every call drops its connection (an Agent that went away); `status` too. */
  setDown(down: boolean): void;
  /** Extra fields the `apps/open` answer carries (O12 test: Distill must ignore them). Default `{}`. */
  setOpenReply(reply: Record<string, unknown>): void;
  calls(): AgentCall[];
  /** Only the calls of one kind. */
  callsOf(call: AgentCall["call"]): AgentCall[];
  clearCalls(): void;
}

export async function startFakeAgent(opts: { token?: string } = {}): Promise<FakeAgent> {
  const token = opts.token ?? randomBytes(16).toString("hex");
  const log: AgentCall[] = [];
  const picks: (FakePick | null)[] = [];
  let down = false;
  let openReply: Record<string, unknown> = {};
  const sockets = new Set<Socket>();

  const readBody = (req: IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  const json = (res: ServerResponse, status: number, obj: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const authorized = req.headers.authorization === `Bearer ${token}`;
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    const route = u.pathname.startsWith(AGENT_BASE) ? u.pathname.slice(AGENT_BASE.length) : u.pathname;
    const record = (call: AgentCall["call"], body: unknown) => log.push({ seq: log.length + 1, call, body, authorized, at: Date.now() });
    if (!authorized) {
      record(route === "/agent/status" ? "status" : route === "/agent/jolt/pick" ? "pick" : route === "/agent/jolt/reveal" ? "reveal" : "open", null);
      return json(res, 401, { error: "unauthorized" });
    }
    if (route === "/agent/status" && req.method === "GET") {
      record("status", null);
      return json(res, 200, { ok: true });
    }
    if (req.method !== "POST") return json(res, 404, { error: "not found" });
    const text = await readBody(req);
    let body: unknown;
    try {
      body = text ? (JSON.parse(text) as unknown) : null;
    } catch {
      return json(res, 400, { error: "invalid" });
    }
    if (route === "/agent/jolt/pick") {
      record("pick", body);
      return json(res, 200, { pick: picks.length ? picks.shift() : null });
    }
    if (route === "/agent/jolt/reveal") {
      record("reveal", body);
      return json(res, 200, {});
    }
    if (route === "/agent/apps/open") {
      record("open", body);
      return json(res, 200, openReply);
    }
    return json(res, 404, { error: "not found" });
  };

  const server = createServer((req, res) => {
    if (down) {
      req.socket.destroy();
      return;
    }
    handle(req, res).catch(() => {
      if (!res.headersSent) json(res, 500, { error: "server" });
      else res.end();
    });
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  return {
    url: `http://127.0.0.1:${port}${AGENT_BASE}`,
    port,
    token,
    stop: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        sockets.clear();
        server.close(() => r());
      }),
    start: () =>
      new Promise<void>((r) => {
        if (server.listening) return r();
        server.listen(port, "127.0.0.1", () => r());
      }),
    answerPick: (...next) => void picks.push(...next),
    setDown(d) {
      down = d;
      if (d) for (const s of sockets) s.destroy();
    },
    setOpenReply(reply) {
      openReply = reply;
    },
    calls: () => log.map((c) => ({ ...c })),
    callsOf: (call) => log.filter((c) => c.call === call).map((c) => ({ ...c })),
    clearCalls: () => void log.splice(0),
  };
}
