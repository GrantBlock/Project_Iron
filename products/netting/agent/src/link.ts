// SPDX-License-Identifier: Apache-2.0
// Agent link client: one outbound WebSocket to core (NT04 contract), heartbeats at the core-set cadence, commands in,
// results out. A 401 on the upgrade means the device token is revoked: stop for good. Other failures reconnect with
// jittered exponential backoff.
import WebSocket from "ws";

export type LinkState = "idle" | "connecting" | "open" | "down" | "revoked";

export interface LinkOptions {
  coreUrl: string;
  token: () => Promise<string | undefined>;
  heartbeatMs: number;
  reconnect: { baseMs: number; maxMs: number };
  heartbeat: () => Promise<unknown>;
  command: (name: string, args: unknown) => Promise<{ ok: true; data: unknown } | { ok: false; error: { code: string; message: string } }>;
  onRevoked: () => void;
  /** NT11: the open link closed (VNC servers stop). */
  onClose?: () => void;
  log: (line: string) => void;
}

export class AgentLink {
  state: LinkState = "idle";
  private ws?: WebSocket;
  private timer?: NodeJS.Timeout;
  private retry?: NodeJS.Timeout;
  private attempt = 0;
  private everyMs: number;
  private stopped = false;

  constructor(private o: LinkOptions) { this.everyMs = o.heartbeatMs; }

  start() {
    if (this.stopped || this.state === "connecting" || this.state === "open") return;
    void this.connect();
  }

  /** Ends the link and all timers; `revoked` also marks the state so nothing reconnects. */
  stop(revoked = false) {
    this.stopped = true;
    if (revoked) this.state = "revoked";
    else if (this.state !== "revoked") this.state = "idle";
    clearInterval(this.timer); clearTimeout(this.retry);
    const ws = this.ws; this.ws = undefined;
    if (ws) { ws.removeAllListeners(); ws.on("error", () => {}); ws.terminate(); }
  }

  /** Re-arms a stopped (e.g. revoked) link after a fresh enrolment and connects with the current token. */
  restart() {
    this.stop();
    this.stopped = false;
    this.state = "idle";
    this.attempt = 0;
    this.everyMs = this.o.heartbeatMs;
    this.start();
  }

  private async connect() {
    this.state = "connecting";
    const token = await this.o.token();
    if (this.stopped) return;
    if (!token) { this.state = "idle"; return; }
    const url = this.o.coreUrl.replace(/^http/, "ws").replace(/\/$/, "") + "/api/v1/agent-link";
    const ws = new WebSocket(url, { headers: { authorization: `Bearer ${token}` } });
    this.ws = ws;
    let failed = false;
    const fail = () => {
      if (failed || this.ws !== ws) return;
      failed = true;
      clearInterval(this.timer);
      this.ws = undefined;
      if (this.stopped) return;
      this.state = "down";
      this.scheduleReconnect();
    };
    ws.on("unexpected-response", (req, res) => {
      req.destroy();
      if (res.statusCode === 401) {
        failed = true;
        this.o.log("agent link: core answered 401, device token revoked");
        this.stop(true);
        this.o.onRevoked();
      } else fail();
    });
    ws.on("open", () => {
      this.attempt = 0;
      this.state = "open";
      this.o.log("agent link: open");
      void this.beat();
      this.schedule();
    });
    ws.on("message", (raw) => { void this.onMessage(raw.toString()); });
    ws.on("error", fail);
    ws.on("close", () => { try { this.o.onClose?.(); } catch { /* */ } });
    ws.on("close", fail);
  }

  private scheduleReconnect() {
    const { baseMs, maxMs } = this.o.reconnect;
    const d = Math.min(maxMs, baseMs * 2 ** this.attempt++);
    const delay = d / 2 + Math.random() * (d / 2);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => { if (!this.stopped) void this.connect(); }, delay);
  }

  private schedule() {
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.beat(), this.everyMs);
  }

  private send(obj: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  private async beat() {
    try { this.send(await this.o.heartbeat()); } catch { /* next beat */ }
  }

  private async onMessage(text: string) {
    let m: any;
    try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== "object") return;
    if (m.type === "cadence" && typeof m.everyMs === "number" && m.everyMs > 0) {
      this.everyMs = m.everyMs;
      if (this.state === "open") this.schedule();
      return;
    }
    if (m.type === "command" && typeof m.id === "string" && typeof m.name === "string") {
      let r;
      try { r = await this.o.command(m.name, m.args); } catch { r = { ok: false as const, error: { code: "agent_error", message: "Command failed" } }; }
      this.send({ type: "result", id: m.id, ...r });
    }
  }
}
